// Persistencia en JSON dentro de userData, y un registro de texto para diagnosticar.

import { readFile, writeFile, rename } from 'node:fs/promises';
import { appendFileSync, statSync, renameSync } from 'node:fs';

export async function leerJson(ruta, porDefecto) {
  try {
    return JSON.parse(await readFile(ruta, 'utf8'));
  } catch {
    return porDefecto;
  }
}

export async function leerTexto(ruta) {
  try {
    return await readFile(ruta, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Escribe en un temporal y lo renombra: si el PC se apaga a mitad, queda el fichero
 * anterior entero en vez de uno cortado que al arrancar se leeria como vacio (y con
 * el, la lista de vistos, lo que dispararia avisos de todo el historico).
 */
async function escribirAtomico(ruta, contenido) {
  const tmp = `${ruta}.tmp`;
  await writeFile(tmp, contenido);
  await rename(tmp, ruta);
}

/** Serializa las escrituras de un mismo fichero para que dos renames no se crucen. */
export function crearEscritor(ruta) {
  let cola = Promise.resolve();
  return (contenido) => {
    const texto = typeof contenido === 'string' ? contenido : JSON.stringify(contenido);
    cola = cola.then(() => escribirAtomico(ruta, texto)).catch((e) => console.error('no se pudo guardar', ruta, e.message));
    return cola;
  };
}

const MAX_REGISTRO = 512 * 1024;

/** Registro con una sola rotacion: lo justo para reconstruir que paso ayer. */
export function crearRegistro(ruta) {
  return (...partes) => {
    const linea = `${new Date().toISOString()} ${partes.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}`;
    console.log(linea);
    try {
      if (statSync(ruta, { throwIfNoEntry: false })?.size > MAX_REGISTRO) renameSync(ruta, `${ruta}.1`);
      appendFileSync(ruta, `${linea}\n`);
    } catch {
      // sin registro se sigue funcionando; no merece la pena tumbar nada por esto
    }
  };
}
