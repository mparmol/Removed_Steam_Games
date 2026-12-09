// Escritura del feed que consume la app: JSON estatico servido por GitHub Pages.

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export const DIR_FEED = process.env.DIR_FEED ?? 'data/feed';
const MAX_LATEST = 1500;
/** Plazas reservadas a preavisos y juegos gratis, que no puede robar el ruido masivo. */
const CUOTA_AVISOS = 600;

const leerJson = async (ruta, pordefecto) => {
  try {
    return JSON.parse(await readFile(ruta, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return pordefecto;
    throw e;
  }
};

/**
 * Appids de los que YA se dio preaviso alguna vez, leyendo el archivo publicado.
 *
 * Sirve para sembrar `estado.avisados` sin perder la memoria acumulada: al cambiar la
 * marca de "comentario procesado" de RemGC, el hilo entero vuelve a parecer nuevo una
 * vez, y sin esto se repetirian de golpe cien avisos ya dados.
 */
export async function appidsYaAvisados(dir = DIR_FEED) {
  const vistos = new Map();
  let ficheros = [];
  try {
    ficheros = (await readdir(dir)).filter((f) => f.endsWith('.ndjson'));
  } catch { return vistos; }

  for (const f of ficheros) {
    const crudo = await readFile(join(dir, f), 'utf8');
    for (const linea of crudo.split('\n')) {
      if (!linea) continue;
      let ev;
      try { ev = JSON.parse(linea); } catch { continue; }
      if (ev.tipo !== 'retirada_anunciada') continue;
      const previo = vistos.get(ev.appid);
      if (!previo || previo < ev.detectado) vistos.set(ev.appid, ev.detectado);
    }
  }
  return vistos;
}

/**
 * Anade eventos al feed: `latest.json` (ventana corta que lee la app), el archivo
 * mensual NDJSON y el manifiesto.
 *
 * `enriquecer`, si se pasa, rellena datos de presentacion sobre la ventana entera
 * antes de escribirla (ver core/enriquecer.js) y devuelve cuantos eventos cambio.
 */
export async function publicar(eventos, dir = DIR_FEED, { enriquecer = null } = {}) {
  await mkdir(dir, { recursive: true });

  const rutaLatest = join(dir, 'latest.json');
  const previos = await leerJson(rutaLatest, []);

  const conocidos = new Set(previos.map((e) => e.id));
  const nuevos = eventos.filter((e) => !conocidos.has(e.id));

  // La ventana se rehace SIEMPRE, aunque no haya nada nuevo. Un preaviso queda
  // obsoleto por un evento que pudo emitir otro proceso (el barrido nocturno), y
  // haciendolo solo cuando llegaban eventos, FOX XII seguia anunciandose a 0,99 €
  // veinte horas despues de que el propio barrido lo diera por no comprable.
  const todos = [...nuevos, ...previos].sort((a, b) => b.detectado.localeCompare(a.detectado));

  // Los avisos PREVIOS a la retirada son lo que da valor a la app, y el barrido
  // genera miles de eventos de arrastre que los expulsaban de la ventana: llego a
  // haber 469 no_comprable y un solo retirada_anunciada. Se les reserva cuota.
  const esAviso = (e) => e.tipo === 'retirada_anunciada' || e.tipo === 'gratis_activo' || e.tipo === 'gratis_proximo';

  // Un preaviso al que ya le ha llegado la hora sobra: mostrar "lo van a retirar,
  // 1,99 €" de algo que ya no se puede comprar es peor que no mostrar nada. Cuando
  // del mismo juego hay despues un `retirado` o un `no_comprable`, el aviso se cae.
  const cumplido = new Map();
  for (const e of todos) {
    if (e.tipo !== 'retirado' && e.tipo !== 'no_comprable') continue;
    const previo = cumplido.get(e.appid);
    if (!previo || previo < e.detectado) cumplido.set(e.appid, e.detectado);
  }
  const vigente = (e) => e.tipo !== 'retirada_anunciada' || !(cumplido.get(e.appid) > e.detectado);

  const avisos = todos.filter((e) => esAviso(e) && vigente(e)).slice(0, CUOTA_AVISOS);
  const resto = todos.filter((e) => !esAviso(e)).slice(0, MAX_LATEST - avisos.length);
  const latest = [...avisos, ...resto].sort((a, b) => b.detectado.localeCompare(a.detectado));

  // Un fallo aqui no puede tumbar la publicacion: es solo presentacion.
  let enriquecidos = 0;
  if (enriquecer) {
    try { enriquecidos = await enriquecer(latest); } catch (e) { console.log(`  enriquecer fallo: ${e.message}`); }
  }

  const cambia = enriquecidos > 0 || latest.length !== previos.length || latest.some((e, i) => e.id !== previos[i]?.id);
  if (cambia) await writeFile(rutaLatest, JSON.stringify(latest, null, 0));

  if (nuevos.length > 0) {
    // archivo mensual, agrupando por el mes del evento
    const porMes = new Map();
    for (const ev of nuevos) {
      const mes = ev.detectado.slice(0, 7);
      if (!porMes.has(mes)) porMes.set(mes, []);
      porMes.get(mes).push(ev);
    }
    for (const [mes, lote] of porMes) {
      const ruta = join(dir, `${mes}.ndjson`);
      const linea = lote.map((e) => JSON.stringify(e)).join('\n') + '\n';
      await writeFile(ruta, linea, { flag: 'a' });
    }
  }

  const manifiesto = {
    actualizado: new Date().toISOString(),
    eventos_totales: latest.length,
    nuevos_este_ciclo: nuevos.length,
  };
  await writeFile(join(dir, 'index.json'), JSON.stringify(manifiesto, null, 2));

  return { nuevos: nuevos.length, ignorados: eventos.length - nuevos.length };
}
