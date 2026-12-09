// De la lista cruda del feed a las secciones que se pintan.

import { ESTADOS, CONTENIDOS, YA_PASO, infoEstado, nombreDe, normalizarFiltro } from './catalogo.js';
import { visible, estadoDe, VIDA_PROMO_SIN_FECHA } from './reglas.js';
import { esDeHoy } from './fechas.js';

/** Minusculas y sin tildes: buscar "pokemon" tiene que encontrar "Pokémon". */
export function normalizar(texto) {
  return String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

export function coincide(ev, consulta) {
  const q = normalizar(consulta);
  if (!q) return true;
  if (/^\d+$/.test(q) && String(ev.appid).startsWith(q)) return true;
  return normalizar(nombreDe(ev)).includes(q);
}

export const filtroVacio = () => ({ ...normalizarFiltro(null), busqueda: '' });

export const hayFiltro = (f) => Boolean(f.estado || f.contenido || f.ocultarPoseidos || f.soloHoy || f.ocultarLimitados);

const cuando = (ev) => Date.parse(ev.detectado) || 0;

/**
 * Un juego, una tarjeta. El feed es un registro de avisos y un mismo juego puede tener
 * varios: RemGC y el curador anuncian la misma retirada con dias de diferencia (21
 * juegos el 9 de diciembre; Climbros, cuatro), o se anuncia y despues se retira de
 * verdad y salia a la vez en "Lo van a retirar" y en "Ya no se vende".
 *
 * Manda el aviso mas reciente, que es el estado actual. De los anteriores solo se
 * aprovecha lo que le falte y siga valiendo: un plazo del mismo tipo aun por llegar
 * y el enlace al anuncio. Mismo criterio que `unificar` en Android.
 */
export function unificar(eventos, ahora) {
  const grupos = new Map();
  for (const ev of eventos) {
    if (!grupos.has(ev.appid)) grupos.set(ev.appid, []);
    grupos.get(ev.appid).push(ev);
  }
  return [...grupos.values()].map((grupo) => {
    if (grupo.length === 1) return grupo[0];
    const recientes = [...grupo].sort((a, b) => cuando(b) - cuando(a));
    const ultimo = recientes[0];
    const plazo = ultimo.vence ?? grupo
      .filter((ev) => ev.tipo === ultimo.tipo && ev.vence && Date.parse(ev.vence) > ahora)
      .map((ev) => ev.vence)
      .sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
    const anuncio = ultimo.enlaces?.anuncio ?? recientes.find((ev) => ev.enlaces?.anuncio)?.enlaces.anuncio;
    return { ...ultimo, vence: plazo, enlaces: { ...ultimo.enlaces, ...(anuncio ? { anuncio } : {}) } };
  });
}

/**
 * Orden dentro de una seccion: del aviso mas reciente al mas antiguo, que es lo que se
 * espera al abrir la app tras una notificacion. Hubo un orden "deseados, luego plazo,
 * luego reciente" y dejaba arriba deseados de agosto; el deseo y el plazo ya se ven en
 * las insignias de cada tarjeta.
 *
 * En "Ya pasó" lo reciente es lo que acaba de terminar: el plazo, o para una promocion
 * sin fecha, cuando se dio por terminada.
 */
export function ordenar(eventos, estado) {
  const momento = (ev) => {
    if (estado !== YA_PASO) return cuando(ev);
    const vence = ev.vence ? Date.parse(ev.vence) : NaN;
    return Number.isFinite(vence) ? vence : cuando(ev) + VIDA_PROMO_SIN_FECHA;
  };
  return eventos
    .map((ev) => [momento(ev), ev])
    .sort((a, b) => b[0] - a[0])
    .map(([, ev]) => ev);
}

/**
 * Todo lo que necesita la pantalla en una pasada.
 *
 * Los recuentos del filtro son por faceta: los de Estado aplican todo MENOS el estado
 * elegido, y los de Contenido todo menos el contenido. Asi el numero junto a cada
 * opcion es lo que se veria al elegirla.
 *
 * @param {object[]} eventos feed crudo
 * @param {{eventos:Set<string>, contenidos:Set<string>, poseidos:Set<number>,
 *          deseados:Set<number>, filtro:object, ahora:number}} ctx
 */
export function vista(eventos, { eventos: evActivos, contenidos, poseidos, deseados, filtro, ahora }) {
  // unificar antes de `visible`: si el estado actual de un juego esta oculto, se oculta
  const base = unificar(eventos, ahora).filter((ev) => visible(ev, evActivos, contenidos));

  const pasa = (ev, { sinEstado = false, sinContenido = false } = {}) =>
    (sinEstado || !filtro.estado || estadoDe(ev, ahora) === filtro.estado)
    && (sinContenido || !filtro.contenido || ev.app_type === filtro.contenido)
    && (!filtro.ocultarPoseidos || !poseidos.has(ev.appid))
    && (!filtro.soloHoy || esDeHoy(ev.detectado, ahora))
    && (!filtro.ocultarLimitados || ev.limitado !== true)
    && coincide(ev, filtro.busqueda);

  const recuentoEstados = new Map();
  const recuentoContenidos = new Map();
  let totalEstados = 0;
  let totalContenidos = 0;
  const grupos = new Map();

  for (const ev of base) {
    const estado = estadoDe(ev, ahora);
    if (pasa(ev, { sinEstado: true })) {
      recuentoEstados.set(estado, (recuentoEstados.get(estado) ?? 0) + 1);
      totalEstados++;
    }
    if (pasa(ev, { sinContenido: true })) {
      recuentoContenidos.set(ev.app_type, (recuentoContenidos.get(ev.app_type) ?? 0) + 1);
      totalContenidos++;
    }
    if (pasa(ev)) {
      if (!grupos.has(estado)) grupos.set(estado, []);
      grupos.get(estado).push(ev);
    }
  }

  const conocidos = ESTADOS.map((e) => e.id);
  const desconocidos = [...grupos.keys()].filter((id) => !conocidos.includes(id)).sort();
  // lo desconocido va antes de "Ya pasó", que siempre cierra la lista
  const orden = [...conocidos.slice(0, -1), ...desconocidos, conocidos.at(-1)];

  const secciones = orden
    .filter((id) => grupos.has(id))
    .map((id) => ({ ...infoEstado(id), eventos: ordenar(grupos.get(id), id) }));

  const desconocidosEnRecuento = [...recuentoEstados.keys()].filter((id) => !conocidos.includes(id)).sort();
  const opcionesEstado = [...conocidos.slice(0, -1), ...desconocidosEnRecuento, conocidos.at(-1)]
    .map((id) => ({ id, etiqueta: infoEstado(id).etiqueta, color: infoEstado(id).color, n: recuentoEstados.get(id) ?? 0 }));

  const tiposContenido = [...CONTENIDOS.map((c) => c.id)];
  for (const t of recuentoContenidos.keys()) if (!tiposContenido.includes(t)) tiposContenido.push(t);
  const opcionesContenido = tiposContenido.map((id) => ({ id, n: recuentoContenidos.get(id) ?? 0 }));

  return {
    secciones,
    total: secciones.reduce((s, x) => s + x.eventos.length, 0),
    totalVisibles: base.length,
    opcionesEstado,
    opcionesContenido,
    totalEstados,
    totalContenidos,
  };
}
