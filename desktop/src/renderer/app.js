// Ventana principal. Sin framework: el DOM se construye con `h` y nunca con innerHTML,
// porque los nombres y extractos vienen de un feed y no hay que interpretarlos.

import {
  ESTADOS, EVENTOS, CONTENIDOS, infoEstado, etiquetaContenido, imagenDe, nombreDe, nombreFuente, normalizarFiltro,
  eventosActivos, contenidosActivos,
} from '../logica/catalogo.js';
import { estadoDe, etiquetaEstado, colorEstado, caducado } from '../logica/reglas.js';
import { vista, filtroVacio, hayFiltro } from '../logica/lista.js';
import { fechaRelativa, fechaHora, cuentaAtras, valoracion, antiguedad } from '../logica/fechas.js';

const puente = window.rsg;
const $ = (id) => document.getElementById(id);

const TEXTO_LIMITADO = 'Steam aún está evaluando este juego («Profile Features Limited»): '
  + 'sus logros no cuentan para tu perfil ni para los contadores globales.';

const app = {
  datos: null,
  eventos: [],
  porId: new Map(),
  version: -1,
  filtro: filtroVacio(),
  plegadas: new Map(ESTADOS.map((e) => [e.id, e.plegada])),
  plegadasAntesDeBuscar: null,
  tarjetas: new Map(),
  secciones: new Map(),
  vista: null,
  detalleId: null,
  pendienteAbrir: null,
  ocultarAvisoSesion: false,
  resultadoPrueba: null,
};

// ---- utilidades de DOM ---------------------------------------------------------------

function h(etiqueta, props, ...hijos) {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'vars') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of hijos.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

function iniciales(nombre) {
  const palabras = nombre.match(/[\p{L}\p{N}]+/gu) ?? ['?'];
  const latinas = palabras.filter((p) => /^[\p{Script=Latin}\p{N}]/u.test(p));
  const base = latinas.length > 0 ? latinas : palabras;
  return base.slice(0, 2).map((p) => [...p][0]).join('').toUpperCase();
}

function interruptor(marcado, alCambiar, etiquetaAria) {
  const entrada = h('input', { type: 'checkbox', role: 'switch', 'aria-label': etiquetaAria });
  entrada.checked = Boolean(marcado);
  entrada.addEventListener('change', () => alCambiar(entrada.checked));
  return h('span', { class: 'interruptor' }, entrada, h('span', { class: 'pista' }));
}

const urlImagen = (url) => `/img?u=${encodeURIComponent(url)}`;

/** Cabecera de Steam, o el marcador con el color del estado si no hay o falla. */
function portada(ev, clase, perezosa = true) {
  const caja = h('div', { class: clase });
  const marcador = () => h('div', { class: 'marcador', 'aria-hidden': 'true' }, iniciales(nombreDe(ev)));
  const url = imagenDe(ev);
  if (!url) {
    caja.append(marcador());
    return caja;
  }
  const img = h('img', { src: urlImagen(url), alt: '', loading: perezosa ? 'lazy' : 'eager', decoding: 'async' });
  img.addEventListener('error', () => img.replaceWith(marcador()), { once: true });
  caja.append(img);
  return caja;
}

const claseNota = (v) => (v >= 70 ? 'buena' : v >= 40 ? 'media' : 'mala');

// ---- contexto comun ------------------------------------------------------------------

function contexto() {
  const d = app.datos;
  return {
    ahora: Date.now(),
    eventosActivos: eventosActivos(d.ajustes),
    contenidosActivos: contenidosActivos(d.ajustes),
    poseidos: new Set(d.biblioteca.poseidos),
    deseados: new Set(d.biblioteca.deseados),
  };
}

// ---- tarjetas ------------------------------------------------------------------------

function insignias(ev, poseida, deseado) {
  return h('div', { class: 'insignias' },
    poseida && h('span', { class: 'insignia tienes' }, 'La tienes'),
    deseado && h('span', { class: 'insignia deseado' }, 'Deseado'),
    ev.limitado === true && h('span', { class: 'insignia limitado', 'data-tip': TEXTO_LIMITADO }, 'Funciones limitadas'));
}

function lineaPlazo(plazo) {
  if (!plazo) return null;
  const clase = ['plazo', plazo.urgente && 'urgente', plazo.pasado && 'pasado'].filter(Boolean).join(' ');
  return h('div', { class: clase }, plazo.texto);
}

/**
 * Las tarjetas se reutilizan mientras no cambie nada de lo que pintan. Asi el refresco
 * de cada minuto (para que "hace 3 min" no se quede viejo) no recarga las imagenes ni
 * mueve el scroll.
 */
function tarjeta(ev, ctx) {
  const poseida = ctx.poseidos.has(ev.appid);
  const deseado = ctx.deseados.has(ev.appid);
  const relativa = fechaRelativa(ev.detectado, ctx.ahora);
  const plazo = cuentaAtras(ev, ctx.ahora);
  const estado = estadoDe(ev, ctx.ahora);
  const firma = [app.version, poseida, deseado, relativa, plazo?.texto, plazo?.urgente, estado].join('|');
  const previa = app.tarjetas.get(ev.id);
  if (previa?.firma === firma) return previa.el;

  const val = valoracion(ev);
  const nombre = nombreDe(ev);
  const el = h('article', {
    class: poseida ? 'tarjeta poseida' : 'tarjeta',
    tabindex: '0',
    role: 'button',
    'aria-label': nombre,
    'data-id': ev.id,
    vars: { '--c': colorEstado(ev, ctx.ahora) },
  },
  portada(ev, 'portada'),
  h('div', { class: 'cuerpo' },
    h('div', { class: 'cabeza' },
      h('h3', { class: 'nombre', title: nombre }, nombre),
      h('span', { class: 'pastilla' }, etiquetaEstado(ev, ctx.ahora))),
    h('div', { class: 'datos' },
      ev.precio && h('span', { class: 'precio' }, ev.precio),
      val && h('span', { class: `nota ${claseNota(val.valor)}` }, val.nota),
      val?.resenas && h('span', {}, val.resenas),
      ev.app_type !== 'game' && h('span', {}, etiquetaContenido(ev.app_type)),
      h('span', { class: 'fecha', title: fechaHora(ev.detectado) }, relativa)),
    insignias(ev, poseida, deseado),
    lineaPlazo(plazo)));

  app.tarjetas.set(ev.id, { firma, el });
  return el;
}

// ---- lista ---------------------------------------------------------------------------

function seccion(s, ctx) {
  let entrada = app.secciones.get(s.id);
  if (!entrada) {
    const recuento = h('span', { class: 'recuento' });
    const cabecera = h('button', { class: 'cabecera-seccion', 'aria-expanded': 'true' },
      h('span', { class: 'barra' }),
      h('span', { class: 'titulo' }, s.etiqueta),
      recuento,
      h('span', { class: 'regla' }),
      h('span', { class: 'galon', 'aria-hidden': 'true' }));
    const rejilla = h('div', { class: 'rejilla' });
    const el = h('section', { class: 'seccion', vars: { '--c': s.color } }, cabecera, rejilla);
    cabecera.addEventListener('click', () => {
      app.plegadas.set(s.id, !app.plegadas.get(s.id));
      pintarLista();
    });
    entrada = { el, cabecera, recuento, rejilla };
    app.secciones.set(s.id, entrada);
  }
  const plegada = Boolean(app.plegadas.get(s.id));
  entrada.el.classList.toggle('plegada', plegada);
  entrada.cabecera.setAttribute('aria-expanded', String(!plegada));
  entrada.recuento.textContent = String(s.eventos.length);
  // lo plegado no se construye: "Ya no se vende" son mas de mil tarjetas
  if (plegada) entrada.rejilla.replaceChildren();
  else entrada.rejilla.replaceChildren(...s.eventos.map((ev) => tarjeta(ev, ctx)));
  return entrada.el;
}

function vacio() {
  const d = app.datos;
  if (app.eventos.length === 0) {
    if (d.feed.cargando) return h('div', { class: 'vacio' }, h('h2', {}, 'Cargando el feed…'));
    return h('div', { class: 'vacio' },
      h('h2', {}, 'No hay datos todavía'),
      h('p', {}, d.feed.error
        ? `No se pudo descargar el feed (${d.feed.error}) y no hay ninguna copia guardada. Comprueba la conexión y vuelve a intentarlo.`
        : 'Aún no se ha descargado el feed.'),
      h('button', { class: 'boton principal', onclick: actualizar }, 'Actualizar'));
  }
  const conFiltro = hayFiltro(app.filtro) || app.filtro.busqueda;
  return h('div', { class: 'vacio' },
    h('h2', {}, 'Nada que mostrar'),
    h('p', {}, conFiltro
      ? 'Ningún aviso cumple la búsqueda y los filtros actuales.'
      : 'Todo lo que trae el feed está apagado en Ajustes. Enciende algún tipo de aviso o de contenido.'),
    conFiltro
      ? h('button', { class: 'boton principal', onclick: borrarFiltros }, 'Borrar filtros')
      : h('button', { class: 'boton principal', onclick: abrirAjustes }, 'Abrir ajustes'));
}

/** Guarda el filtro si ha cambiado desde lo ultimo guardado (la busqueda no cuenta). */
function guardarFiltroSiCambio() {
  if (!app.filtroGuardado) return; // hasta leer el guardado no se pisa nada
  const actual = JSON.stringify(normalizarFiltro(app.filtro));
  if (actual === app.filtroGuardado) return;
  app.filtroGuardado = actual;
  puente.guardarFiltro(JSON.parse(actual)).catch(() => {});
}

function pintarLista() {
  guardarFiltroSiCambio();
  const ctx = contexto();
  const v = vista(app.eventos, {
    eventos: ctx.eventosActivos,
    contenidos: ctx.contenidosActivos,
    poseidos: ctx.poseidos,
    deseados: ctx.deseados,
    filtro: app.filtro,
    ahora: ctx.ahora,
  });
  app.vista = v;
  const lista = $('lista');
  if (v.secciones.length === 0) lista.replaceChildren(vacio());
  else lista.replaceChildren(...v.secciones.map((s) => seccion(s, ctx)));
  pintarResumenFiltro();
  if (!$('panel-filtro').hidden) pintarPanelFiltro();
}

// ---- filtro --------------------------------------------------------------------------

const etiquetaContenidoPlural = (id) => CONTENIDOS.find((c) => c.id === id)?.etiqueta ?? etiquetaContenido(id);

function opcion(texto, n, elegida, alElegir, color) {
  return h('button', {
    class: 'opcion',
    role: 'radio',
    'aria-checked': String(elegida),
    disabled: n === 0 && !elegida,
    vars: color ? { '--c': color } : null,
    onclick: alElegir,
  },
  color && h('span', { class: 'punto' }),
  h('span', {}, texto),
  h('span', { class: 'cifra' }, String(n)));
}

function casilla(texto, marcada, alCambiar) {
  const entrada = h('input', { type: 'checkbox' });
  entrada.checked = marcada;
  entrada.addEventListener('change', () => alCambiar(entrada.checked));
  return h('label', { class: 'casilla' }, entrada, texto);
}

function pintarPanelFiltro() {
  const v = app.vista;
  const f = app.filtro;
  $('panel-filtro').replaceChildren(
    h('div', { class: 'grupo-filtro', role: 'radiogroup', 'aria-label': 'Estado' },
      h('h4', {}, 'Estado'),
      opcion('Todo', v.totalEstados, f.estado === null, () => elegirEstado(null)),
      v.opcionesEstado.map((o) => opcion(o.etiqueta, o.n, f.estado === o.id, () => elegirEstado(o.id), o.color))),
    h('div', { class: 'grupo-filtro', role: 'radiogroup', 'aria-label': 'Contenido' },
      h('h4', {}, 'Contenido'),
      opcion('Cualquiera', v.totalContenidos, f.contenido === null, () => elegirContenido(null)),
      v.opcionesContenido.map((o) => opcion(etiquetaContenidoPlural(o.id), o.n, f.contenido === o.id, () => elegirContenido(o.id)))),
    h('div', { class: 'casillas-filtro' },
      casilla('Ocultar los que tengo', f.ocultarPoseidos, (v2) => { f.ocultarPoseidos = v2; pintarLista(); }),
      casilla('Solo lo de hoy', f.soloHoy, (v2) => { f.soloHoy = v2; pintarLista(); }),
      casilla('Ocultar «Funciones limitadas»', f.ocultarLimitados, (v2) => { f.ocultarLimitados = v2; pintarLista(); })));
}

function elegirEstado(id) {
  app.filtro.estado = id;
  // elegir un estado es querer verlo: su seccion se despliega aunque empiece plegada
  if (id) app.plegadas.set(id, false);
  pintarLista();
}

function elegirContenido(id) {
  app.filtro.contenido = id;
  pintarLista();
}

function abrirFiltro(abrir) {
  const panel = $('panel-filtro');
  panel.hidden = !abrir;
  $('boton-filtro').setAttribute('aria-expanded', String(abrir));
  if (abrir) pintarPanelFiltro();
}

function borrarFiltros() {
  const busqueda = app.filtro.busqueda;
  app.filtro = { ...filtroVacio(), busqueda };
  pintarLista();
}

function pintarResumenFiltro() {
  const f = app.filtro;
  const caja = $('resumen-filtro');
  const n = [f.estado, f.contenido, f.ocultarPoseidos, f.soloHoy, f.ocultarLimitados].filter(Boolean).length;
  const contador = $('filtros-activos');
  contador.hidden = n === 0;
  contador.textContent = String(n);

  if (!hayFiltro(f) && !f.busqueda) {
    caja.hidden = true;
    return;
  }
  const chip = (texto, quitar) => h('span', { class: 'chip' }, texto,
    h('button', { 'aria-label': `Quitar ${texto}`, onclick: quitar }, '✕'));
  caja.hidden = false;
  // replaceChildren convierte null y false en texto: se filtran antes
  caja.replaceChildren(...[
    f.estado && chip(`Estado: ${infoEstado(f.estado).etiqueta}`, () => elegirEstado(null)),
    f.contenido && chip(`Contenido: ${etiquetaContenidoPlural(f.contenido)}`, () => elegirContenido(null)),
    f.ocultarPoseidos && chip('Sin los que tengo', () => { f.ocultarPoseidos = false; pintarLista(); }),
    f.soloHoy && chip('Solo lo de hoy', () => { f.soloHoy = false; pintarLista(); }),
    f.ocultarLimitados && chip('Sin funciones limitadas', () => { f.ocultarLimitados = false; pintarLista(); }),
    h('span', { class: 'dato-sesion' }, `${app.vista?.total ?? 0} ${app.vista?.total === 1 ? 'resultado' : 'resultados'}`),
    hayFiltro(f) && h('button', { class: 'enlace-borrar', onclick: borrarFiltros }, 'Borrar filtros'),
  ].filter(Boolean));
}

// ---- avisos en pantalla --------------------------------------------------------------

function iniciarSesion(boton) {
  if (boton) boton.disabled = true;
  puente.iniciarSesion().finally(() => { if (boton) boton.disabled = false; });
}

function pintarAvisos() {
  const d = app.datos;
  const b = d.biblioteca;
  const avisos = [];

  if (b.estado === 'caducada') {
    const boton = h('button', { class: 'boton principal' }, 'Volver a iniciar sesión');
    boton.addEventListener('click', () => iniciarSesion(boton));
    avisos.push(h('div', { class: 'aviso grave', role: 'alert' },
      h('span', { class: 'icono-aviso' }, '!'),
      h('div', { class: 'aviso-texto' },
        h('strong', {}, 'Tu sesión de Steam ha caducado'),
        h('span', {}, b.sincronizado
          ? `La lista de juegos que tienes está congelada desde el ${conRelativa(b.sincronizado, Date.now())}. Lo que hayas comprado después sale como «no la tienes».`
          : 'Steam no ha devuelto tu biblioteca. Hasta que vuelvas a entrar, no se sabe qué juegos tienes.')),
      boton));
  } else if (b.estado === 'sin_sesion' && !app.ocultarAvisoSesion) {
    const boton = h('button', { class: 'boton principal' }, 'Iniciar sesión en Steam');
    boton.addEventListener('click', () => iniciarSesion(boton));
    avisos.push(h('div', { class: 'aviso info' },
      h('span', { class: 'icono-aviso' }, 'i'),
      h('div', { class: 'aviso-texto' },
        h('strong', {}, 'Inicia sesión en Steam para marcar lo que ya tienes'),
        h('span', {}, 'Así no te avisará de juegos de tu biblioteca y verás destacados los de tu lista de deseados.')),
      boton,
      h('button', { class: 'boton-icono', 'aria-label': 'Ocultar', title: 'Ocultar', onclick: () => { app.ocultarAvisoSesion = true; pintarAvisos(); } }, '✕')));
  } else if (b.estado === 'error') {
    avisos.push(h('div', { class: 'aviso' },
      h('span', { class: 'icono-aviso' }, '!'),
      h('div', { class: 'aviso-texto' },
        h('strong', {}, 'No se pudo sincronizar la biblioteca'),
        h('span', {}, `${b.mensaje ?? 'Error desconocido'}. Se usa la del ${b.sincronizado ? fechaHora(b.sincronizado) : '—'}.`)),
      h('button', { class: 'boton', onclick: () => puente.sincronizar() }, 'Reintentar')));
  }

  if (d.feed.error && app.eventos.length > 0) {
    avisos.push(h('div', { class: 'aviso' },
      h('span', { class: 'icono-aviso' }, '!'),
      h('div', { class: 'aviso-texto' },
        h('strong', {}, 'Sin conexión con el feed'),
        h('span', {}, `Se muestra lo guardado el ${d.feed.descargado ? fechaHora(d.feed.descargado) : '—'}. Motivo: ${d.feed.error}.`)),
      h('button', { class: 'boton', onclick: actualizar }, 'Reintentar')));
  }

  if (d.feed.local) {
    avisos.push(h('div', { class: 'aviso info' },
      h('span', { class: 'icono-aviso' }, 'i'),
      h('div', { class: 'aviso-texto' },
        h('strong', {}, 'Feed de pruebas'),
        h('span', {}, `Se lee de ${d.feed.origen} en vez del feed publicado.`))));
  }

  $('avisos').replaceChildren(...avisos);
}

function pintarCabecera() {
  const d = app.datos;
  document.body.classList.toggle('cargando', Boolean(d.feed.cargando || d.biblioteca.sincronizando));
  const estado = $('estado-feed');
  if (d.feed.cargando) estado.textContent = 'Consultando…';
  else if (d.feed.error) estado.textContent = 'Sin conexión';
  else if (d.feed.consultado) estado.textContent = `Actualizado ${fechaRelativa(d.feed.consultado, Date.now())}`;
  else estado.textContent = '';
  estado.title = d.feed.descargado ? `Última descarga con cambios: ${fechaHora(d.feed.descargado)}` : '';
}

// ---- detalle -------------------------------------------------------------------------

/** "9 dic 2026, 08:14 (hace 3 h)"; la relativa solo si dice algo que la fecha no dice. */
function conRelativa(iso, ahora) {
  const relativa = fechaRelativa(iso, ahora);
  return /^(hace|ahora|ayer)/.test(relativa) ? `${fechaHora(iso)} (${relativa})` : fechaHora(iso);
}

function fila(dt, dd) {
  return dd ? [h('dt', {}, dt), h('dd', {}, dd)] : null;
}

function explicacionPosesion(ev) {
  const b = app.datos.biblioteca;
  if (b.marcados.includes(ev.appid)) return 'Marcado a mano.';
  if (b.desmarcados.includes(ev.appid)) {
    return b.api.includes(ev.appid) ? 'Desmarcado a mano: Steam dice que sí la tienes.' : 'Desmarcado a mano.';
  }
  if (b.api.includes(ev.appid)) return 'Según tu biblioteca de Steam.';
  if (b.estado === 'sin_sesion') return 'Sin sesión de Steam: márcalo a mano o inicia sesión en Ajustes.';
  return 'No aparece en tu biblioteca de Steam.';
}

function pintarDetalle() {
  const dlg = $('detalle');
  const ev = app.porId.get(app.detalleId);
  if (!ev) {
    if (dlg.open) dlg.close();
    return;
  }
  const ctx = contexto();
  const poseida = ctx.poseidos.has(ev.appid);
  const deseado = ctx.deseados.has(ev.appid);
  const val = valoracion(ev);
  const plazo = cuentaAtras(ev, ctx.ahora);
  const sinFechaYaPaso = !ev.vence && caducado(ev, ctx.ahora);
  const enlaces = ev.enlaces ?? {};
  const boton = (texto, url, principal) => url && h('button', {
    class: principal ? 'boton principal' : 'boton',
    onclick: () => puente.abrir(url),
  }, texto);

  const cerrar = h('button', { class: 'cerrar', 'aria-label': 'Cerrar', onclick: () => dlg.close() }, '✕');

  dlg.replaceChildren(h('div', { vars: { '--c': colorEstado(ev, ctx.ahora) } },
    h('div', { class: 'detalle-portada' }, portada(ev, 'detalle-imagen', false), cerrar),
    h('div', { class: 'detalle-cuerpo' },
      h('div', { class: 'fila-estado' },
        h('span', { class: 'pastilla' }, etiquetaEstado(ev, ctx.ahora)),
        poseida && h('span', { class: 'insignia tienes' }, 'La tienes'),
        deseado && h('span', { class: 'insignia deseado' }, 'Deseado'),
        ev.limitado === true && h('span', { class: 'insignia limitado', 'data-tip': TEXTO_LIMITADO }, 'Funciones limitadas')),
      h('h2', {}, nombreDe(ev)),
      lineaPlazo(plazo),
      h('div', { class: 'botonera' },
        boton('Ver en Steam', enlaces.steam, true),
        boton('SteamDB', enlaces.steamdb),
        boton('Buscar clave en Allkeyshop', enlaces.allkeyshop),
        boton('Anuncio del desarrollador', enlaces.anuncio)),
      h('label', { class: 'tengo' },
        interruptor(poseida, (v) => puente.marcar(ev.appid, v), 'La tengo'),
        h('span', { class: 'ajuste-texto' },
          h('strong', {}, 'La tengo'),
          h('span', { class: 'explicacion' }, explicacionPosesion(ev)))),
      h('dl', { class: 'ficha' },
        fila('Estado', etiquetaEstado(ev, ctx.ahora)),
        fila('Contenido', etiquetaContenido(ev.app_type)),
        fila('Precio', ev.precio),
        fila('Valoración', val && (val.resenas ? `${val.nota} (${val.resenas})` : val.nota)),
        fila('Detectado', conRelativa(ev.detectado, ctx.ahora)),
        fila('Plazo', ev.vence ? fechaHora(ev.vence) : sinFechaYaPaso ? 'Sin fecha de fin: se da por terminada a los 14 días' : null),
        fila('Último cambio en Steam', antiguedad(ev.antiguedad_dias)),
        fila('Fuente', nombreFuente(ev.fuente)),
        fila('Confianza', { confirmado: 'Confirmado', provisional: 'Provisional' }[ev.confianza] ?? ev.confianza),
        fila('AppID', String(ev.appid))),
      ev.detalle && h('blockquote', { class: 'extracto' }, ev.detalle),
      ev.limitado === true && h('div', { class: 'nota-limitado' }, h('strong', {}, 'Funciones limitadas. '), TEXTO_LIMITADO))));
}

function abrirDetalle(id) {
  if (!app.porId.has(id)) return;
  app.detalleId = id;
  pintarDetalle();
  const dlg = $('detalle');
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}

// ---- ajustes -------------------------------------------------------------------------

function ajuste(titulo, descripcion, marcado, alCambiar) {
  return h('label', { class: 'ajuste' },
    h('span', { class: 'ajuste-texto' }, h('strong', {}, titulo), descripcion && h('span', {}, descripcion)),
    interruptor(marcado, alCambiar, titulo));
}

function pintarAjustes() {
  const dlg = $('ajustes');
  if (!dlg.open) return;
  const scroll = dlg.scrollTop;
  const d = app.datos;
  const b = d.biblioteca;
  const ahora = Date.now();

  const estadoSesion = {
    ok: ['Sesión iniciada', '#4CC764'],
    caducada: ['Sesión caducada', '#E5484D'],
    sin_sesion: ['Sin iniciar sesión', '#8FA3B8'],
    error: ['Error al sincronizar', '#F5A623'],
  }[b.estado] ?? [b.estado, '#8FA3B8'];

  const botonLogin = h('button', { class: 'boton principal' }, b.estado === 'ok' ? 'Volver a iniciar sesión' : 'Iniciar sesión en Steam');
  botonLogin.addEventListener('click', () => iniciarSesion(botonLogin));

  const botonPrueba = h('button', { class: 'boton' }, 'Probar aviso');
  botonPrueba.addEventListener('click', async () => {
    botonPrueba.disabled = true;
    try {
      const r = await puente.probarAviso();
      app.resultadoPrueba = {
        no_soportado: 'Windows no admite notificaciones aquí.',
        simulado: 'Modo de prueba: el aviso se ha preparado y registrado, sin mostrarlo.',
      }[r] ?? 'Aviso enviado. Si no lo ves, revisa el modo No molestar de Windows.';
    } catch (e) {
      app.resultadoPrueba = `No se pudo enviar: ${e.message}`;
    }
    pintarAjustes();
  });

  const correcciones = b.marcados.length + b.desmarcados.length;

  dlg.replaceChildren(
    h('div', { class: 'ajustes-cabecera' },
      h('h2', {}, 'Ajustes'),
      h('button', { class: 'cerrar', 'aria-label': 'Cerrar', onclick: () => dlg.close() }, '✕')),

    h('section', { class: 'bloque' },
      h('h3', {}, 'Tu cuenta de Steam'),
      h('p', {}, 'Con la sesión iniciada se sabe qué juegos tienes, free-to-play incluidos. La sesión se queda en este PC: no se envía a ningún servidor ni al repositorio.'),
      h('div', { class: 'estado-sesion', vars: { '--c': estadoSesion[1] } }, estadoSesion[0]),
      h('div', { class: 'dato-sesion' }, b.sincronizado
        ? `Última sincronización: ${conRelativa(b.sincronizado, ahora)}. ${b.juegos} juegos, ${b.deseados.length} deseados.`
        : 'Última sincronización: nunca.'),
      b.mensaje && h('div', { class: 'dato-sesion error' }, b.mensaje),
      correcciones > 0 && h('div', { class: 'dato-sesion' }, `Correcciones a mano: ${b.marcados.length} marcados, ${b.desmarcados.length} desmarcados.`),
      h('div', { class: 'fila-botones' },
        botonLogin,
        h('button', { class: 'boton', disabled: b.sincronizando, onclick: () => puente.sincronizar() }, b.sincronizando ? 'Sincronizando…' : 'Sincronizar ahora'),
        b.estado !== 'sin_sesion' && h('button', { class: 'boton peligro', onclick: () => puente.cerrarSesion() }, 'Cerrar sesión'))),

    h('section', { class: 'bloque' },
      h('h3', {}, 'Qué quieres que te avise'),
      h('p', {}, 'Lo que apagues aquí deja de avisarse y deja de aparecer en la lista.'),
      EVENTOS.map((e) => ajuste(e.etiqueta, e.descripcion, d.ajustes.eventos[e.id], (v) => puente.cambiarAjuste('eventos', e.id, v)))),

    h('section', { class: 'bloque' },
      h('h3', {}, 'Qué contenido te interesa'),
      h('p', {}, 'Se aplica a lo retirado y a lo que deja de venderse, que es el grueso del volumen. Los preavisos y los juegos gratis se ven siempre, sean del contenido que sean.'),
      CONTENIDOS.map((c) => ajuste(c.etiqueta, c.descripcion, d.ajustes.contenidos[c.id], (v) => puente.cambiarAjuste('contenidos', c.id, v)))),

    h('section', { class: 'bloque' },
      h('h3', {}, 'Avisos'),
      ajuste('Avisar también de lo que ya tengo', 'Si está apagado, los juegos de tu biblioteca no generan notificación.', d.ajustes.avisarPoseidos, (v) => puente.cambiarAjuste('general', 'avisarPoseidos', v)),
      h('div', { class: 'fila-botones' }, botonPrueba),
      app.resultadoPrueba && h('div', { class: 'resultado' }, app.resultadoPrueba),
      d.sistema.prueba && h('div', { class: 'dato-sesion error' }, 'Modo de prueba (RSG_PRUEBA): los avisos se preparan y se registran, pero no se muestran.')),

    h('section', { class: 'bloque' },
      h('h3', {}, 'Escritorio'),
      ajuste('Iniciar con Windows', 'Arranca oculta en la bandeja y vigila desde el inicio.', d.sistema.inicioWindows, (v) => puente.inicioWindows(v))),

    h('div', { class: 'pie-ajustes' },
      h('p', {}, `Feed: ${d.feed.origen}`),
      h('p', {}, `Consultado: ${d.feed.consultado ? conRelativa(d.feed.consultado, ahora) : 'nunca'}. Con cambios: ${d.feed.descargado ? fechaHora(d.feed.descargado) : 'nunca'}.`),
      h('p', {}, `Versión ${d.sistema.version}`)));
  dlg.scrollTop = scroll;
}

function abrirAjustes() {
  const dlg = $('ajustes');
  if (!dlg.open) dlg.showModal();
  pintarAjustes();
}

// ---- tooltip -------------------------------------------------------------------------

function prepararTooltip() {
  // se guarda la referencia: al repintar un dialogo el tooltip puede salir del DOM
  const tip = $('tooltip');
  app.tip = tip;
  document.addEventListener('mouseover', (e) => {
    const objetivo = e.target.closest?.('[data-tip]');
    if (!objetivo) return;
    tip.textContent = objetivo.getAttribute('data-tip');
    // dentro de un <dialog> modal el tooltip tiene que vivir en su capa superior
    const capa = objetivo.closest('dialog') ?? document.body;
    if (tip.parentElement !== capa) capa.append(tip);
    tip.hidden = false;
    const r = objetivo.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const x = Math.min(Math.max(8, r.left), window.innerWidth - t.width - 8);
    const y = r.bottom + 8 + t.height > window.innerHeight ? r.top - t.height - 8 : r.bottom + 8;
    tip.style.setProperty('left', `${x}px`);
    tip.style.setProperty('top', `${y}px`);
  });
  document.addEventListener('mouseout', (e) => {
    if (e.target.closest?.('[data-tip]')) tip.hidden = true;
  });
}

// ---- estado y eventos ----------------------------------------------------------------

function pintarTodo() {
  if (!app.datos) return;
  pintarCabecera();
  pintarAvisos();
  pintarLista();
  if ($('detalle').open) pintarDetalle();
  pintarAjustes();
}

function aplicar(datos) {
  const previos = app.datos;
  app.datos = { ...previos, ...datos };
  // El filtro guardado se recupera UNA vez, al arrancar: despues manda lo que se toque
  // en la ventana, y los avisos de cambios de otros ajustes no deben pisarlo.
  if (!app.filtroGuardado && datos.ajustes) {
    const guardado = normalizarFiltro(datos.ajustes.filtro);
    app.filtro = { ...app.filtro, ...guardado };
    app.filtroGuardado = JSON.stringify(guardado);
    if (guardado.estado) app.plegadas.set(guardado.estado, false);
  }
  if (datos.eventos) {
    app.eventos = datos.eventos;
    app.porId = new Map(datos.eventos.map((e) => [e.id, e]));
    app.version = datos.version;
    app.tarjetas.clear();
  }
  pintarTodo();
  if (app.pendienteAbrir && app.porId.has(app.pendienteAbrir)) {
    abrirDetalle(app.pendienteAbrir);
    app.pendienteAbrir = null;
  }
}

function actualizar() {
  puente.actualizar();
}

function prepararEventos() {
  const lista = $('lista');
  const abrirDesde = (e) => {
    const t = e.target.closest('.tarjeta');
    if (t) abrirDetalle(t.dataset.id);
  };
  lista.addEventListener('click', abrirDesde);
  lista.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('tarjeta')) {
      e.preventDefault();
      abrirDesde(e);
    }
  });

  let espera = null;
  $('busqueda').addEventListener('input', (e) => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      const q = e.target.value;
      const antes = app.filtro.busqueda;
      // al buscar se despliega todo, y al borrar la busqueda vuelve como estaba
      if (!antes.trim() && q.trim()) {
        app.plegadasAntesDeBuscar = new Map(app.plegadas);
        for (const id of app.plegadas.keys()) app.plegadas.set(id, false);
      } else if (antes.trim() && !q.trim() && app.plegadasAntesDeBuscar) {
        app.plegadas = app.plegadasAntesDeBuscar;
        app.plegadasAntesDeBuscar = null;
      }
      app.filtro.busqueda = q;
      pintarLista();
      $('lista').scrollTop = 0;
    }, 120);
  });

  $('boton-filtro').addEventListener('click', () => abrirFiltro($('panel-filtro').hidden));
  document.addEventListener('mousedown', (e) => {
    if (!$('panel-filtro').hidden && !e.target.closest('.ancla-filtro')) abrirFiltro(false);
  });

  $('boton-actualizar').addEventListener('click', actualizar);
  $('boton-ajustes').addEventListener('click', abrirAjustes);

  for (const id of ['detalle', 'ajustes']) {
    const dlg = $(id);
    // pulsar fuera del contenido (en el fondo oscuro) cierra
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', () => {
      app.tip.hidden = true;
      if (id === 'detalle') app.detalleId = null;
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('panel-filtro').hidden) abrirFiltro(false);
    if ((e.ctrlKey && e.key.toLowerCase() === 'f') || (e.key === '/' && document.activeElement?.tagName !== 'INPUT')) {
      e.preventDefault();
      $('busqueda').focus();
      $('busqueda').select();
    }
    if (e.key === 'F5') {
      e.preventDefault();
      actualizar();
    }
  });
}

async function arrancar() {
  prepararEventos();
  prepararTooltip();
  puente.alAbrirEvento((id) => {
    if (app.porId.has(id)) abrirDetalle(id);
    else app.pendienteAbrir = id;
  });
  puente.alCambiar(aplicar);
  aplicar(await puente.estado());
  // "hace 3 min", las cuentas atras y lo que pasa a "Ya pasó" dependen del reloj. Los
  // dialogos abiertos no se rehacen aqui: perderian el foco cada minuto.
  setInterval(() => {
    pintarCabecera();
    pintarAvisos();
    pintarLista();
  }, 60_000);
}

arrancar();
