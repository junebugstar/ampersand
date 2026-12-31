const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ampersandDesktop', {
  savePdf: (defaultTitle) => ipcRenderer.invoke('ampersand:save-pdf', defaultTitle),
});
