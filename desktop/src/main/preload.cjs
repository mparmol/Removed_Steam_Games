// Puente entre la ventana y el proceso principal. En CommonJS porque los preload con
// sandbox no admiten modulos ES. La ventana no ve ipcRenderer, solo estas funciones.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rsg', {
  estado: () => ipcRenderer.invoke('estado'),
  actualizar: () => ipcRenderer.invoke('actualizar'),
  cambiarAjuste: (grupo, id, valor) => ipcRenderer.invoke('ajuste', { grupo, id, valor }),
  guardarFiltro: (filtro) => ipcRenderer.invoke('filtro', filtro),
  marcar: (appid, tengo) => ipcRenderer.invoke('marcar', { appid, tengo }),
  iniciarSesion: () => ipcRenderer.invoke('steam:login'),
  cerrarSesion: () => ipcRenderer.invoke('steam:salir'),
  sincronizar: () => ipcRenderer.invoke('steam:sincronizar'),
  abrir: (url) => ipcRenderer.invoke('enlace', url),
  probarAviso: () => ipcRenderer.invoke('probar-aviso'),
  inicioWindows: (activo) => ipcRenderer.invoke('inicio-windows', activo),
  alCambiar: (fn) => {
    ipcRenderer.on('cambio', (_e, datos) => fn(datos));
  },
  alAbrirEvento: (fn) => {
    ipcRenderer.on('abrir-evento', (_e, id) => fn(id));
  },
});
