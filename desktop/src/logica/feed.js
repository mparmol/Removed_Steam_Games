// Origen y validacion del feed. Sin red: eso lo hace main/feed.js.

export const FEED_POR_DEFECTO = 'https://mparmol.github.io/Removed_Steam_Games/feed/latest.json';

/**
 * RSG_FEED permite apuntar a otra URL o a un fichero local, para probar con una copia
 * del feed que ya traiga campos que el publicado aun no tiene.
 * @returns {{tipo:'url'|'fichero', valor:string}}
 */
export function origenFeed(valor) {
  const v = (valor ?? '').trim();
  if (!v) return { tipo: 'url', valor: FEED_POR_DEFECTO };
  if (/^https?:\/\//i.test(v)) return { tipo: 'url', valor: v };
  if (/^file:\/\//i.test(v)) return { tipo: 'fichero', valor: decodeURIComponent(new URL(v).pathname.replace(/^\/([a-z]:)/i, '$1')) };
  return { tipo: 'fichero', valor: v };
}

/**
 * Convierte el texto del feed en eventos. Lanza si no es un array de eventos: un feed
 * roto NO debe pisar la copia buena guardada en disco.
 */
export function analizarFeed(texto) {
  const datos = JSON.parse(texto);
  if (!Array.isArray(datos)) throw new Error('el feed no es una lista de eventos');
  const eventos = datos.filter((e) => e && typeof e.id === 'string' && typeof e.tipo === 'string' && Number.isFinite(Number(e.appid)));
  if (datos.length > 0 && eventos.length === 0) throw new Error('el feed no trae ningún evento válido');
  return eventos.map((e) => ({
    ...e,
    appid: Number(e.appid),
    app_type: e.app_type || 'otro',
    nombre: e.nombre ?? '',
    enlaces: e.enlaces ?? {},
  }));
}

/** Motivo de un fallo de red en palabras, no en codigos de Chromium. */
export function motivoLegible(error) {
  const m = String(error?.message ?? error ?? '');
  if (error?.name === 'TimeoutError' || /ERR_TIMED_OUT|timed? ?out/i.test(m)) return 'el servidor tardó demasiado en responder';
  if (/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_NETWORK_IO_SUSPENDED/.test(m)) return 'no hay conexión a internet';
  if (/ERR_NAME_NOT_RESOLVED|ERR_NAME_RESOLUTION_FAILED/.test(m)) return 'no se encuentra el servidor';
  if (/ERR_CONNECTION_(REFUSED|RESET|CLOSED|TIMED_OUT)|ERR_ADDRESS_UNREACHABLE/.test(m)) return 'el servidor no responde';
  return m || 'error desconocido';
}
