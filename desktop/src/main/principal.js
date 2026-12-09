// Proceso principal: ventana, bandeja, vigilancia del feed y biblioteca de Steam.
//
// Firebase no sirve en el PC: suscribir un cliente de escritorio a un topic exige
// credenciales de servidor que no pueden ir dentro de la app. Asi que aqui se consulta
// el feed cada pocos minutos y se decide en local que avisar, con las mismas reglas
// que aplican el backend y el movil.
//
// Variables de entorno para probar:
//   RSG_FEED    otra URL o un fichero local en vez del feed publicado
//   RSG_PRUEBA  si vale 1, modo de prueba: la ventana no se muestra nunca ni roba el
//               foco, no hay icono en la bandeja, no se toca el inicio con Windows, los
//               toasts y los enlaces se registran en vez de abrirse, y los datos van a
//               una carpeta temporal. Es para Playwright y para los tests de humo.
//   RSG_DATOS   carpeta de datos concreta (solo en modo de prueba, para sembrar estado)

import {
  app, BrowserWindow, Tray, Menu, ipcMain, shell, protocol, net, powerMonitor, Notification,
} from 'electron';
import { join, dirname, normalize, sep, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';

import { leerJson, leerTexto, crearEscritor, crearRegistro } from './almacen.js';
import { descargarFeed } from './feed.js';
import { prepararSesionSteam, haySesion, pedirUserdata, abrirLogin, cerrarSesionSteam } from './steam.js';
import { crearAvisador } from './toasts.js';
import { origenFeed, analizarFeed, motivoLegible } from '../logica/feed.js';
import {
  normalizarAjustes, normalizarFiltro, eventosActivos, contenidosActivos, esImagenPermitida, EVENTOS, CONTENIDOS, imagenDe,
} from '../logica/catalogo.js';
import { elegirAvisos, tituloDe, cuerpoDe } from '../logica/avisos.js';
import { visible, esUrgente, caducado } from '../logica/reglas.js';
import {
  normalizarBiblioteca, poseidos, marcar, interpretarUserdata, aplicarSincronizacion, sinSesion, conError,
} from '../logica/biblioteca.js';
import { fechaRelativa, fechaHora } from '../logica/fechas.js';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = join(RAIZ, 'src');
const RECURSOS = join(RAIZ, 'recursos');
const ICONO_ICO = join(RECURSOS, 'icono.ico');
const ICONO_PNG = join(RECURSOS, 'icono.png');

const ID_APP = 'com.mparmol.removedsteamgames.desktop';
const CADA_FEED = 5 * 60_000;
const CADA_BIBLIOTECA = 30 * 60_000;
// al enfocar la ventana se consulta, pero no a cada cambio de foco
const MIN_ENTRE_FOCOS = 30_000;

const PRUEBA = process.env.RSG_PRUEBA === '1';

// En modo de prueba nada cae en el AppData real del usuario: ni el estado, ni la
// sesion de Steam, ni la cache de Chromium. Tiene que ir antes del bloqueo de
// instancia unica, que tambien vive en userData.
if (PRUEBA) {
  const dir = process.env.RSG_DATOS || mkdtempSync(join(tmpdir(), 'rsg-prueba-'));
  mkdirSync(dir, { recursive: true });
  app.setPath('userData', dir);
  // La ventana de prueba vive fuera de la pantalla. Chromium la daria por tapada y
  // dejaria de pintarla, y entonces no hay capturas: se le quita ese calculo.
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
}

/**
 * Ventana de prueba: fuera de la pantalla, sin boton en la barra de tareas y sin poder
 * recibir el foco. Oculta del todo (show:false) Chromium no la vuelve a pintar y las
 * capturas se cuelgan, asi que se muestra con showInactive(), que no activa la ventana.
 */
const VENTANA_DE_PRUEBA = { x: -10000, y: -10000, skipTaskbar: true, focusable: false };

// Esquema propio para la ventana: con un origen de verdad, la CSP 'self' significa
// algo y los modulos ES cargan sin las rarezas de file://.
protocol.registerSchemesAsPrivileged([
  { scheme: 'rsg', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  iniciar();
}

function iniciar() {
  app.setAppUserModelId(ID_APP);

  const origen = origenFeed(process.env.RSG_FEED);
  const arrancarOculta = PRUEBA || process.argv.includes('--oculta');

  /** @type {BrowserWindow|null} */
  let ventana = null;
  /** @type {Tray|null} */
  let bandeja = null;
  let saliendo = false;

  let rutas;
  let registrar = (...p) => console.log(...p);
  let guardarEstado;
  let guardarFeed;

  // Lo persistente. `vistos` y `arrancado` son el equivalente de notificados.json y
  // arranque.json del backend.
  const estado = {
    ajustes: normalizarAjustes(null),
    biblioteca: normalizarBiblioteca(null),
    vistos: [],
    arrancado: null,
    feed: { origen: null, etag: null, consultado: null, descargado: null, error: null },
    avisoBandeja: false,
  };

  let eventos = [];
  let versionEventos = 0;
  let desdeCache = false;
  let cargandoFeed = null;
  let sincronizando = null;
  let ultimaConsulta = 0;

  let avisador = null;
  let colaAvisos = Promise.resolve();

  const guardar = () => guardarEstado?.({ ...estado, version: 1 });

  // ---- estado hacia la ventana -------------------------------------------------------

  function opcionesInicio() {
    return app.isPackaged
      ? { args: ['--oculta'] }
      : { path: process.execPath, args: [app.getAppPath(), '--oculta'] };
  }

  const iniciaConWindows = () => {
    if (PRUEBA) return false;
    try {
      return app.getLoginItemSettings(opcionesInicio()).openAtLogin;
    } catch {
      return false;
    }
  };

  function instantanea(conEventos) {
    const b = estado.biblioteca;
    return {
      version: versionEventos,
      eventos: conEventos ? eventos : undefined,
      feed: {
        origen: origen.valor,
        local: origen.tipo === 'fichero',
        consultado: estado.feed.consultado,
        descargado: estado.feed.descargado,
        error: estado.feed.error,
        cargando: Boolean(cargandoFeed),
        desdeCache,
      },
      ajustes: estado.ajustes,
      biblioteca: {
        poseidos: [...poseidos(b)],
        deseados: b.deseados,
        marcados: b.marcados,
        desmarcados: b.desmarcados,
        api: b.api,
        juegos: b.api.length,
        sincronizado: b.sincronizado,
        intento: b.intento,
        estado: b.estado,
        mensaje: b.mensaje,
        sincronizando: Boolean(sincronizando),
      },
      sistema: { inicioWindows: iniciaConWindows(), version: app.getVersion(), prueba: PRUEBA },
    };
  }

  // El feed son ~900 KB: solo viaja a la ventana cuando ha cambiado, no en cada 304.
  let versionEnviada = -1;

  function emitir(conEventos = false) {
    if (ventana && !ventana.isDestroyed()) {
      const enviar = conEventos && versionEventos !== versionEnviada;
      if (enviar) versionEnviada = versionEventos;
      ventana.webContents.send('cambio', instantanea(enviar));
    }
    actualizarBandeja();
  }

  // ---- feed --------------------------------------------------------------------------

  async function cargarCache() {
    // una copia local de pruebas no se cachea: se lee directamente en cada consulta
    if (origen.tipo !== 'url') return;
    const texto = await leerTexto(rutas.feed);
    if (!texto) return;
    try {
      eventos = analizarFeed(texto);
      versionEventos++;
      desdeCache = true;
      registrar(`feed: ${eventos.length} eventos de la copia en disco`);
    } catch (e) {
      registrar('feed: la copia en disco no vale:', e.message);
    }
  }

  function consultarFeed(motivo) {
    if (cargandoFeed) return cargandoFeed;
    cargandoFeed = (async () => {
      ultimaConsulta = Date.now();
      // sin copia valida en memoria no se manda el ETag: un 304 dejaria la lista vacia
      const etag = eventos.length > 0 && estado.feed.origen === origen.valor ? estado.feed.etag : null;
      try {
        const r = await descargarFeed(origen, etag);
        estado.feed.consultado = new Date().toISOString();
        estado.feed.error = null;
        if (r.cambiado) {
          const nuevos = analizarFeed(r.texto);
          eventos = nuevos;
          versionEventos++;
          desdeCache = false;
          estado.feed.origen = origen.valor;
          estado.feed.etag = r.etag;
          estado.feed.descargado = estado.feed.consultado;
          if (origen.tipo === 'url') await guardarFeed(r.texto);
          registrar(`feed (${motivo}): ${nuevos.length} eventos, etag ${r.etag}`);
          procesarAvisos();
        } else {
          desdeCache = false;
          registrar(`feed (${motivo}): sin cambios${origen.tipo === 'url' ? ' (304)' : ''}`);
        }
      } catch (e) {
        estado.feed.error = motivoLegible(e);
        registrar(`feed (${motivo}): error`, e.message || String(e));
      }
      guardar();
    })().finally(() => {
      cargandoFeed = null;
      emitir(true);
    });
    // fuera de la funcion asincrona: dentro, `cargandoFeed` aun no esta asignado y la
    // ventana recibiria "no esta cargando" justo al empezar
    emitir();
    return cargandoFeed;
  }

  function procesarAvisos() {
    if (eventos.length === 0) return;
    const { avisos, vistos } = elegirAvisos(eventos, {
      vistos: new Set(estado.vistos),
      arrancado: Boolean(estado.arrancado),
      ajustes: {
        eventos: eventosActivos(estado.ajustes),
        contenidos: contenidosActivos(estado.ajustes),
        avisarPoseidos: estado.ajustes.avisarPoseidos,
      },
      poseidos: poseidos(estado.biblioteca),
      ahora: Date.now(),
    });
    estado.vistos = vistos;
    estado.arrancado ??= new Date().toISOString();
    guardar();
    if (avisos.length > 0) {
      registrar(`avisos: ${avisos.length}`, avisos.map((a) => `${a.clase}:${a.titulo}${a.evento ? ` [${a.evento.appid}]` : ''}`));
    }
    // en cola: cada toast espera a su imagen, y sin cola saldrian en el orden en que
    // terminan las descargas y no en el de prioridad
    for (const a of avisos) {
      colaAvisos = colaAvisos.then(() => avisador.mostrar(a)).catch((e) => registrar('aviso: error', e.message));
    }
  }

  // ---- biblioteca --------------------------------------------------------------------

  function sincronizarBiblioteca(motivo) {
    if (sincronizando) return sincronizando;
    sincronizando = (async () => {
      const ahora = () => new Date().toISOString();
      try {
        if (!(await haySesion())) {
          estado.biblioteca = sinSesion(estado.biblioteca, ahora());
          registrar(`biblioteca (${motivo}): sin sesión de Steam`);
          return;
        }
        let datos = interpretarUserdata(await pedirUserdata());
        // justo despues del login Steam a veces aun no ha propagado la sesion
        if (datos.poseidos.length === 0 && motivo === 'login') {
          await new Promise((r) => setTimeout(r, 3000));
          datos = interpretarUserdata(await pedirUserdata());
        }
        estado.biblioteca = aplicarSincronizacion(estado.biblioteca, datos, ahora());
        registrar(`biblioteca (${motivo}): ${estado.biblioteca.estado}, ${datos.poseidos.length} juegos, ${datos.deseados.length} deseados`);
      } catch (e) {
        estado.biblioteca = conError(estado.biblioteca, motivoLegible(e), ahora());
        registrar(`biblioteca (${motivo}): error`, e.message);
      }
    })().finally(() => {
      sincronizando = null;
      guardar();
      emitir();
    });
    emitir();
    return sincronizando;
  }

  // ---- ventana y bandeja -------------------------------------------------------------

  function mostrarVentana() {
    // en modo de prueba la ventana no aparece nunca: el usuario esta delante del PC
    if (PRUEBA) {
      registrar('prueba: se mostraría la ventana');
      return;
    }
    if (!ventana || ventana.isDestroyed()) crearVentana(true);
    if (ventana.isMinimized()) ventana.restore();
    ventana.show();
    ventana.focus();
  }

  function abrirExterno(url) {
    // solo enlaces web: el feed es publico y no debe poder lanzar otra cosa
    if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return;
    if (PRUEBA) registrar('prueba: se abriría en el navegador', url);
    else shell.openExternal(url);
  }

  function crearVentana(mostrar) {
    ventana = new BrowserWindow({
      width: 1280,
      height: 860,
      minWidth: 760,
      minHeight: 540,
      show: false,
      title: 'Juegos retirados',
      icon: ICONO_ICO,
      backgroundColor: '#0F1923',
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#0F1923', symbolColor: '#8FA3B8', height: 52 },
      ...(PRUEBA ? VENTANA_DE_PRUEBA : {}),
      webPreferences: {
        preload: join(SRC, 'main', 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        // oculta, Chromium frenaria temporizadores y carga perezosa de imagenes
        backgroundThrottling: !PRUEBA,
      },
    });
    ventana.setMenu(null);
    ventana.loadURL('rsg://app/renderer/index.html');
    ventana.once('ready-to-show', () => {
      if (PRUEBA) ventana.showInactive();
      else if (mostrar) ventana.show();
    });

    ventana.webContents.setWindowOpenHandler(({ url }) => {
      abrirExterno(url);
      return { action: 'deny' };
    });
    ventana.webContents.on('will-navigate', (e, url) => {
      if (!url.startsWith('rsg://app/')) {
        e.preventDefault();
        abrirExterno(url);
      }
    });

    ventana.on('focus', () => {
      if (Date.now() - ultimaConsulta > MIN_ENTRE_FOCOS) consultarFeed('foco');
    });

    // cerrar oculta: la vigilancia sigue en la bandeja
    ventana.on('close', (e) => {
      if (saliendo) return;
      e.preventDefault();
      ventana.hide();
      if (!estado.avisoBandeja && !PRUEBA && Notification.isSupported()) {
        estado.avisoBandeja = true;
        guardar();
        new Notification({
          title: 'Sigo vigilando',
          body: 'La ventana se ha ocultado en la bandeja. Para cerrar del todo, usa Salir en su menú.',
          icon: ICONO_PNG,
        }).show();
      }
    });
  }

  function textoBiblioteca() {
    const b = estado.biblioteca;
    if (sincronizando) return 'Biblioteca: sincronizando…';
    if (b.estado === 'sin_sesion') return 'Biblioteca: sin iniciar sesión en Steam';
    const cuando = b.sincronizado ? fechaRelativa(b.sincronizado, Date.now()) : 'nunca';
    const ultima = b.sincronizado ? fechaHora(b.sincronizado) : 'nunca';
    if (b.estado === 'caducada') return `Biblioteca: sesión caducada (última buena ${ultima})`;
    if (b.estado === 'error') return `Biblioteca: error al sincronizar (última buena ${ultima})`;
    return `Biblioteca sincronizada ${cuando}`;
  }

  function actualizarBandeja() {
    if (!bandeja) return;
    const menu = Menu.buildFromTemplate([
      { label: 'Abrir', click: mostrarVentana },
      {
        label: 'Actualizar ahora',
        click: () => { consultarFeed('bandeja'); sincronizarBiblioteca('bandeja'); },
      },
      { type: 'separator' },
      { label: textoBiblioteca(), enabled: false },
      {
        label: estado.feed.consultado ? `Feed consultado ${fechaRelativa(estado.feed.consultado, Date.now())}` : 'Feed sin consultar',
        enabled: false,
      },
      { type: 'separator' },
      {
        label: 'Iniciar con Windows',
        type: 'checkbox',
        checked: iniciaConWindows(),
        click: (item) => { cambiarInicioWindows(item.checked); },
      },
      { type: 'separator' },
      { label: 'Salir', click: () => { saliendo = true; app.quit(); } },
    ]);
    bandeja.setContextMenu(menu);
    bandeja.setToolTip(estado.biblioteca.estado === 'caducada' ? 'Juegos retirados (sesión de Steam caducada)' : 'Juegos retirados');
  }

  function cambiarInicioWindows(activo) {
    // en prueba no se toca el registro de inicio del usuario
    if (PRUEBA) registrar('prueba: no se cambia el inicio con Windows; se pedía', Boolean(activo));
    else {
      app.setLoginItemSettings({ openAtLogin: Boolean(activo), ...opcionesInicio() });
      registrar('iniciar con Windows:', Boolean(activo));
    }
    emitir();
  }

  // ---- protocolo rsg:// --------------------------------------------------------------

  const TIPOS_MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
  };

  const CSP = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');

  const CARPETAS_PUBLICAS = [join(SRC, 'renderer'), join(SRC, 'logica'), RECURSOS];

  async function servir(peticion) {
    const u = new URL(peticion.url);
    if (u.host !== 'app') return new Response('', { status: 404 });

    // Las imagenes de Steam pasan por aqui: la ventana no sale a la red, y la cache
    // HTTP de la sesion hace que se vean tambien al arrancar sin conexion.
    if (u.pathname === '/img') {
      const destino = u.searchParams.get('u');
      if (!esImagenPermitida(destino)) return new Response('', { status: 403 });
      try {
        const r = await net.fetch(destino, { signal: AbortSignal.timeout(20_000) });
        return new Response(r.body, {
          status: r.status,
          headers: { 'Content-Type': r.headers.get('content-type') ?? 'image/jpeg', 'Cache-Control': 'max-age=604800' },
        });
      } catch {
        return new Response('', { status: 502 });
      }
    }

    const relativa = decodeURIComponent(u.pathname);
    const ruta = relativa.startsWith('/recursos/')
      ? normalize(join(RAIZ, relativa))
      : normalize(join(SRC, relativa));
    if (!CARPETAS_PUBLICAS.some((d) => ruta.startsWith(d + sep))) return new Response('', { status: 403 });
    try {
      const datos = await readFile(ruta);
      const tipo = TIPOS_MIME[extname(ruta).toLowerCase()] ?? 'application/octet-stream';
      const cabeceras = { 'Content-Type': tipo };
      if (tipo.startsWith('text/html')) cabeceras['Content-Security-Policy'] = CSP;
      return new Response(datos, { status: 200, headers: cabeceras });
    } catch {
      return new Response('', { status: 404 });
    }
  }

  // ---- IPC ---------------------------------------------------------------------------

  /** Solo la ventana propia habla con el proceso principal. */
  function desdeLaApp(e) {
    const url = e.senderFrame?.url ?? '';
    if (!url.startsWith('rsg://app/')) throw new Error('origen no permitido');
  }

  function registrarIpc() {
    const manejar = (canal, fn) => ipcMain.handle(canal, async (e, ...args) => {
      desdeLaApp(e);
      return fn(...args);
    });

    manejar('estado', () => {
      versionEnviada = versionEventos;
      return instantanea(true);
    });

    manejar('actualizar', async () => {
      await Promise.all([consultarFeed('botón'), sincronizarBiblioteca('botón')]);
    });

    manejar('ajuste', ({ grupo, id, valor }) => {
      const v = Boolean(valor);
      if (grupo === 'eventos' && EVENTOS.some((x) => x.id === id)) estado.ajustes.eventos[id] = v;
      else if (grupo === 'contenidos' && CONTENIDOS.some((x) => x.id === id)) estado.ajustes.contenidos[id] = v;
      else if (grupo === 'general' && id === 'avisarPoseidos') estado.ajustes.avisarPoseidos = v;
      else throw new Error(`ajuste desconocido: ${grupo}/${id}`);
      guardar();
      emitir();
    });

    // Sin emitir: la ventana ya tiene el filtro, y repintarla por guardarlo no aporta nada.
    manejar('filtro', (filtro) => {
      estado.ajustes.filtro = normalizarFiltro(filtro);
      guardar();
    });

    manejar('marcar', ({ appid, tengo }) => {
      const id = Number(appid);
      if (!Number.isFinite(id)) throw new Error('appid no válido');
      estado.biblioteca = marcar(estado.biblioteca, id, Boolean(tengo));
      registrar(`biblioteca: ${id} marcado a mano como ${tengo ? 'poseído' : 'no poseído'}`);
      guardar();
      emitir();
    });

    manejar('steam:login', async () => {
      const ok = await abrirLogin(ventana, ICONO_ICO, PRUEBA ? VENTANA_DE_PRUEBA : null);
      registrar('login de Steam:', ok ? 'sesión iniciada' : 'ventana cerrada sin sesión');
      if (ok) await sincronizarBiblioteca('login');
      return ok;
    });

    manejar('steam:salir', async () => {
      await cerrarSesionSteam();
      // salir a proposito no es una sesion caducada: no debe saltar el aviso rojo
      estado.biblioteca = { ...estado.biblioteca, api: [], deseados: [], sincronizado: null, estado: 'sin_sesion', mensaje: null };
      registrar('biblioteca: sesión de Steam cerrada');
      guardar();
      emitir();
    });

    manejar('steam:sincronizar', () => sincronizarBiblioteca('ajustes'));

    manejar('enlace', (url) => abrirExterno(url));

    manejar('inicio-windows', (activo) => cambiarInicioWindows(activo));

    // aviso de prueba con un evento real, para ver como queda el toast con imagen
    manejar('probar-aviso', async () => {
      const ahora = Date.now();
      const evs = eventosActivos(estado.ajustes);
      const cos = contenidosActivos(estado.ajustes);
      const candidato = eventos.find((e) => esUrgente(e) && !caducado(e, ahora) && visible(e, evs, cos) && imagenDe(e))
        ?? eventos.find((e) => visible(e, evs, cos));
      const aviso = candidato
        ? { clase: 'evento', evento: candidato, titulo: tituloDe(candidato), cuerpo: cuerpoDe(candidato) }
        : { clase: 'prueba', titulo: 'Aviso de prueba', cuerpo: 'Las notificaciones de Windows funcionan.' };
      registrar('aviso de prueba:', aviso.titulo, '|', aviso.cuerpo);
      return avisador.mostrar(aviso);
    });
  }

  // ---- arranque ----------------------------------------------------------------------

  app.on('second-instance', () => {
    registrar('segunda instancia: se muestra la ventana de la primera');
    mostrarVentana();
  });
  app.on('before-quit', () => { saliendo = true; });
  // la ventana nunca se cierra de verdad; la de login si, y no debe tumbar la app
  app.on('window-all-closed', () => {});

  app.whenReady().then(async () => {
    const datos = app.getPath('userData');
    rutas = {
      estado: join(datos, 'estado.json'),
      feed: join(datos, 'feed.json'),
      registro: join(datos, 'registro.log'),
    };
    registrar = crearRegistro(rutas.registro);
    guardarEstado = crearEscritor(rutas.estado);
    guardarFeed = crearEscritor(rutas.feed);

    const guardado = await leerJson(rutas.estado, null);
    if (guardado) {
      estado.ajustes = normalizarAjustes(guardado.ajustes);
      estado.biblioteca = normalizarBiblioteca(guardado.biblioteca);
      estado.vistos = Array.isArray(guardado.vistos) ? guardado.vistos : [];
      estado.arrancado = guardado.arrancado ?? null;
      estado.feed = { ...estado.feed, ...(guardado.feed ?? {}) };
      estado.avisoBandeja = Boolean(guardado.avisoBandeja);
    }
    registrar(`arranque v${app.getVersion()}${PRUEBA ? ' (modo de prueba)' : ''}: feed ${origen.tipo} ${origen.valor}, datos en ${datos}`);

    avisador = crearAvisador({
      icono: ICONO_PNG,
      registrar,
      // en prueba se prepara todo (imagen incluida) y se registra en vez de mostrarse
      simular: PRUEBA ? join(datos, 'avisos-simulados') : null,
      alPulsar: (aviso) => {
        registrar('aviso pulsado:', aviso.titulo);
        mostrarVentana();
        if (aviso.clase === 'evento') ventana.webContents.send('abrir-evento', aviso.evento.id);
      },
    });

    protocol.handle('rsg', servir);
    prepararSesionSteam();
    registrarIpc();

    await cargarCache();
    crearVentana(!arrancarOculta);

    if (!PRUEBA) {
      bandeja = new Tray(ICONO_ICO);
      bandeja.on('click', mostrarVentana);
      actualizarBandeja();
    }

    // lo que hubiera en la copia sin procesar (p. ej. si se corto la luz al guardar)
    procesarAvisos();
    consultarFeed('arranque');
    sincronizarBiblioteca('arranque');

    setInterval(() => consultarFeed('periódica'), CADA_FEED);
    setInterval(() => sincronizarBiblioteca('periódica'), CADA_BIBLIOTECA);
    // el texto "hace N min" del menu de la bandeja se queda viejo si nadie lo refresca
    setInterval(actualizarBandeja, 60_000);

    // tras suspender, los temporizadores no se han disparado: se consulta al volver
    powerMonitor.on('resume', () => {
      setTimeout(() => { consultarFeed('reanudar'); sincronizarBiblioteca('reanudar'); }, 15_000);
    });
  });
}
