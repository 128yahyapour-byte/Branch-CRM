const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("desktop", {
  isDesktop: true,
  capturePdf: () => ipcRenderer.invoke("archive:pdf"),
  archiveList: () => ipcRenderer.invoke("archive:list"),
  archiveSave: item => ipcRenderer.invoke("archive:save", item),
  archiveDelete: id => ipcRenderer.invoke("archive:delete", id),
  archiveExportFile: (id, kind) => ipcRenderer.invoke("archive:export-file", id, kind)
});
