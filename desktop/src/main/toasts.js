// Toasts de Windows con la cabecera del juego.
//
// Una app Win32 no puede poner una URL http en un toast: la imagen tiene que estar en
// disco. Se descarga a un temporal y se pasa como file:///. Si el toast con XML falla,
// se repite con la notificacion normal de Electron, que lleva el icono de la app.

import { Notification, net, app } from 'electron';
import { mkdir, writeFile, copyFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { toastXml, accionesDe } from '../logica/avisos.js';
import { imagenDe, esImagenPermitida } from '../logica/catalogo.js';

const MAX_VIVOS = 60;

/**
 * @param {{icono:string, alPulsar:(aviso:object)=>void, registrar:Function, simular?:string|null}} opciones
 *        icono: ruta al PNG de la app (puede estar dentro del asar)
 *        simular: carpeta donde dejar el XML de cada toast en vez de mostrarlo (pruebas)
 */
export function crearAvisador({ icono, alPulsar, registrar, simular = null }) {
  const dir = join(app.getPath('temp'), 'juegos-retirados-avisos');
  // Windows lee las imagenes del toast desde fuera del proceso: dentro del asar no
  // las ve. Se copia el logo junto a las cabeceras.
  const logo = join(dir, 'logo.png');
  const listo = mkdir(dir, { recursive: true }).then(() => copyFile(icono, logo)).catch((e) => registrar('aviso: sin logo', e.message));

  // Sin una referencia viva, el recolector se lleva la notificacion y con ella el
  // manejador de clic: el toast se ve, pero pulsarlo no hace nada.
  const vivos = [];
  const retener = (n) => {
    vivos.push(n);
    if (vivos.length > MAX_VIVOS) vivos.shift();
  };

  async function imagenLocal(ev) {
    const url = imagenDe(ev);
    if (!url || !esImagenPermitida(url)) return null;
    const ruta = join(dir, `${ev.appid}.jpg`);
    try {
      const s = await stat(ruta).catch(() => null);
      // las cabeceras cambian poco; una semana de cache basta y evita bajarla en cada aviso
      if (!s || Date.now() - s.mtimeMs > 7 * 86_400_000) {
        const r = await net.fetch(url, { signal: AbortSignal.timeout(15_000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        await writeFile(ruta, Buffer.from(await r.arrayBuffer()));
      }
      return pathToFileURL(ruta).href;
    } catch (e) {
      registrar('aviso: sin imagen para', ev.appid, e.message);
      return null;
    }
  }

  function simple(aviso) {
    const n = new Notification({ title: aviso.titulo, body: aviso.cuerpo, icon: icono });
    retener(n);
    n.on('click', () => alPulsar(aviso));
    n.on('show', () => registrar('aviso mostrado (simple):', aviso.titulo));
    n.show();
  }

  let simulados = 0;

  /** @returns {Promise<'xml'|'simple'|'no_soportado'|'simulado'>} */
  async function mostrar(aviso) {
    if (!simular && !Notification.isSupported()) {
      registrar('aviso: el sistema no admite notificaciones');
      return 'no_soportado';
    }
    await listo;
    const ev = aviso.clase === 'evento' ? aviso.evento : null;
    const imagen = ev ? await imagenLocal(ev) : null;
    const xml = toastXml({
      titulo: aviso.titulo,
      cuerpo: aviso.cuerpo,
      imagen,
      logo: pathToFileURL(logo).href,
      lanzar: ev ? `evento:${ev.id}` : aviso.clase,
      acciones: ev ? accionesDe(ev) : [],
    });

    // En prueba se hace todo menos mostrarlo: la imagen se descarga y el XML queda en
    // disco, para poder validarlo contra Windows sin que salga nada en pantalla.
    if (simular) {
      await mkdir(simular, { recursive: true });
      const ruta = join(simular, `${String(++simulados).padStart(2, '0')}-${aviso.clase}.xml`);
      await writeFile(ruta, xml);
      registrar('aviso simulado:', aviso.titulo, '|', aviso.cuerpo, imagen ? '(con imagen)' : '(sin imagen)', '->', ruta);
      return 'simulado';
    }

    try {
      const n = new Notification({ toastXml: xml });
      retener(n);
      n.on('show', () => registrar('aviso mostrado:', aviso.titulo, '|', aviso.cuerpo, imagen ? '(con imagen)' : '(sin imagen)'));
      n.on('click', () => alPulsar(aviso));
      n.on('failed', (_e, error) => {
        registrar('aviso: el toast falló, se repite sin imagen:', error);
        simple(aviso);
      });
      n.show();
      return 'xml';
    } catch (e) {
      registrar('aviso: no se pudo crear el toast:', e.message);
      simple(aviso);
      return 'simple';
    }
  }

  return { mostrar };
}
