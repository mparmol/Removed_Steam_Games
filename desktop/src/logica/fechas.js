// Fechas en hora local. Todo recibe `ahora` (ms) para poder probarse sin reloj.
//
// El feed fecha en UTC y la comparacion de "hoy" se hace en hora local: en el movil
// se comparaba el prefijo ISO, y un evento de las 00:30 en Espana caia en "ayer".

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

const MIN = 60_000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;

const mismoDia = (a, b) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export function esDeHoy(iso, ahora) {
  const t = Date.parse(iso);
  return Number.isFinite(t) && mismoDia(new Date(t), new Date(ahora));
}

const dosCifras = (n) => String(n).padStart(2, '0');

/** "3 dic", o "3 dic 2025" si no es de este ano. */
export function fechaCorta(iso, ahora) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const base = `${d.getDate()} ${MESES[d.getMonth()]}`;
  return d.getFullYear() === new Date(ahora).getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

export function hora(iso) {
  const d = new Date(Date.parse(iso));
  return `${dosCifras(d.getHours())}:${dosCifras(d.getMinutes())}`;
}

/** "3 dic 2026, 19:05": para el detalle, donde cabe la fecha completa. */
export function fechaHora(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  return `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}, ${hora(iso)}`;
}

/**
 * "hace 3 h", "ayer", "3 dic". Por debajo de una hora se dan minutos aunque haya
 * cambiado el dia: algo de las 23:50 visto a las 00:10 no es "de ayer" para nadie.
 */
export function fechaRelativa(iso, ahora) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const dif = ahora - t;
  if (dif < MIN) return 'ahora mismo';
  if (dif < HORA) return `hace ${Math.floor(dif / MIN)} min`;
  const d = new Date(t);
  const hoy = new Date(ahora);
  if (mismoDia(d, hoy) || dif < 6 * HORA) return `hace ${Math.floor(dif / HORA)} h`;
  const ayer = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1);
  if (mismoDia(d, ayer)) return 'ayer';
  return fechaCorta(iso, ahora);
}

/** "12 d", "2 d 5 h", "5 h", "40 min". Cerca del plazo se afina: ahi es donde importa. */
export function duracion(ms) {
  const m = Math.max(0, ms);
  if (m >= 3 * DIA) return `${Math.floor(m / DIA)} d`;
  if (m >= DIA) {
    const h = Math.floor((m % DIA) / HORA);
    return h > 0 ? `${Math.floor(m / DIA)} d ${h} h` : `${Math.floor(m / DIA)} d`;
  }
  if (m >= HORA) return `${Math.floor(m / HORA)} h`;
  return `${Math.max(1, Math.floor(m / MIN))} min`;
}

export const UMBRAL_URGENTE = 72 * HORA;

const GRATIS = new Set(['gratis_activo', 'gratis_proximo', 'finde_gratis']);

/**
 * Texto del plazo de un evento, o null si no tiene `vence`.
 * @returns {{texto:string, urgente:boolean, pasado:boolean} | null}
 */
export function cuentaAtras(ev, ahora) {
  if (!ev.vence) return null;
  const t = Date.parse(ev.vence);
  if (!Number.isFinite(t)) return null;
  const dif = t - ahora;
  const dia = fechaCorta(ev.vence, ahora);

  if (dif <= 0) {
    if (ev.tipo === 'retirada_anunciada') return { texto: `Plazo cumplido el ${dia}`, urgente: false, pasado: true };
    if (GRATIS.has(ev.tipo)) return { texto: `Terminó el ${dia}`, urgente: false, pasado: true };
    return { texto: `Venció el ${dia}`, urgente: false, pasado: true };
  }

  const urgente = dif < UMBRAL_URGENTE;
  if (ev.tipo === 'retirada_anunciada') return { texto: `Se retira en ${duracion(dif)}`, urgente, pasado: false };
  if (GRATIS.has(ev.tipo)) {
    return { texto: `Gratis hasta el ${dia}, ${hora(ev.vence)} (quedan ${duracion(dif)})`, urgente, pasado: false };
  }
  return { texto: `Hasta el ${dia}, ${hora(ev.vence)}`, urgente, pasado: false };
}

/** "4.659": Intl en espanol no agrupa los numeros de cuatro cifras. */
export function miles(n) {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** "82 %" y "1.234 reseñas", por separado para poder maquetarlos. Null si no hay nota. */
export function valoracion(ev) {
  if (ev.nota == null || !Number.isFinite(Number(ev.nota))) return null;
  const n = Number(ev.resenas) || 0;
  return {
    nota: `${Math.trunc(Number(ev.nota))} %`,
    resenas: n > 0 ? `${miles(n)} ${n === 1 ? 'reseña' : 'reseñas'}` : null,
    valor: Number(ev.nota),
  };
}

/** Lo que el feed fecha es cuando lo vimos, no cuando paso (Evento.antiguedad en Android). */
export function antiguedad(dias) {
  if (dias == null) return null;
  if (dias <= 2) return null;
  if (dias < 30) return `hace ${dias} días`;
  if (dias < 60) return 'hace un mes';
  return `hace ${Math.floor(dias / 30)} meses`;
}
