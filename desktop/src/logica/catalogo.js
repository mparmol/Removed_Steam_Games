// Catalogo de estados, contenidos e interruptores. Sin Electron ni DOM: lo usan el
// proceso principal, la ventana y los tests.
//
// Los interruptores y sus valores por defecto son los de Topics.kt. Si cambian alli,
// tienen que cambiar aqui: lo que suena en el movil y en el PC no debe contradecirse.

/** Secciones de la lista, en el orden en que se pintan. */
export const ESTADOS = [
  { id: 'gratis_activo', etiqueta: 'Gratis ahora', color: '#4CC764', plegada: false },
  { id: 'retirada_anunciada', etiqueta: 'Lo van a retirar', color: '#F5A623', plegada: false },
  { id: 'gratis_proximo', etiqueta: 'Pronto gratis', color: '#2EC4B6', plegada: false },
  { id: 'finde_gratis', etiqueta: 'Finde gratis', color: '#5B9BFF', plegada: false },
  // el grueso del volumen y no hay nada que hacer con ellos: empiezan plegados
  { id: 'no_comprable', etiqueta: 'Ya no se vende', color: '#E5484D', plegada: true },
  { id: 'retirado', etiqueta: 'Retirado', color: '#8B95A1', plegada: true },
  { id: 'bloqueo_regional', etiqueta: 'Bloqueado en España', color: '#A78BFA', plegada: true },
  // estado derivado (no viene en el feed): promociones y preavisos que ya pasaron.
  // El id es el mismo que en Android para que los dos clientes hablen de lo mismo.
  { id: 'ya_paso', etiqueta: 'Ya pasó', color: '#6B7684', plegada: true },
];

export const YA_PASO = 'ya_paso';

const POR_ID = new Map(ESTADOS.map((e) => [e.id, e]));

/** Un tipo que no conozcamos se pinta igual: mejor de mas que perderse algo nuevo. */
export function infoEstado(id) {
  return POR_ID.get(id) ?? { id, etiqueta: id, color: '#8B95A1', plegada: false, desconocido: true };
}

/** Interruptores por tipo de suceso (Topics.EVENTOS sin el de mensajes de la app). */
export const EVENTOS = [
  { id: 'retirada_anunciada', etiqueta: 'Van a retirarlo', descripcion: 'Aviso previo: última oportunidad de comprarlo', pordefecto: true },
  { id: 'gratis_activo', etiqueta: 'Gratis ahora', descripcion: 'Un juego se puede reclamar gratis para siempre', pordefecto: true },
  { id: 'gratis_proximo', etiqueta: 'Pronto gratis', descripcion: 'Promoción gratuita ya programada', pordefecto: true },
  { id: 'finde_gratis', etiqueta: 'Fines de semana gratis', descripcion: 'Jugable gratis durante unos días', pordefecto: false },
];

/** Interruptores por tipo de contenido (Topics.CONTENIDOS). */
export const CONTENIDOS = [
  { id: 'game', etiqueta: 'Juegos', descripcion: 'Juegos completos', pordefecto: true },
  { id: 'dlc', etiqueta: 'DLC', descripcion: 'Contenido descargable', pordefecto: false },
  { id: 'music', etiqueta: 'Bandas sonoras', descripcion: 'Soundtracks', pordefecto: false },
  { id: 'demo', etiqueta: 'Demos', descripcion: 'Demos y versiones de prueba', pordefecto: false },
  { id: 'playtest', etiqueta: 'Playtests', descripcion: 'Pruebas cerradas, se abren y cierran a diario', pordefecto: false },
  { id: 'application', etiqueta: 'Software', descripcion: 'Aplicaciones y herramientas', pordefecto: false },
  { id: 'video', etiqueta: 'Vídeos', descripcion: 'Películas y series', pordefecto: false },
  { id: 'otro', etiqueta: 'Otros', descripcion: 'Todo lo que Steam no clasifica', pordefecto: false },
];

/** Etiqueta en singular para la tarjeta (Tipos.etiquetaContenido de Android). */
export function etiquetaContenido(t) {
  switch (t) {
    case 'game': return 'Juego';
    case 'dlc': return 'DLC';
    case 'music': return 'Banda sonora';
    case 'demo': return 'Demo';
    case 'playtest': return 'Playtest';
    case 'hardware': return 'Hardware';
    case 'video': return 'Vídeo';
    case 'application': return 'Software';
    default: return 'Otro';
  }
}

export function ajustesPorDefecto() {
  return {
    eventos: Object.fromEntries(EVENTOS.map((e) => [e.id, e.pordefecto])),
    contenidos: Object.fromEntries(CONTENIDOS.map((c) => [c.id, c.pordefecto])),
    // lo que ya tienes deja de ser urgente: por defecto no interrumpe
    avisarPoseidos: false,
    filtro: normalizarFiltro(null),
  };
}

/**
 * La parte del filtro de la lista que se guarda entre sesiones. La busqueda no: es de
 * un momento. Lo que no tenga la forma esperada vuelve a su valor por defecto.
 */
export function normalizarFiltro(guardado) {
  const f = guardado ?? {};
  return {
    estado: typeof f.estado === 'string' && f.estado ? f.estado : null,
    contenido: typeof f.contenido === 'string' && f.contenido ? f.contenido : null,
    ocultarPoseidos: f.ocultarPoseidos === true,
    soloHoy: f.soloHoy === true,
    // juegos con "Profile Features Limited": sus logros no cuentan para el perfil
    ocultarLimitados: f.ocultarLimitados === true,
  };
}

/**
 * Mezcla lo guardado con los valores por defecto. Un interruptor que no estuviera
 * guardado (porque se anadio despues) toma su valor por defecto en vez de `undefined`,
 * que se leeria como apagado.
 */
export function normalizarAjustes(guardados) {
  const base = ajustesPorDefecto();
  const g = guardados ?? {};
  for (const e of EVENTOS) if (typeof g.eventos?.[e.id] === 'boolean') base.eventos[e.id] = g.eventos[e.id];
  for (const c of CONTENIDOS) if (typeof g.contenidos?.[c.id] === 'boolean') base.contenidos[c.id] = g.contenidos[c.id];
  if (typeof g.avisarPoseidos === 'boolean') base.avisarPoseidos = g.avisarPoseidos;
  base.filtro = normalizarFiltro(g.filtro);
  return base;
}

export const eventosActivos = (ajustes) =>
  new Set(EVENTOS.filter((e) => ajustes.eventos[e.id]).map((e) => e.id));

export const contenidosActivos = (ajustes) =>
  new Set(CONTENIDOS.filter((c) => ajustes.contenidos[c.id]).map((c) => c.id));

/**
 * Imagen de cabecera. Campo AUSENTE = el backend aun no lo ha mirado, y la ruta de
 * siempre vale para las fichas anteriores a finales de 2024. `null` = se miro y no hay
 * imagen: no se intenta ninguna URL.
 */
export function imagenDe(ev) {
  if (ev.imagen === null) return null;
  if (typeof ev.imagen === 'string' && ev.imagen) return ev.imagen;
  return `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${ev.appid}/header.jpg`;
}

export const nombreDe = (ev) => (ev.nombre && ev.nombre.trim()) || `appid ${ev.appid}`;

/** De donde salio el aviso, en palabras. Los mismos textos que en Android. */
const FUENTES = {
  remgc: 'Hilo de RemGC',
  curador: 'Curador «Games at risk of removal»',
  delistedgames: 'delistedgames.com',
  desarrollador: 'Anuncio del desarrollador',
  steam_editor: 'El editor, en Steam',
  pics: 'Cambios de Steam (PICS)',
  sweep: 'Barrido del catálogo',
  tienda: 'Tienda de Steam',
  seguimiento: 'Seguimiento de un preaviso',
  ultima_llamada: 'Última llamada (menos de 72 h)',
};
export const nombreFuente = (fuente) => FUENTES[fuente] ?? fuente;

/** Hosts de los que se aceptan imagenes. El feed es publico: no se piden URLs arbitrarias. */
export function esImagenPermitida(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (/(^|\.)steamstatic\.com$/.test(u.hostname) || /(^|\.)akamaihd\.net$/.test(u.hostname));
  } catch {
    return false;
  }
}
