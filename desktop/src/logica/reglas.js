// Reglas de visibilidad y de aviso, portadas de Topics.kt y de src/core/eventos.js.
// No se inventa nada aqui: si cambian alli, cambian aqui.

import { EVENTOS, YA_PASO, infoEstado } from './catalogo.js';

/** Tipos que jamas generan notificacion, solo entrada en el feed (eventos.js). */
export const SOLO_FEED = new Set(['bloqueo_regional']);

const TIPOS_EVENTO = new Set(EVENTOS.map((e) => e.id));

/** esUrgente de src/core/eventos.js, tal cual. */
export function esUrgente(ev) {
  if (SOLO_FEED.has(ev.tipo)) return false;
  // cerrar un preaviso no es noticia: del aviso ya se entero en su momento
  if (ev.fuente === 'seguimiento') return false;
  if (ev.tipo === 'gratis_activo' || ev.tipo === 'gratis_proximo') return true;
  // el preaviso es lo que permite comprarlo a tiempo: siempre interrumpe
  if (ev.tipo === 'retirada_anunciada') return true;
  if (ev.tipo === 'retirado' && ev.app_type === 'game') return true;
  // para el usuario "no se puede comprar" equivale a retirado
  if (ev.tipo === 'no_comprable' && ev.app_type === 'game') return true;
  return false;
}

/**
 * Topics.visible: silenciar algo tiene que quitarlo tambien de la lista.
 * @param {Set<string>} eventos interruptores de suceso activos
 * @param {Set<string>} contenidos interruptores de contenido activos
 */
export function visible(ev, eventos, contenidos) {
  switch (ev.tipo) {
    // "ha vuelto a Steam" se retiro del sistema; quedan los del archivo antiguo
    case 'revivido': return false;
    case 'retirado':
    case 'no_comprable':
    case 'bloqueo_regional':
      return contenidos.has(ev.app_type);
    // un tipo que no conozcamos se muestra: mejor de mas que perderse algo nuevo
    default:
      return !TIPOS_EVENTO.has(ev.tipo) || eventos.has(ev.tipo);
  }
}

/**
 * Topics.debeNotificar. Los preavisos son TRANSVERSALES: no se silencian por ser de
 * una categoria poco interesante, porque son la unica oportunidad de comprar algo.
 */
export function debeNotificar(tipo, contenido, eventos, contenidos) {
  switch (tipo) {
    // el volumen alto: se corta por tipo de contenido
    case 'retirado':
    case 'no_comprable':
    case 'resumen':
      return contenido == null || contenidos.has(contenido);
    // preavisos y juegos gratis: mandan siempre, sea del contenido que sea
    default:
      return !TIPOS_EVENTO.has(tipo) || eventos.has(tipo);
  }
}

/** Tipos cuyo `vence` es un plazo: pasado el plazo, lo que anunciaban ya ocurrio. */
export const TIPOS_CON_PLAZO = new Set(['gratis_activo', 'gratis_proximo', 'finde_gratis', 'retirada_anunciada']);

const PROMOCIONES = new Set(['gratis_activo', 'gratis_proximo', 'finde_gratis']);

/** Una promocion sin fecha de fin se da por terminada pasado este tiempo. */
export const VIDA_PROMO_SIN_FECHA = 14 * 86_400_000;

/**
 * ¿Ya paso lo que anunciaba el evento?
 *
 * Con `vence`, cuando vence. Sin `vence`, solo las promociones caducan por edad: Deponia
 * y Dokimon Quest, de agosto y sin fecha, seguian arriba del todo como "Gratis ahora"
 * en diciembre. Un preaviso sin fecha NO caduca: el juego sigue comprable hasta que
 * el backend detecta la retirada, y eso llega como otro evento.
 */
export function caducado(ev, ahora) {
  if (!TIPOS_CON_PLAZO.has(ev.tipo)) return false;
  if (ev.vence) {
    const t = Date.parse(ev.vence);
    return Number.isFinite(t) && t < ahora;
  }
  if (!PROMOCIONES.has(ev.tipo)) return false;
  const d = Date.parse(ev.detectado);
  return Number.isFinite(d) && ahora - d > VIDA_PROMO_SIN_FECHA;
}

/**
 * Estado en el que se pinta un evento. Un "gratis ahora" cuyo plazo vencio ayer no es
 * gratis ahora: el feed lo sigue trayendo con su tipo original, asi que se deriva aqui.
 */
export const estadoDe = (ev, ahora) => (caducado(ev, ahora) ? YA_PASO : ev.tipo);

/** Etiqueta de la pastilla, que en lo que ya paso distingue promocion de preaviso. */
export function etiquetaEstado(ev, ahora) {
  if (caducado(ev, ahora)) return ev.tipo === 'retirada_anunciada' ? 'Plazo cumplido' : 'Promoción terminada';
  return infoEstado(ev.tipo).etiqueta;
}

export const colorEstado = (ev, ahora) => infoEstado(estadoDe(ev, ahora)).color;
