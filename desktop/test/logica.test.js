// Tests de la logica pura del escritorio: node --test test/
//
// Las fechas relativas dependen de la zona horaria; se fija la de Espana para que el
// resultado no cambie segun la maquina donde se ejecute.
process.env.TZ = 'Europe/Madrid';

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  ajustesPorDefecto, normalizarAjustes, eventosActivos, contenidosActivos, imagenDe, esImagenPermitida, ESTADOS, normalizarFiltro,
} from '../src/logica/catalogo.js';
import { visible, debeNotificar, esUrgente, caducado, estadoDe, etiquetaEstado } from '../src/logica/reglas.js';
import { elegirAvisos, toastXml, cuerpoDe, MAX_INDIVIDUALES } from '../src/logica/avisos.js';
import { vista, ordenar, unificar, filtroVacio, hayFiltro, normalizar } from '../src/logica/lista.js';
import { fechaRelativa, cuentaAtras, esDeHoy, duracion, valoracion, miles } from '../src/logica/fechas.js';
import {
  bibliotecaVacia, poseidos, marcar, aplicarSincronizacion, interpretarUserdata, sinSesion, conError, agenteLimpio,
} from '../src/logica/biblioteca.js';
import { analizarFeed, origenFeed, FEED_POR_DEFECTO, motivoLegible } from '../src/logica/feed.js';

const AHORA = Date.parse('2026-12-09T10:00:00Z'); // 11:00 en Madrid
const H = 3_600_000;
const D = 24 * H;

let secuencia = 0;
function ev(datos) {
  secuencia++;
  return {
    id: datos.id ?? `ev${secuencia}`,
    tipo: 'retirada_anunciada',
    appid: 1000 + secuencia,
    nombre: `Juego ${secuencia}`,
    app_type: 'game',
    detectado: new Date(AHORA - secuencia * 60_000).toISOString(),
    fuente: 'remgc',
    precio: null,
    vence: null,
    enlaces: { steam: 'https://store.steampowered.com/app/1/' },
    ...datos,
  };
}

const porDefecto = () => {
  const a = ajustesPorDefecto();
  return { eventos: eventosActivos(a), contenidos: contenidosActivos(a), avisarPoseidos: a.avisarPoseidos };
};

const ctxAvisos = (extra = {}) => ({
  vistos: new Set(),
  arrancado: true,
  ajustes: porDefecto(),
  poseidos: new Set(),
  ahora: AHORA,
  ...extra,
});

// ---- ajustes -------------------------------------------------------------------------

describe('ajustes por defecto (Topics.kt)', () => {
  test('eventos: preaviso, gratis ahora y pronto gratis encendidos; finde apagado', () => {
    const a = ajustesPorDefecto();
    assert.deepEqual(a.eventos, { retirada_anunciada: true, gratis_activo: true, gratis_proximo: true, finde_gratis: false });
  });

  test('contenidos: solo juegos encendido', () => {
    const a = ajustesPorDefecto();
    assert.deepEqual([...contenidosActivos(a)], ['game']);
    for (const t of ['dlc', 'music', 'demo', 'playtest', 'application', 'video', 'otro']) assert.equal(a.contenidos[t], false);
  });

  test('avisar de lo que ya tengo: apagado por defecto', () => {
    assert.equal(ajustesPorDefecto().avisarPoseidos, false);
  });

  test('lo guardado gana y lo que falta toma su valor por defecto', () => {
    const a = normalizarAjustes({ eventos: { finde_gratis: true }, contenidos: { dlc: true, game: false }, basura: 1 });
    assert.equal(a.eventos.finde_gratis, true);
    assert.equal(a.eventos.retirada_anunciada, true);
    assert.equal(a.contenidos.dlc, true);
    assert.equal(a.contenidos.game, false);
    assert.equal(a.avisarPoseidos, false);
  });
});

// ---- visibilidad ---------------------------------------------------------------------

describe('visible', () => {
  const { eventos, contenidos } = porDefecto();

  test('revivido no se ve nunca', () => {
    assert.equal(visible(ev({ tipo: 'revivido' }), eventos, new Set(['game', 'dlc'])), false);
  });

  test('retirado, no_comprable y bloqueo_regional dependen del contenido', () => {
    for (const tipo of ['retirado', 'no_comprable', 'bloqueo_regional']) {
      assert.equal(visible(ev({ tipo, app_type: 'game' }), eventos, contenidos), true, tipo);
      assert.equal(visible(ev({ tipo, app_type: 'dlc' }), eventos, contenidos), false, tipo);
    }
  });

  test('preavisos y gratis dependen de su interruptor, no del contenido', () => {
    assert.equal(visible(ev({ tipo: 'retirada_anunciada', app_type: 'dlc' }), eventos, contenidos), true);
    assert.equal(visible(ev({ tipo: 'gratis_activo', app_type: 'otro' }), eventos, contenidos), true);
    assert.equal(visible(ev({ tipo: 'finde_gratis' }), eventos, contenidos), false);
    assert.equal(visible(ev({ tipo: 'gratis_activo' }), new Set(), contenidos), false);
  });

  test('un tipo desconocido se ve', () => {
    assert.equal(visible(ev({ tipo: 'algo_nuevo', app_type: 'dlc' }), new Set(), new Set()), true);
  });
});

// ---- debeNotificar -------------------------------------------------------------------

describe('debeNotificar', () => {
  const { eventos, contenidos } = porDefecto();

  test('retirado, no_comprable y resumen se cortan por contenido', () => {
    for (const tipo of ['retirado', 'no_comprable', 'resumen']) {
      assert.equal(debeNotificar(tipo, 'game', eventos, contenidos), true, tipo);
      assert.equal(debeNotificar(tipo, 'dlc', eventos, contenidos), false, tipo);
      assert.equal(debeNotificar(tipo, null, eventos, contenidos), true, `${tipo} sin contenido`);
    }
  });

  test('los preavisos y los gratis van por su interruptor aunque el contenido este apagado', () => {
    assert.equal(debeNotificar('retirada_anunciada', 'dlc', eventos, contenidos), true);
    assert.equal(debeNotificar('gratis_activo', 'application', eventos, contenidos), true);
    assert.equal(debeNotificar('finde_gratis', 'game', eventos, contenidos), false);
    assert.equal(debeNotificar('retirada_anunciada', 'game', new Set(), contenidos), false);
  });

  test('un tipo que no es un interruptor conocido pasa (p. ej. el aviso de arranque)', () => {
    assert.equal(debeNotificar('arranque', null, new Set(), new Set()), true);
  });
});

// ---- esUrgente -----------------------------------------------------------------------

describe('esUrgente (eventos.js)', () => {
  test('gratis y preavisos interrumpen', () => {
    assert.equal(esUrgente(ev({ tipo: 'gratis_activo', app_type: 'dlc' })), true);
    assert.equal(esUrgente(ev({ tipo: 'gratis_proximo' })), true);
    assert.equal(esUrgente(ev({ tipo: 'retirada_anunciada', app_type: 'music' })), true);
  });

  test('retirado y no comprable solo si es un juego', () => {
    assert.equal(esUrgente(ev({ tipo: 'retirado', app_type: 'game' })), true);
    assert.equal(esUrgente(ev({ tipo: 'retirado', app_type: 'dlc' })), false);
    assert.equal(esUrgente(ev({ tipo: 'no_comprable', app_type: 'game' })), true);
    assert.equal(esUrgente(ev({ tipo: 'no_comprable', app_type: 'demo' })), false);
  });

  test('ni el seguimiento de un preaviso, ni el bloqueo regional, ni el finde', () => {
    assert.equal(esUrgente(ev({ tipo: 'retirado', fuente: 'seguimiento' })), false);
    assert.equal(esUrgente(ev({ tipo: 'bloqueo_regional' })), false);
    assert.equal(esUrgente(ev({ tipo: 'finde_gratis' })), false);
  });
});

// ---- eleccion de avisos --------------------------------------------------------------

describe('elegirAvisos', () => {
  test('primera ejecucion: todo visto y un unico aviso de arranque con lo que se ve', () => {
    const feed = [ev({}), ev({ tipo: 'no_comprable', app_type: 'dlc' }), ev({ tipo: 'gratis_activo' })];
    const r = elegirAvisos(feed, ctxAvisos({ arrancado: false }));
    assert.equal(r.avisos.length, 1);
    assert.equal(r.avisos[0].clase, 'arranque');
    assert.equal(r.avisos[0].titulo, 'Vigilancia en marcha');
    assert.equal(r.avisos[0].cuerpo, '2 avisos cargados. A partir de ahora solo lo nuevo.');
    assert.deepEqual(new Set(r.vistos), new Set(feed.map((e) => e.id)));
  });

  test('lo ya visto no vuelve a avisar', () => {
    const viejo = ev({});
    const nuevo = ev({});
    const r = elegirAvisos([nuevo, viejo], ctxAvisos({ vistos: new Set([viejo.id]) }));
    assert.deepEqual(r.avisos.map((a) => a.evento?.id), [nuevo.id]);
    assert.ok(r.vistos.includes(viejo.id) && r.vistos.includes(nuevo.id));
  });

  test('tope de 10 individuales; el resto va al resumen de su tipo de contenido', () => {
    const urgentes = Array.from({ length: 13 }, () => ev({ tipo: 'retirada_anunciada' }));
    const r = elegirAvisos(urgentes, ctxAvisos());
    const individuales = r.avisos.filter((a) => a.clase === 'evento');
    const resumenes = r.avisos.filter((a) => a.clase === 'resumen');
    assert.equal(MAX_INDIVIDUALES, 10);
    assert.equal(individuales.length, 10);
    assert.equal(resumenes.length, 1);
    assert.equal(resumenes[0].titulo, '3 avisos más');
    assert.equal(resumenes[0].cuerpo, '3 con retirada anunciada');
    assert.equal(resumenes[0].app_type, 'game');
  });

  test('orden de prioridad de notificar.js: ultima llamada, gratis, con plazo, resto', () => {
    const resto = ev({ tipo: 'retirada_anunciada' });
    const conPlazo = ev({ tipo: 'retirada_anunciada', vence: new Date(AHORA + 5 * D).toISOString() });
    const gratis = ev({ tipo: 'gratis_activo' });
    const ultima = ev({ tipo: 'retirada_anunciada', fuente: 'ultima_llamada' });
    const r = elegirAvisos([resto, conPlazo, gratis, ultima], ctxAvisos());
    assert.deepEqual(r.avisos.map((a) => a.evento.id), [ultima.id, gratis.id, conPlazo.id, resto.id]);
  });

  test('con mas de 10 urgentes, entran primero los de mayor prioridad', () => {
    const normales = Array.from({ length: 10 }, () => ev({ tipo: 'retirada_anunciada' }));
    const gratis = ev({ tipo: 'gratis_activo' });
    const r = elegirAvisos([...normales, gratis], ctxAvisos());
    const ids = r.avisos.filter((a) => a.clase === 'evento').map((a) => a.evento.id);
    assert.equal(ids[0], gratis.id);
    assert.ok(!ids.includes(normales.at(-1).id), 'el ultimo normal pasa al resumen');
  });

  test('los no urgentes se agrupan por app_type con el desglose de notificar.js', () => {
    const ajustes = porDefecto();
    ajustes.contenidos = new Set(['game', 'dlc', 'music']);
    const feed = [
      ev({ tipo: 'no_comprable', app_type: 'dlc' }),
      ev({ tipo: 'retirado', app_type: 'dlc' }),
      ev({ tipo: 'no_comprable', app_type: 'music' }),
      ev({ tipo: 'retirado', app_type: 'game', fuente: 'seguimiento' }),
    ];
    const r = elegirAvisos(feed, ctxAvisos({ ajustes }));
    assert.equal(r.avisos.every((a) => a.clase === 'resumen'), true);
    const por = Object.fromEntries(r.avisos.map((a) => [a.app_type, a]));
    assert.equal(por.dlc.titulo, '2 avisos más');
    assert.equal(por.dlc.cuerpo, '2 DLC');
    assert.equal(por.music.cuerpo, '1 bandas sonoras');
    assert.equal(por.game.cuerpo, '1 juegos');
  });

  test('el desglose separa preavisos de retirados cuando se mezclan', () => {
    const feed = [
      ...Array.from({ length: 11 }, () => ev({ tipo: 'retirada_anunciada' })),
      ev({ tipo: 'retirado', fuente: 'seguimiento' }),
    ];
    const r = elegirAvisos(feed, ctxAvisos());
    const resumen = r.avisos.find((a) => a.clase === 'resumen');
    assert.equal(resumen.cuerpo, '1 con retirada anunciada, 1 ya retirados');
  });

  test('los bloqueos regionales no avisan nunca', () => {
    const r = elegirAvisos([ev({ tipo: 'bloqueo_regional' })], ctxAvisos());
    assert.equal(r.avisos.length, 0);
  });

  test('lo de un contenido apagado no avisa, ni suelto ni en resumen', () => {
    const feed = [ev({ tipo: 'no_comprable', app_type: 'dlc' }), ev({ tipo: 'retirado', app_type: 'demo' })];
    const r = elegirAvisos(feed, ctxAvisos());
    assert.equal(r.avisos.length, 0);
    assert.equal(r.vistos.length, 2, 'aunque no avise, queda como visto');
  });

  test('un preaviso de DLC avisa aunque los DLC esten apagados', () => {
    const r = elegirAvisos([ev({ tipo: 'retirada_anunciada', app_type: 'dlc' })], ctxAvisos());
    assert.equal(r.avisos.length, 1);
    assert.equal(r.avisos[0].clase, 'evento');
  });

  test('finde gratis: apagado no avisa; encendido va al resumen porque no es urgente', () => {
    const finde = ev({ tipo: 'finde_gratis' });
    assert.equal(elegirAvisos([finde], ctxAvisos()).avisos.length, 0);
    const ajustes = porDefecto();
    ajustes.eventos.add('finde_gratis');
    const r = elegirAvisos([finde], ctxAvisos({ ajustes }));
    assert.equal(r.avisos.length, 1);
    assert.equal(r.avisos[0].clase, 'resumen');
  });

  test('lo que ya tienes no avisa, salvo que se pida', () => {
    const tuyo = ev({ tipo: 'gratis_activo', appid: 42 });
    assert.equal(elegirAvisos([tuyo], ctxAvisos({ poseidos: new Set([42]) })).avisos.length, 0);
    const ajustes = { ...porDefecto(), avisarPoseidos: true };
    assert.equal(elegirAvisos([tuyo], ctxAvisos({ poseidos: new Set([42]), ajustes })).avisos.length, 1);
  });

  test('un evento nuevo que llega ya caducado no avisa', () => {
    const vencido = ev({ tipo: 'gratis_activo', vence: new Date(AHORA - H).toISOString() });
    const viejoSinFecha = ev({ tipo: 'gratis_activo', detectado: new Date(AHORA - 20 * D).toISOString() });
    const plazoCumplido = ev({ tipo: 'retirada_anunciada', vence: new Date(AHORA - D).toISOString() });
    const r = elegirAvisos([vencido, viejoSinFecha, plazoCumplido], ctxAvisos());
    assert.equal(r.avisos.length, 0);
  });

  test('titulos y cuerpos como notificar.js', () => {
    const r = elegirAvisos([
      ev({ tipo: 'retirada_anunciada', nombre: 'Uno', precio: '9,99€' }),
      ev({ tipo: 'gratis_activo', nombre: 'Dos' }),
      ev({ tipo: 'no_comprable', nombre: '' , appid: 77 }),
    ], ctxAvisos());
    const por = Object.fromEntries(r.avisos.map((a) => [a.evento.tipo, a]));
    assert.equal(por.retirada_anunciada.titulo, 'Van a retirarlo de Steam');
    assert.equal(por.retirada_anunciada.cuerpo, 'Uno (costaba 9,99€) — última oportunidad para comprarlo');
    assert.equal(por.gratis_activo.titulo, 'Gratis para siempre');
    assert.equal(por.gratis_activo.cuerpo, 'Dos — reclámalo ya');
    assert.equal(por.no_comprable.titulo, 'Ya no se puede comprar');
    assert.equal(por.no_comprable.cuerpo, 'appid 77');
  });

  test('cuerpo de un gratis con plazo lleva la fecha local', () => {
    const c = cuerpoDe(ev({ tipo: 'gratis_activo', nombre: 'X', vence: '2026-12-12T18:00:00.000Z' }));
    assert.equal(c, 'X — reclámalo antes del 12/12/2026, 19:00:00');
  });
});

// ---- toast ---------------------------------------------------------------------------

describe('toastXml', () => {
  test('escapa el texto y pone la imagen como hero', () => {
    const xml = toastXml({
      titulo: 'A & B',
      cuerpo: '<juego> "1"',
      imagen: 'file:///C:/tmp/1.jpg',
      lanzar: 'evento:abc',
      acciones: [{ texto: 'Steam', url: 'https://store.steampowered.com/app/1/?a=1&b=2' }, { texto: 'Mala', url: 'javascript:alert(1)' }],
    });
    assert.match(xml, /<image placement="hero" src="file:\/\/\/C:\/tmp\/1.jpg"\/>/);
    assert.match(xml, /<text>A &amp; B<\/text>/);
    assert.match(xml, /<text>&lt;juego&gt; &quot;1&quot;<\/text>/);
    assert.match(xml, /arguments="https:\/\/store.steampowered.com\/app\/1\/\?a=1&amp;b=2"/);
    assert.doesNotMatch(xml, /javascript/);
    assert.match(xml, /launch="evento:abc"/);
  });

  test('sin imagen no hay hero', () => {
    assert.doesNotMatch(toastXml({ titulo: 't', cuerpo: 'c' }), /hero/);
  });
});

// ---- estado derivado "Ya pasó" -------------------------------------------------------

describe('ya_paso', () => {
  test('promociones y preavisos con vence pasado', () => {
    for (const tipo of ['gratis_activo', 'gratis_proximo', 'finde_gratis']) {
      const e = ev({ tipo, vence: new Date(AHORA - H).toISOString() });
      assert.equal(estadoDe(e, AHORA), 'ya_paso', tipo);
      assert.equal(etiquetaEstado(e, AHORA), 'Promoción terminada');
    }
    const r = ev({ tipo: 'retirada_anunciada', vence: new Date(AHORA - H).toISOString() });
    assert.equal(estadoDe(r, AHORA), 'ya_paso');
    assert.equal(etiquetaEstado(r, AHORA), 'Plazo cumplido');
  });

  test('con vence futuro sigue en su estado', () => {
    const e = ev({ tipo: 'gratis_activo', vence: new Date(AHORA + H).toISOString() });
    assert.equal(estadoDe(e, AHORA), 'gratis_activo');
    assert.equal(etiquetaEstado(e, AHORA), 'Gratis ahora');
  });

  test('promocion sin vence detectada hace mas de 14 dias ya paso; con 13 dias no', () => {
    const vieja = ev({ tipo: 'gratis_activo', detectado: new Date(AHORA - 15 * D).toISOString() });
    const reciente = ev({ tipo: 'finde_gratis', detectado: new Date(AHORA - 13 * D).toISOString() });
    assert.equal(caducado(vieja, AHORA), true);
    assert.equal(caducado(reciente, AHORA), false);
  });

  test('un preaviso sin vence no caduca por edad', () => {
    const e = ev({ tipo: 'retirada_anunciada', detectado: new Date(AHORA - 120 * D).toISOString() });
    assert.equal(caducado(e, AHORA), false);
  });

  test('los retirados no tienen plazo que cumplir', () => {
    assert.equal(caducado(ev({ tipo: 'retirado', vence: new Date(AHORA - D).toISOString() }), AHORA), false);
  });
});

// ---- secciones -----------------------------------------------------------------------

describe('secciones', () => {
  const contexto = (extra = {}) => ({
    eventos: porDefecto().eventos,
    contenidos: porDefecto().contenidos,
    poseidos: new Set(),
    deseados: new Set(),
    filtro: filtroVacio(),
    ahora: AHORA,
    ...extra,
  });

  test('orden de la tabla, con "Ya pasó" al final y lo desconocido justo antes', () => {
    const feed = [
      ev({ tipo: 'bloqueo_regional' }),
      ev({ tipo: 'retirado' }),
      ev({ tipo: 'gratis_activo', vence: new Date(AHORA - D).toISOString() }),
      ev({ tipo: 'no_comprable' }),
      ev({ tipo: 'algo_nuevo' }),
      ev({ tipo: 'gratis_proximo' }),
      ev({ tipo: 'retirada_anunciada' }),
      ev({ tipo: 'gratis_activo' }),
    ];
    const ajustes = porDefecto();
    ajustes.eventos.add('finde_gratis');
    const v = vista([...feed, ev({ tipo: 'finde_gratis' })], contexto({ eventos: ajustes.eventos }));
    assert.deepEqual(v.secciones.map((s) => s.id), [
      'gratis_activo', 'retirada_anunciada', 'gratis_proximo', 'finde_gratis',
      'no_comprable', 'retirado', 'bloqueo_regional', 'algo_nuevo', 'ya_paso',
    ]);
    assert.equal(v.secciones.at(-1).etiqueta, 'Ya pasó');
  });

  test('empiezan plegadas "Ya no se vende", "Retirado", "Bloqueado en España" y "Ya pasó"', () => {
    const plegadas = ESTADOS.filter((e) => e.plegada).map((e) => e.etiqueta);
    assert.deepEqual(plegadas, ['Ya no se vende', 'Retirado', 'Bloqueado en España', 'Ya pasó']);
  });

  test('dentro de una seccion: del aviso mas reciente al mas antiguo, tenga plazo o no', () => {
    const conPlazo = ev({ detectado: new Date(AHORA - 3 * D).toISOString(), vence: new Date(AHORA + 2 * D).toISOString() });
    const reciente = ev({ detectado: new Date(AHORA - H).toISOString() });
    const antiguo = ev({ detectado: new Date(AHORA - 5 * D).toISOString() });
    const deseadoViejo = ev({ appid: 9, detectado: new Date(AHORA - 9 * D).toISOString() });
    const orden = ordenar([antiguo, conPlazo, deseadoViejo, reciente], 'retirada_anunciada');
    assert.deepEqual(orden.map((e) => e.id), [reciente.id, conPlazo.id, antiguo.id, deseadoViejo.id]);
  });

  test('ocultar «Funciones limitadas» quita solo los marcados como limitados', () => {
    const limitado = ev({ limitado: true });
    const normal = ev({ limitado: false });
    const sinMirar = ev({});
    const filtro = { ...filtroVacio(), ocultarLimitados: true };
    const v = vista([limitado, normal, sinMirar], contexto({ filtro }));
    assert.deepEqual(v.secciones[0].eventos.map((e) => e.id).sort(), [normal.id, sinMirar.id].sort());
    assert.equal(hayFiltro(filtro), true);
  });

  test('el filtro guardado se normaliza y no arrastra la busqueda', () => {
    assert.deepEqual(normalizarFiltro(null), { estado: null, contenido: null, ocultarPoseidos: false, soloHoy: false, ocultarLimitados: false });
    const raro = normalizarFiltro({ estado: 'retirado', contenido: 7, ocultarLimitados: 'si', soloHoy: true, busqueda: 'zelda' });
    assert.deepEqual(raro, { estado: 'retirado', contenido: null, ocultarPoseidos: false, soloHoy: true, ocultarLimitados: false });
    assert.deepEqual(normalizarAjustes({ filtro: { ocultarLimitados: true } }).filtro.ocultarLimitados, true);
    assert.deepEqual(normalizarAjustes(null).filtro, normalizarFiltro(null), 'sin nada guardado, el filtro vacio');
  });

  test('un juego con varios avisos sale una vez, con el mas reciente', () => {
    const t = (dias) => new Date(AHORA + dias * D).toISOString();
    const feed = [
      // anuncio con plazo ya vencido y reanuncio posterior sin plazo
      ev({ id: 'c1', appid: 1, detectado: t(-60), vence: t(-40) }),
      ev({ id: 'c2', appid: 1, detectado: t(-21) }),
      // el curador trae plazo y anuncio, RemGC lo repite despues sin ellos
      ev({ id: 'p1', appid: 2, detectado: t(-4), vence: t(76), enlaces: { steam: 's', anuncio: 'https://anuncio' } }),
      ev({ id: 'p2', appid: 2, detectado: t(-2) }),
      // anunciado y despues retirado: ya no es "lo van a retirar"
      ev({ id: 'r1', appid: 3, detectado: t(-8) }),
      ev({ id: 'r2', appid: 3, tipo: 'no_comprable', detectado: t(-1) }),
    ];
    const u = new Map(unificar(feed, AHORA).map((e) => [e.appid, e]));
    assert.equal(u.size, 3);
    assert.equal(u.get(1).id, 'c2');
    assert.equal(u.get(1).vence, null);
    assert.equal(u.get(2).id, 'p2');
    assert.equal(u.get(2).vence, t(76));
    assert.equal(u.get(2).enlaces.anuncio, 'https://anuncio');
    assert.equal(u.get(2).enlaces.steam, 'https://store.steampowered.com/app/1/');

    const v = vista(feed, contexto());
    const seccion = (id) => v.secciones.find((s) => s.id === id)?.eventos.map((e) => e.id) ?? [];
    assert.deepEqual(seccion('retirada_anunciada'), ['p2', 'c2']);
    assert.deepEqual(seccion('no_comprable'), ['r2']);
  });

  test('en "Ya pasó" arriba lo que acaba de terminar', () => {
    const ayer = ev({ tipo: 'gratis_activo', vence: new Date(AHORA - D).toISOString() });
    const octubre = ev({ tipo: 'gratis_activo', vence: new Date(AHORA - 50 * D).toISOString() });
    const v = vista([octubre, ayer], contexto());
    assert.deepEqual(v.secciones[0].eventos.map((e) => e.id), [ayer.id, octubre.id]);
  });

  test('recuentos por faceta y filtros', () => {
    const tengo = ev({ tipo: 'gratis_activo', appid: 5 });
    const feed = [tengo, ev({ tipo: 'gratis_activo' }), ev({ tipo: 'retirada_anunciada', app_type: 'dlc' }), ev({ tipo: 'no_comprable', app_type: 'dlc' })];
    const filtro = { ...filtroVacio(), estado: 'gratis_activo' };
    const v = vista(feed, contexto({ filtro, poseidos: new Set([5]) }));
    assert.equal(v.total, 2);
    assert.equal(v.opcionesEstado.find((o) => o.id === 'retirada_anunciada').n, 1, 'el recuento de estado ignora el propio filtro de estado');
    assert.equal(v.opcionesContenido.find((o) => o.id === 'game').n, 2);
    assert.equal(v.opcionesContenido.find((o) => o.id === 'dlc').n, 0, 'el no_comprable de DLC no se ve con los DLC apagados');

    const sinMios = vista(feed, contexto({ filtro: { ...filtro, ocultarPoseidos: true }, poseidos: new Set([5]) }));
    assert.equal(sinMios.total, 1);
  });

  test('"Ya pasó" es una opcion del filtro de estado', () => {
    const v = vista([ev({ tipo: 'gratis_activo', vence: new Date(AHORA - D).toISOString() })], contexto({ filtro: { ...filtroVacio(), estado: 'ya_paso' } }));
    assert.equal(v.total, 1);
    assert.equal(v.opcionesEstado.at(-1).id, 'ya_paso');
    assert.equal(v.opcionesEstado.at(-1).n, 1);
  });

  test('solo lo de hoy compara en hora local', () => {
    // 23:30 UTC del dia 8 son las 00:30 del 9 en Madrid
    const madrugada = ev({ detectado: '2026-12-08T23:30:00Z' });
    const ayer = ev({ detectado: '2026-12-08T22:30:00Z' });
    const v = vista([madrugada, ayer], contexto({ filtro: { ...filtroVacio(), soloHoy: true } }));
    assert.deepEqual(v.secciones[0].eventos.map((e) => e.id), [madrugada.id]);
  });

  test('la busqueda ignora tildes y mayusculas y acepta appid', () => {
    const feed = [ev({ nombre: 'Pokémon Ránger' }), ev({ nombre: 'Otro', appid: 2344890 })];
    assert.equal(vista(feed, contexto({ filtro: { ...filtroVacio(), busqueda: 'pokemon RANGER' } })).total, 1);
    assert.equal(vista(feed, contexto({ filtro: { ...filtroVacio(), busqueda: '234489' } })).total, 1);
    assert.equal(normalizar('  ÁÉÍ '), 'aei');
  });
});

// ---- fechas --------------------------------------------------------------------------

describe('fechas', () => {
  test('fecha relativa', () => {
    assert.equal(fechaRelativa(new Date(AHORA - 20_000).toISOString(), AHORA), 'ahora mismo');
    assert.equal(fechaRelativa(new Date(AHORA - 25 * 60_000).toISOString(), AHORA), 'hace 25 min');
    assert.equal(fechaRelativa(new Date(AHORA - 3 * H).toISOString(), AHORA), 'hace 3 h');
    assert.equal(fechaRelativa('2026-12-08T09:00:00Z', AHORA), 'ayer');
    assert.equal(fechaRelativa('2026-12-03T09:00:00Z', AHORA), '3 dic');
    assert.equal(fechaRelativa('2025-12-03T09:00:00Z', AHORA), '3 dic 2025');
  });

  test('pasada la medianoche, lo de hace minutos no es "ayer"', () => {
    const ahora = Date.parse('2026-12-08T23:10:00Z'); // 00:10 del 9 en Madrid
    assert.equal(fechaRelativa('2026-12-08T22:50:00Z', ahora), 'hace 20 min');
    assert.equal(fechaRelativa('2026-12-08T21:00:00Z', ahora), 'hace 2 h');
  });

  test('es de hoy en hora local', () => {
    assert.equal(esDeHoy('2026-12-08T23:30:00Z', AHORA), true);
    assert.equal(esDeHoy('2026-12-08T22:59:00Z', AHORA), false);
  });

  test('duraciones', () => {
    assert.equal(duracion(10 * D), '10 d');
    assert.equal(duracion(2 * D + 5 * H), '2 d 5 h');
    assert.equal(duracion(D), '1 d');
    assert.equal(duracion(5 * H + 59 * 60_000), '5 h');
    assert.equal(duracion(40 * 60_000), '40 min');
  });

  test('cuenta atras: preaviso y gratis, en rojo por debajo de 72 h', () => {
    const preaviso = cuentaAtras(ev({ tipo: 'retirada_anunciada', vence: new Date(AHORA + 2 * D).toISOString() }), AHORA);
    assert.deepEqual(preaviso, { texto: 'Se retira en 2 d', urgente: true, pasado: false });
    const lejos = cuentaAtras(ev({ tipo: 'retirada_anunciada', vence: new Date(AHORA + 4 * D).toISOString() }), AHORA);
    assert.equal(lejos.urgente, false);
    assert.equal(lejos.texto, 'Se retira en 4 d');
    const gratis = cuentaAtras(ev({ tipo: 'gratis_activo', vence: '2026-12-12T18:00:00Z' }), AHORA);
    assert.equal(gratis.texto, 'Gratis hasta el 12 dic, 19:00 (quedan 3 d)');
    assert.equal(gratis.urgente, false);
    assert.equal(cuentaAtras(ev({ tipo: 'gratis_activo', vence: '2026-12-10T18:00:00Z' }), AHORA).urgente, true);
    assert.equal(cuentaAtras(ev({}), AHORA), null);
  });

  test('cuenta atras de lo que ya paso', () => {
    assert.equal(cuentaAtras(ev({ tipo: 'gratis_activo', vence: '2026-12-07T18:00:00Z' }), AHORA).texto, 'Terminó el 7 dic');
    assert.equal(cuentaAtras(ev({ tipo: 'retirada_anunciada', vence: '2026-10-30T00:00:00Z' }), AHORA).texto, 'Plazo cumplido el 30 oct');
  });

  test('valoracion', () => {
    assert.deepEqual(valoracion({ nota: 82.7, resenas: 4659 }), { nota: '82 %', resenas: '4.659 reseñas', valor: 82.7 });
    assert.equal(valoracion({ nota: 50, resenas: 1 }).resenas, '1 reseña');
    assert.equal(valoracion({ nota: null, resenas: 0 }), null);
    assert.equal(miles(1234567), '1.234.567');
  });
});

// ---- biblioteca ----------------------------------------------------------------------

describe('biblioteca', () => {
  const T1 = '2026-12-01T10:00:00.000Z';
  const T2 = '2026-12-09T10:00:00.000Z';

  test('marcados y desmarcados ganan a Steam', () => {
    let b = { ...bibliotecaVacia(), api: [1, 2, 3] };
    b = marcar(b, 9, true);
    b = marcar(b, 2, false);
    assert.deepEqual([...poseidos(b)].sort(), [1, 3, 9]);
    b = marcar(b, 2, true);
    assert.deepEqual([...poseidos(b)].sort(), [1, 2, 3, 9]);
    assert.deepEqual(b.desmarcados, []);
  });

  test('lo que llega como RECIEN poseido sale de desmarcados', () => {
    let b = { ...bibliotecaVacia(), api: [1, 2], sincronizado: T1, estado: 'ok' };
    b = marcar(b, 5, false); // lo desmarco cuando aun no lo tenia
    b = aplicarSincronizacion(b, { poseidos: [1, 2, 5], deseados: [] }, T2);
    assert.deepEqual(b.desmarcados, []);
    assert.ok(poseidos(b).has(5));
  });

  test('una desmarca de algo que Steam ya daba por tuyo se respeta', () => {
    let b = { ...bibliotecaVacia(), api: [1, 2], sincronizado: T1, estado: 'ok' };
    b = marcar(b, 2, false);
    b = aplicarSincronizacion(b, { poseidos: [1, 2, 7], deseados: [8] }, T2);
    assert.deepEqual(b.desmarcados, [2]);
    assert.ok(!poseidos(b).has(2));
    assert.deepEqual(b.deseados, [8]);
    assert.equal(b.sincronizado, T2);
  });

  test('biblioteca vacia = sesion caducada, sin perder lo anterior', () => {
    const antes = { ...bibliotecaVacia(), api: [1, 2], deseados: [3], sincronizado: T1, estado: 'ok' };
    const b = aplicarSincronizacion(antes, interpretarUserdata({ rgOwnedApps: [], rgWishlist: [] }), T2);
    assert.equal(b.estado, 'caducada');
    assert.deepEqual(b.api, [1, 2]);
    assert.deepEqual(b.deseados, [3]);
    assert.equal(b.sincronizado, T1, 'la fecha que se ensena es la de la ultima buena');
    assert.equal(b.intento, T2);
  });

  test('sin cookie: caducada si alguna vez sincronizo; si no, sin sesion', () => {
    assert.equal(sinSesion({ ...bibliotecaVacia(), sincronizado: T1 }, T2).estado, 'caducada');
    assert.equal(sinSesion(bibliotecaVacia(), T2).estado, 'sin_sesion');
  });

  test('un fallo de red no cambia la lista ni se confunde con caducidad', () => {
    const antes = { ...bibliotecaVacia(), api: [1], sincronizado: T1, estado: 'ok' };
    const b = conError(antes, 'sin red', T2);
    assert.equal(b.estado, 'error');
    assert.deepEqual(b.api, [1]);
  });

  test('el agente para Steam queda como un Chrome normal', () => {
    // el que daba Electron 45 en la prueba real, con el nombre de la app sin espacios
    const real = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Juegosretirados/0.1.0 Chrome/156.0.8078.129 Electron/45.6.2 Safari/537.36';
    assert.equal(agenteLimpio(real, 'Juegos retirados'),
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.129 Safari/537.36');
  });

  test('interpreta userdata', () => {
    const r = interpretarUserdata({ rgOwnedApps: [10, '20', null], rgWishlist: [30], rgIgnoredApps: { 40: 0 } });
    assert.deepEqual(r, { poseidos: [10, 20], deseados: [30] });
  });
});

// ---- feed e imagenes -----------------------------------------------------------------

describe('feed', () => {
  test('RSG_FEED admite URL, ruta local y file://', () => {
    assert.deepEqual(origenFeed(undefined), { tipo: 'url', valor: FEED_POR_DEFECTO });
    assert.deepEqual(origenFeed('https://x.test/f.json'), { tipo: 'url', valor: 'https://x.test/f.json' });
    assert.deepEqual(origenFeed('C:\\tmp\\f.json'), { tipo: 'fichero', valor: 'C:\\tmp\\f.json' });
    assert.deepEqual(origenFeed('file:///C:/tmp/mi%20feed.json'), { tipo: 'fichero', valor: 'C:/tmp/mi feed.json' });
  });

  test('un feed que no es una lista no se acepta', () => {
    assert.throws(() => analizarFeed('{"a":1}'));
    assert.throws(() => analizarFeed('[{"x":1}]'));
    assert.equal(analizarFeed('[]').length, 0);
    const [e] = analizarFeed('[{"id":"a","tipo":"retirado","appid":"5"}]');
    assert.equal(e.appid, 5);
    assert.equal(e.app_type, 'otro');
  });

  test('los fallos de red se cuentan en palabras', () => {
    assert.equal(motivoLegible(new Error('net::ERR_INTERNET_DISCONNECTED')), 'no hay conexión a internet');
    assert.equal(motivoLegible(new Error('net::ERR_NAME_NOT_RESOLVED')), 'no se encuentra el servidor');
    assert.equal(motivoLegible(Object.assign(new Error('x'), { name: 'TimeoutError' })), 'el servidor tardó demasiado en responder');
    assert.equal(motivoLegible(new Error('el feed respondió HTTP 500')), 'el feed respondió HTTP 500');
  });

  test('imagen: ausente usa la ruta de siempre, null no tiene imagen', () => {
    assert.equal(imagenDe({ appid: 7 }), 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/7/header.jpg');
    assert.equal(imagenDe({ appid: 7, imagen: null }), null);
    assert.equal(imagenDe({ appid: 7, imagen: 'https://shared.akamai.steamstatic.com/x/header.jpg?t=1' }), 'https://shared.akamai.steamstatic.com/x/header.jpg?t=1');
  });

  test('solo se piden imagenes del CDN de Steam', () => {
    assert.equal(esImagenPermitida('https://shared.akamai.steamstatic.com/a.jpg'), true);
    assert.equal(esImagenPermitida('https://cdn.cloudflare.steamstatic.com/a.jpg'), true);
    assert.equal(esImagenPermitida('https://steamcdn-a.akamaihd.net/a.jpg'), true);
    assert.equal(esImagenPermitida('http://shared.akamai.steamstatic.com/a.jpg'), false);
    assert.equal(esImagenPermitida('https://evil.test/steamstatic.com.jpg'), false);
    assert.equal(esImagenPermitida('https://steamstatic.com.evil.test/a.jpg'), false);
    assert.equal(esImagenPermitida(null), false);
  });
});
