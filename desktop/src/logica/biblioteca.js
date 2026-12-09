// Que juegos tiene el usuario. Logica pura: la peticion a Steam vive en main/steam.js.
//
// Mismo modelo que Biblioteca.kt: lo que dice Steam (`api`) mas las correcciones a
// mano (`marcados` y `desmarcados`), que ganan siempre a Steam.

export function bibliotecaVacia() {
  return {
    api: [],
    deseados: [],
    marcados: [],
    desmarcados: [],
    // ultima sincronizacion BUENA: es la fecha que se ensena cuando la sesion caduca
    sincronizado: null,
    intento: null,
    estado: 'sin_sesion',
    mensaje: null,
  };
}

export function normalizarBiblioteca(guardada) {
  const b = { ...bibliotecaVacia(), ...(guardada ?? {}) };
  for (const k of ['api', 'deseados', 'marcados', 'desmarcados']) {
    b[k] = Array.isArray(b[k]) ? b[k].map(Number).filter(Number.isFinite) : [];
  }
  return b;
}

/** Lo que Steam dice que tienes, mas tus correcciones. */
export function poseidos(b) {
  const menos = new Set(b.desmarcados);
  return new Set([...b.api, ...b.marcados].filter((a) => !menos.has(a)));
}

/** Corrige a mano si la tienes o no, ganando siempre a lo que diga Steam. */
export function marcar(b, appid, tengo) {
  const id = Number(appid);
  const mas = new Set(b.marcados);
  const menos = new Set(b.desmarcados);
  if (tengo) { mas.add(id); menos.delete(id); } else { menos.add(id); mas.delete(id); }
  return { ...b, marcados: [...mas], desmarcados: [...menos] };
}

/** Saca las listas de la respuesta de /dynamicstore/userdata/. */
export function interpretarUserdata(json) {
  const lista = (v) => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isFinite(n) && n > 0) : []);
  return { poseidos: lista(json?.rgOwnedApps), deseados: lista(json?.rgWishlist) };
}

/**
 * Aplica el resultado de una sincronizacion.
 *
 * Si Steam devuelve la biblioteca vacia, la sesion ha caducado: userdata contesta 200
 * con listas vacias en vez de un error. NO se vacia lo anterior; en el movil eso
 * dejaba todo como "no la tienes", y lo que se quiere es avisar de que esta congelado.
 *
 * Regla nueva respecto a Android: lo que llega como RECIEN poseido sale de
 * `desmarcados`. Sin esto, una desmarca antigua ocultaba para siempre un juego que el
 * usuario compro despues.
 */
export function aplicarSincronizacion(b, { poseidos: nuevos, deseados }, ahoraIso) {
  if (nuevos.length === 0) {
    return { ...b, intento: ahoraIso, estado: 'caducada', mensaje: 'Steam no devuelve ningún juego: la sesión ha caducado.' };
  }
  const antes = new Set(b.api);
  const recien = new Set(nuevos.filter((a) => !antes.has(a)));
  return {
    ...b,
    api: [...new Set(nuevos)],
    deseados: [...new Set(deseados)],
    desmarcados: b.desmarcados.filter((a) => !recien.has(a)),
    sincronizado: ahoraIso,
    intento: ahoraIso,
    estado: 'ok',
    mensaje: null,
  };
}

/** Sin cookie de sesion: si alguna vez sincronizo, la sesion ha caducado. */
export function sinSesion(b, ahoraIso) {
  return b.sincronizado
    ? { ...b, intento: ahoraIso, estado: 'caducada', mensaje: 'No hay sesión de Steam iniciada.' }
    : { ...b, intento: ahoraIso, estado: 'sin_sesion', mensaje: null };
}

/** Un fallo de red no dice nada de la sesion: se conserva el estado y se anota. */
export function conError(b, mensaje, ahoraIso) {
  return { ...b, intento: ahoraIso, estado: b.estado === 'caducada' ? 'caducada' : 'error', mensaje };
}

/**
 * Steam trata raro a los navegadores que no reconoce, y el agente de Electron lleva
 * "Electron/x" y el nombre de la app (sin espacios: "Juegosretirados/0.1.0"). Se deja
 * el de Chrome que va debajo.
 */
export function agenteLimpio(agente, nombreApp) {
  const propio = nombreApp.replace(/\s+/g, '').toLowerCase();
  return agente.split(' ').filter((t) => {
    const nombre = t.split('/')[0].toLowerCase();
    return nombre !== 'electron' && nombre !== propio;
  }).join(' ');
}
