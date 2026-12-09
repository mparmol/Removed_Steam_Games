// Descarga del feed con ETag. GitHub Pages contesta 304 a If-None-Match, asi que la
// consulta cada 5 minutos cuesta unos cientos de bytes cuando no hay nada nuevo.

import { net } from 'electron';
import { readFile, stat } from 'node:fs/promises';

/**
 * @param {{tipo:'url'|'fichero', valor:string}} origen
 * @param {string|null} etag el de la copia que hay en memoria; null para forzar descarga
 * @returns {Promise<{cambiado:false} | {cambiado:true, texto:string, etag:string|null}>}
 */
export async function descargarFeed(origen, etag) {
  if (origen.tipo === 'fichero') {
    // un fichero local no tiene ETag: tamano y fecha hacen el mismo papel
    const s = await stat(origen.valor);
    const huella = `fichero:${s.size}:${s.mtimeMs}`;
    if (huella === etag) return { cambiado: false };
    return { cambiado: true, texto: await readFile(origen.valor, 'utf8'), etag: huella };
  }

  const cabeceras = { Accept: 'application/json' };
  if (etag) cabeceras['If-None-Match'] = etag;
  // no-store: la cache HTTP de Chromium convertiria el 304 en un 200 servido de disco,
  // y no habria forma de saber si el feed ha cambiado sin volver a analizar 900 KB
  const r = await net.fetch(origen.valor, { headers: cabeceras, cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  if (r.status === 304) return { cambiado: false };
  if (!r.ok) throw new Error(`el feed respondió HTTP ${r.status}`);
  return { cambiado: true, texto: await r.text(), etag: r.headers.get('etag') };
}
