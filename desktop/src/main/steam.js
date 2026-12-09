// Sesion de Steam en una particion propia y persistente.
//
// Es la unica forma de saber de verdad que tiene el usuario: la API publica no
// devuelve los free-to-play sin jugar. Con la cookie se pide /dynamicstore/userdata/,
// que es lo que usa la tienda para pintar en verde lo que ya posees. La cookie se
// queda en este PC: no se envia a ningun sitio que no sea Steam.

import { app, BrowserWindow, session, shell } from 'electron';

import { agenteLimpio } from '../logica/biblioteca.js';

const PARTICION = 'persist:steam';
const TIENDA = 'https://store.steampowered.com';
const COOKIE = 'steamLoginSecure';

export const sesionSteam = () => session.fromPartition(PARTICION);

/** Agente de Chrome sin las marcas de Electron, y sin permisos para la pagina de login. */
export function prepararSesionSteam() {
  const s = sesionSteam();
  s.setUserAgent(agenteLimpio(s.getUserAgent(), app.getName()));
  // la pagina de login no necesita camara, notificaciones ni nada parecido
  s.setPermissionRequestHandler((_wc, _permiso, responder) => responder(false));
}

const esDeLaTienda = (cookie) => cookie.domain.replace(/^\./, '') === 'store.steampowered.com';

export async function haySesion() {
  const c = await sesionSteam().cookies.get({ url: TIENDA, name: COOKIE });
  return c.length > 0;
}

/**
 * Pide la biblioteca con la sesion. El `_` evita que algun intermedio devuelva una
 * respuesta cacheada de cuando la sesion era otra.
 */
export async function pedirUserdata() {
  const r = await sesionSteam().fetch(`${TIENDA}/dynamicstore/userdata/?_=${Date.now()}`, {
    credentials: 'include',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) throw new Error(`Steam respondió HTTP ${r.status}`);
  const texto = await r.text();
  try {
    return JSON.parse(texto);
  } catch {
    throw new Error('Steam no devolvió datos de la biblioteca');
  }
}

const urlDeCookie = (c) => `https://${c.domain.replace(/^\./, '')}${c.path || '/'}`;

/**
 * Abre el login de Steam y se cierra sola cuando aparece la cookie de la tienda.
 *
 * Antes de abrir se borra la cookie vieja: tras una sesion caducada sigue ahi, y la
 * ventana se cerraria al instante dando por bueno un login que no ha ocurrido.
 *
 * @param {object|null} prueba opciones de ventana de prueba (fuera de pantalla, sin foco)
 * @returns {Promise<boolean>} true si se inicio sesion
 */
export async function abrirLogin(padre, icono, prueba = null) {
  const ses = sesionSteam();
  for (const c of await ses.cookies.get({ name: COOKIE })) {
    await ses.cookies.remove(urlDeCookie(c), c.name).catch(() => {});
  }

  const ventana = new BrowserWindow({
    width: 960,
    height: 780,
    // en modo de prueba se carga igual, pero fuera de la pantalla y sin poder tomar el foco
    show: !prueba,
    ...(prueba ?? {}),
    parent: padre ?? undefined,
    title: 'Iniciar sesión en Steam',
    icon: icono,
    autoHideMenuBar: true,
    backgroundColor: '#1b2838',
    webPreferences: { partition: PARTICION, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  ventana.setMenu(null);
  if (prueba) ventana.once('ready-to-show', () => ventana.showInactive());

  // cualquier enlace que no sea el propio login (ayuda, recuperar cuenta) al navegador
  ventana.webContents.setWindowOpenHandler(({ url }) => {
    if (!prueba && /^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  return new Promise((resolver) => {
    let conseguido = false;
    const alCambiar = (_e, cookie, _causa, borrada) => {
      if (borrada || cookie.name !== COOKIE || !esDeLaTienda(cookie) || conseguido) return;
      conseguido = true;
      // un respiro para que Steam termine de repartir la sesion al resto de dominios
      setTimeout(() => { if (!ventana.isDestroyed()) ventana.close(); }, 600);
    };
    ses.cookies.on('changed', alCambiar);
    ventana.on('closed', () => {
      ses.cookies.removeListener('changed', alCambiar);
      resolver(conseguido);
    });
    ventana.loadURL(`${TIENDA}/login/?redir=`).catch(() => {});
  });
}

/** Borra la sesion entera de la particion: cookies, almacenamiento y cache. */
export async function cerrarSesionSteam() {
  await sesionSteam().clearStorageData();
}
