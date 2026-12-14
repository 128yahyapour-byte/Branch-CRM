const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("desktop", {
  isDesktop: true,
  archiveList: () => ipcRenderer.invoke("archive:list"),
  archiveSave: item => ipcRenderer.invoke("archive:save", item),
  archiveDelete: id => ipcRenderer.invoke("archive:delete", id),
  archiveExport: id => ipcRenderer.invoke("archive:export", id)
});
