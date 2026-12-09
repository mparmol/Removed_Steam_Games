// Que avisar y con que texto. Es el equivalente local de src/notificar.js mas el
// filtro de MensajeriaService: en el escritorio no hay topics, asi que lo que en el
// movil corta Firebase en origen se corta aqui.

import { visible, debeNotificar, esUrgente, caducado, SOLO_FEED } from './reglas.js';

/** Para que el resumen diga "12 DLC" y no "12 dlc" (notificar.js). */
export const ETIQUETAS_CONTENIDO = {
  game: 'juegos', dlc: 'DLC', music: 'bandas sonoras', demo: 'demos',
  playtest: 'playtests', video: 'vídeos', application: 'programas', otro: 'otros',
};

export const TITULOS = {
  retirado: 'Retirado de Steam',
  retirada_anunciada: 'Van a retirarlo de Steam',
  gratis_activo: 'Gratis para siempre',
  gratis_proximo: 'Pronto gratis',
  finde_gratis: 'Fin de semana gratis',
  no_comprable: 'Ya no se puede comprar',
};

export const tituloDe = (ev) => TITULOS[ev.tipo] ?? ev.tipo;

export function cuerpoDe(ev) {
  const nombre = ev.nombre || `appid ${ev.appid}`;
  if (ev.tipo === 'gratis_activo') {
    return ev.vence
      ? `${nombre} — reclámalo antes del ${new Date(ev.vence).toLocaleString('es-ES')}`
      : `${nombre} — reclámalo ya`;
  }
  const precio = ev.precio ? ` (costaba ${ev.precio})` : '';
  if (ev.tipo === 'retirada_anunciada') return `${nombre}${precio} — última oportunidad para comprarlo`;
  if (ev.tipo === 'retirado') return `${nombre}${precio} — ya no se puede comprar`;
  return nombre;
}

/** Orden de los individuales (notificar.js): la ultima llamada antes que nada. */
export const prioridad = (e) =>
  (e.fuente === 'ultima_llamada' ? 0 : e.tipo === 'gratis_activo' ? 1 : e.vence ? 2 : 3);

export const MAX_INDIVIDUALES = 10;
export const MAX_RECORDADOS = 5000;

/** Desglose del resumen de un tipo de contenido, igual que en notificar.js. */
export function cuerpoResumen(appType, lote) {
  const avisos = lote.filter((e) => e.tipo === 'retirada_anunciada').length;
  return avisos > 0
    ? `${avisos} con retirada anunciada` + (lote.length > avisos ? `, ${lote.length - avisos} ya retirados` : '')
    : `${lote.length} ${ETIQUETAS_CONTENIDO[appType] ?? appType}`;
}

/**
 * Decide los avisos de una consulta.
 *
 * Diferencia deliberada con el movil: alli el backend elige los 10 individuales sin
 * saber a que esta suscrito cada telefono, y luego Firebase descarta. Aqui se filtra
 * ANTES de elegir, asi que los 10 huecos son para cosas que el usuario quiere ver, y
 * el "N avisos más" solo cuenta lo que luego encuentra en la lista.
 *
 * @param {object[]} eventos feed completo
 * @param {{vistos:Set<string>, arrancado:boolean, ajustes:{eventos:Set<string>,
 *          contenidos:Set<string>, avisarPoseidos:boolean}, poseidos:Set<number>,
 *          ahora:number, maxIndividuales?:number}} ctx
 * @returns {{avisos:object[], vistos:string[]}} vistos = lista nueva para guardar
 */
export function elegirAvisos(eventos, ctx) {
  const { vistos, arrancado, ajustes, poseidos, ahora, maxIndividuales = MAX_INDIVIDUALES } = ctx;
  const ids = eventos.map((e) => e.id);
  const recordar = (nuevos) => [...new Set([...nuevos, ...vistos])].slice(0, MAX_RECORDADOS);

  // La primera vez no se avisa del historico entero: se marca todo como visto y un
  // unico aviso confirma que la cadena feed -> PC -> notificacion funciona.
  if (!arrancado) {
    const n = eventos.filter((e) => visible(e, ajustes.eventos, ajustes.contenidos)).length;
    return {
      avisos: [{ clase: 'arranque', titulo: 'Vigilancia en marcha', cuerpo: `${n} avisos cargados. A partir de ahora solo lo nuevo.` }],
      vistos: recordar(ids),
    };
  }

  const nuevos = eventos.filter((e) => !vistos.has(e.id));
  const pendientes = nuevos.filter((e) =>
    // los bloqueos regionales se consultan en la app, no interrumpen nunca
    !SOLO_FEED.has(e.tipo)
    // lo que la lista no ensena tampoco suena: un aviso que lleva a una pantalla
    // vacia es peor que no avisar
    && visible(e, ajustes.eventos, ajustes.contenidos)
    && debeNotificar(e.tipo, e.app_type, ajustes.eventos, ajustes.contenidos)
    // un plazo que ya ha vencido no es noticia: no hay nada que hacer con el
    && !caducado(e, ahora)
    // lo que ya tienes deja de ser urgente
    && (ajustes.avisarPoseidos || !poseidos.has(e.appid)));

  const urgentesTodos = pendientes.filter(esUrgente).sort((a, b) => prioridad(a) - prioridad(b));
  const urgentes = urgentesTodos.slice(0, maxIndividuales);
  const resto = [...urgentesTodos.slice(maxIndividuales), ...pendientes.filter((e) => !esUrgente(e))];

  const avisos = urgentes.map((ev) => ({ clase: 'evento', evento: ev, titulo: tituloDe(ev), cuerpo: cuerpoDe(ev) }));

  // el resto va agrupado por tipo de contenido, como los topics resumen_<tipo>
  const porTipo = new Map();
  for (const ev of resto) {
    if (!porTipo.has(ev.app_type)) porTipo.set(ev.app_type, []);
    porTipo.get(ev.app_type).push(ev);
  }
  for (const [appType, lote] of porTipo) {
    if (!debeNotificar('resumen', appType, ajustes.eventos, ajustes.contenidos)) continue;
    avisos.push({
      clase: 'resumen',
      app_type: appType,
      titulo: `${lote.length} avisos más`,
      cuerpo: cuerpoResumen(appType, lote),
      ids: lote.map((e) => e.id),
    });
  }

  return { avisos, vistos: recordar(nuevos.map((e) => e.id)) };
}

const escaparXml = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/**
 * XML del toast de Windows. La imagen va como "hero" (la franja grande de arriba), que
 * es donde una cabecera de Steam de 460x215 encaja casi sin recorte.
 *
 * Los botones abren el navegador directamente (activacion por protocolo), sin pasar
 * por la app: igual que las acciones de la notificacion de Android.
 *
 * @param {{titulo:string, cuerpo:string, imagen?:string|null, logo?:string|null,
 *          lanzar?:string, acciones?:{texto:string, url:string}[]}} t
 */
export function toastXml({ titulo, cuerpo, imagen = null, logo = null, lanzar = '', acciones = [] }) {
  const partes = [];
  if (imagen) partes.push(`<image placement="hero" src="${escaparXml(imagen)}"/>`);
  if (logo) partes.push(`<image placement="appLogoOverride" src="${escaparXml(logo)}"/>`);
  partes.push(`<text>${escaparXml(titulo)}</text>`);
  partes.push(`<text>${escaparXml(cuerpo)}</text>`);
  const botones = acciones
    .filter((a) => /^https:\/\//.test(a.url))
    .slice(0, 5)
    .map((a) => `<action content="${escaparXml(a.texto)}" activationType="protocol" arguments="${escaparXml(a.url)}"/>`)
    .join('');
  return `<toast launch="${escaparXml(lanzar)}" activationType="foreground">`
    + `<visual><binding template="ToastGeneric">${partes.join('')}</binding></visual>`
    + (botones ? `<actions>${botones}</actions>` : '')
    + '</toast>';
}

/** Botones del toast de un evento: Steam y, en lo que ya no se vende, buscar clave. */
export function accionesDe(ev) {
  const a = [];
  if (ev.enlaces?.steam) a.push({ texto: 'Steam', url: ev.enlaces.steam });
  if (ev.enlaces?.allkeyshop) a.push({ texto: 'Buscar clave', url: ev.enlaces.allkeyshop });
  return a;
}
