// Datos que pinta la app pero que el ciclo no necesita para detectar nada: la imagen
// de cabecera y la marca "Profile Features Limited".
//
// Se rellenan sobre la ventana del feed y no al crear el evento porque asi tambien
// alcanzan a lo que publico el barrido y a todo lo que ya estaba en el feed antes de
// existir esto. Un campo AUSENTE significa "aun no se ha mirado"; `null` significa
// "se miro y no hay dato", y no se vuelve a intentar.

import { pedir } from '../lib/http.js';
import { LOTE_MAX } from '../steam/store.js';

const GETITEMS = 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/';
const CDN = 'https://shared.akamai.steamstatic.com/store_item_assets/';

/**
 * Tipos en los que la marca importa: los que todavia se pueden comprar. De un juego
 * retirado ya no hay pagina que mirar, y de nada sirve saberlo si no se puede comprar.
 */
const COMPRABLES = new Set(['retirada_anunciada', 'gratis_activo', 'gratis_proximo', 'finde_gratis']);

/**
 * URL de la cabecera segun la tienda.
 *
 * Desde finales de 2024 las fichas nuevas guardan las imagenes bajo un hash
 * (steam/apps/5120940/6a51d4.../header.jpg) y la ruta de siempre da 404. Solo la
 * tienda sabe el hash, y solo mientras el juego esta visible: de uno retirado
 * GetItems ya no devuelve `assets`.
 */
export function urlCabecera(item) {
  const a = item?.assets;
  if (!a?.header || !a.asset_url_format) return null;
  return CDN + a.asset_url_format.replace('${FILENAME}', a.header);
}

/**
 * "Profile Features Limited": Steam aun esta "aprendiendo" sobre el juego y no
 * cuenta sus logros para el perfil. No viene en GetItems ni en appdetails; solo en la
 * pagina, como un bloque `learning_about` dentro de la lista de caracteristicas.
 * Sin esa lista (ficha retirada, redirige a la portada) no se puede saber: null.
 */
export function leerLimitado(html) {
  if (!html.includes('game_area_features_list_ctn')) return null;
  return html.includes('learning_about');
}

async function imagenesDe(appids, limitador) {
  const salida = new Map();
  for (let i = 0; i < appids.length; i += LOTE_MAX) {
    const lote = appids.slice(i, i + LOTE_MAX);
    const entrada = {
      ids: lote.map((appid) => ({ appid })),
      context: { language: 'english', country_code: 'ES', steam_realm: 1 },
      data_request: { include_assets: true },
    };
    const res = await pedir(`${GETITEMS}?input_json=${encodeURIComponent(JSON.stringify(entrada))}`, { limitador });
    for (const item of res?.response?.store_items ?? []) salida.set(Number(item.appid ?? item.id), urlCabecera(item));
  }

  // De lo que ya no esta visible queda la ruta antigua, sin hash: vale para las fichas
  // anteriores al cambio. Es el CDN, no la tienda, asi que no gasta cupo de Steam.
  await Promise.all(appids.filter((a) => !salida.get(a)).map(async (appid) => {
    const url = `${CDN}steam/apps/${appid}/header.jpg`;
    const ok = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10000) }).then((r) => r.ok, () => false);
    salida.set(appid, ok ? url : null);
  }));
  return salida;
}

/**
 * Rellena `imagen` y `limitado` en los eventos que aun no los tienen, con tope por
 * pasada para no alargar la vigilancia: el atraso se va poniendo al dia solo.
 * @returns {Promise<number>} cuantos eventos han cambiado
 */
export async function enriquecer(eventos, limitador, { maxLotes = 3, maxPaginas = 6, registrar = console.log } = {}) {
  let cambiados = 0;

  const sinImagen = [...new Set(eventos.filter((e) => !('imagen' in e)).map((e) => e.appid))].slice(0, maxLotes * LOTE_MAX);
  if (sinImagen.length > 0) {
    const imagenes = await imagenesDe(sinImagen, limitador);
    for (const ev of eventos) {
      if ('imagen' in ev || !imagenes.has(ev.appid)) continue;
      ev.imagen = imagenes.get(ev.appid);
      cambiados++;
    }
  }

  // los mas recientes primero: son los que se estan mirando ahora
  const sinMarca = [...new Set(eventos
    .filter((e) => COMPRABLES.has(e.tipo) && !('limitado' in e))
    .sort((a, b) => b.detectado.localeCompare(a.detectado))
    .map((e) => e.appid))].slice(0, maxPaginas);
  const marcas = new Map();
  for (const appid of sinMarca) {
    try {
      const html = await pedir(`https://store.steampowered.com/app/${appid}/?l=english&cc=es`, {
        limitador,
        comoTexto: true,
        // sin estas cookies los juegos con contenido adulto devuelven el muro de edad
        headers: { Cookie: 'birthtime=0; lastagecheckage=1-0-1990; wants_mature_content=1' },
      });
      marcas.set(appid, leerLimitado(html));
    } catch {
      // se reintenta en la siguiente pasada: el campo sigue ausente
    }
  }
  for (const ev of eventos) {
    if (!COMPRABLES.has(ev.tipo) || 'limitado' in ev || !marcas.has(ev.appid)) continue;
    ev.limitado = marcas.get(ev.appid);
    cambiados++;
  }

  const pendientesImagen = eventos.filter((e) => !('imagen' in e)).length;
  const pendientesMarca = eventos.filter((e) => COMPRABLES.has(e.tipo) && !('limitado' in e)).length;
  registrar(`  enriquecido: ${cambiados} eventos (faltan ${pendientesImagen} imagenes y ${pendientesMarca} marcas)`);
  return cambiados;
}
