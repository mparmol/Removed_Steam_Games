// Genera recursos/icono.png y recursos/icono.ico sin dependencias.
//
// Reproduce el icono de Android (ic_launcher_foreground.xml): un rectangulo azul
// tachado en rojo. Se dibuja aqui en vez de convertir un SVG porque asi no hace falta
// ninguna herramienta externa ni en local ni en el runner.
//
// Uso: node scripts/generar-icono.js

import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const SALIDA = join(RAIZ, 'recursos');

const AZUL = [0x4f, 0xa3, 0xd9];
const ROJO = [0xe8, 0x45, 0x2c];
const FONDO = [0x16, 0x20, 0x2d];

// --- geometria, en la rejilla de 108 del vector de Android ---------------------------

function distanciaRectRedondeado(x, y, x0, y0, x1, y1, r) {
  const cx = Math.max(x0 + r, Math.min(x, x1 - r));
  const cy = Math.max(y0 + r, Math.min(y, y1 - r));
  return Math.hypot(x - cx, y - cy) - r;
}

function distanciaSegmento(x, y, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

/**
 * En tamanos de bandeja el fondo oscuro se come el dibujo, asi que por debajo de 48 px
 * se recorta mas cerca y sin fondo: lo que importa ahi es que se lea el tachado.
 */
function pintar(tam) {
  const pequeno = tam < 48;
  const [v0, v1] = pequeno ? [27, 81] : [16, 92];
  const escala = (v1 - v0) / tam;
  const radioFondo = (v1 - v0) * 0.22;
  const MUESTRAS = 5;

  const px = Buffer.alloc(tam * tam * 4);
  for (let j = 0; j < tam; j++) {
    for (let i = 0; i < tam; i++) {
      let fondo = 0;
      let rect = 0;
      let halo = 0;
      let raya = 0;
      for (let sj = 0; sj < MUESTRAS; sj++) {
        for (let si = 0; si < MUESTRAS; si++) {
          const x = v0 + (i + (si + 0.5) / MUESTRAS) * escala;
          const y = v0 + (j + (sj + 0.5) / MUESTRAS) * escala;
          if (!pequeno && distanciaRectRedondeado(x, y, v0, v0, v1, v1, radioFondo) <= 0) fondo++;
          if (distanciaRectRedondeado(x, y, 30, 36, 78, 72, 4) <= 0) rect++;
          const d = distanciaSegmento(x, y, 32, 74, 76, 30);
          if (d <= 6.2) halo++;
          if (d <= 3.5) raya++;
        }
      }
      const n = MUESTRAS * MUESTRAS;
      fondo /= n; rect /= n; halo /= n; raya /= n;

      // el halo separa la raya del rectangulo, como un tachado hecho a rotulador
      const cubre = rect * (1 - halo);
      let r = FONDO[0] * fondo, g = FONDO[1] * fondo, b = FONDO[2] * fondo, a = fondo;
      [r, g, b, a] = sobre([r, g, b, a], AZUL, cubre);
      [r, g, b, a] = sobre([r, g, b, a], ROJO, raya);

      const o = (j * tam + i) * 4;
      // los canales van premultiplicados durante la mezcla; PNG los quiere directos
      px[o] = a > 0 ? Math.round(r / a) : 0;
      px[o + 1] = a > 0 ? Math.round(g / a) : 0;
      px[o + 2] = a > 0 ? Math.round(b / a) : 0;
      px[o + 3] = Math.round(a * 255);
    }
  }
  return px;
}

function sobre([r, g, b, a], color, cobertura) {
  return [
    color[0] * cobertura + r * (1 - cobertura),
    color[1] * cobertura + g * (1 - cobertura),
    color[2] * cobertura + b * (1 - cobertura),
    cobertura + a * (1 - cobertura),
  ];
}

// --- PNG e ICO -----------------------------------------------------------------------

const TABLA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = TABLA_CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function trozo(tipo, datos) {
  const longitud = Buffer.alloc(4);
  longitud.writeUInt32BE(datos.length);
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'ascii'), datos]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(cuerpo));
  return Buffer.concat([longitud, cuerpo, crc]);
}

function png(tam, px) {
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(tam, 0);
  cabecera.writeUInt32BE(tam, 4);
  cabecera[8] = 8; // bits por canal
  cabecera[9] = 6; // RGBA
  const filas = Buffer.alloc(tam * (tam * 4 + 1));
  for (let j = 0; j < tam; j++) px.copy(filas, j * (tam * 4 + 1) + 1, j * tam * 4, (j + 1) * tam * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    trozo('IHDR', cabecera),
    trozo('IDAT', deflateSync(filas, { level: 9 })),
    trozo('IEND', Buffer.alloc(0)),
  ]);
}

/** ICO con las imagenes en PNG dentro: Windows lo admite desde Vista. */
function ico(imagenes) {
  const cabecera = Buffer.alloc(6);
  cabecera.writeUInt16LE(0, 0);
  cabecera.writeUInt16LE(1, 2);
  cabecera.writeUInt16LE(imagenes.length, 4);
  const entradas = [];
  let desplazamiento = 6 + 16 * imagenes.length;
  for (const { tam, datos } of imagenes) {
    const e = Buffer.alloc(16);
    e[0] = tam >= 256 ? 0 : tam;
    e[1] = tam >= 256 ? 0 : tam;
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(datos.length, 8);
    e.writeUInt32LE(desplazamiento, 12);
    desplazamiento += datos.length;
    entradas.push(e);
  }
  return Buffer.concat([cabecera, ...entradas, ...imagenes.map((i) => i.datos)]);
}

mkdirSync(SALIDA, { recursive: true });
const TAMANOS = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const imagenes = TAMANOS.map((tam) => ({ tam, datos: png(tam, pintar(tam)) }));
writeFileSync(join(SALIDA, 'icono.ico'), ico(imagenes));
// el PNG grande es el de los toasts y la cabecera de la ventana; la bandeja usa el ICO,
// que ya lleva los tamanos pequenos sin fondo
writeFileSync(join(SALIDA, 'icono.png'), imagenes.at(-1).datos);
console.log(`iconos en ${SALIDA}: ${TAMANOS.join(', ')} px`);
