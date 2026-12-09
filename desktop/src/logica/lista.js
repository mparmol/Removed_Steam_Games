// De la lista cruda del feed a las secciones que se pintan.

import { ESTADOS, CONTENIDOS, infoEstado, nombreDe } from './catalogo.js';
import { visible, estadoDe } from './reglas.js';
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

export const filtroVacio = () => ({ estado: null, contenido: null, ocultarPoseidos: false, soloHoy: false, busqueda: '' });

export const hayFiltro = (f) => Boolean(f.estado || f.contenido || f.ocultarPoseidos || f.soloHoy);

/**
 * Orden dentro de una seccion: deseados; luego los que tienen plazo, del mas cercano
 * al mas lejano; luego el resto, del mas reciente al mas antiguo.
 *
 * "Cercano" es distancia a ahora, no fecha ascendente: en "Ya pasó" todos los plazos
 * estan en el pasado y lo util arriba es lo que acaba de terminar, no lo de octubre.
 */
export function ordenar(eventos, deseados, ahora) {
  const clave = (ev) => {
    const t = ev.vence ? Date.parse(ev.vence) : NaN;
    return {
      deseado: deseados.has(ev.appid) ? 0 : 1,
      plazo: Number.isFinite(t) ? 0 : 1,
      distancia: Number.isFinite(t) ? Math.abs(t - ahora) : 0,
      detectado: Date.parse(ev.detectado) || 0,
    };
  };
  const claves = new Map(eventos.map((ev) => [ev, clave(ev)]));
  return [...eventos].sort((a, b) => {
    const ka = claves.get(a);
    const kb = claves.get(b);
    return ka.deseado - kb.deseado
      || ka.plazo - kb.plazo
      || ka.distancia - kb.distancia
      || kb.detectado - ka.detectado;
  });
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
  const base = eventos.filter((ev) => visible(ev, evActivos, contenidos));

  const pasa = (ev, { sinEstado = false, sinContenido = false } = {}) =>
    (sinEstado || !filtro.estado || estadoDe(ev, ahora) === filtro.estado)
    && (sinContenido || !filtro.contenido || ev.app_type === filtro.contenido)
    && (!filtro.ocultarPoseidos || !poseidos.has(ev.appid))
    && (!filtro.soloHoy || esDeHoy(ev.detectado, ahora))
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
    .map((id) => ({ ...infoEstado(id), eventos: ordenar(grupos.get(id), deseados, ahora) }));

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
