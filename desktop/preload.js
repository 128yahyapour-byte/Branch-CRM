const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("desktop", {
  isDesktop: true,
  version: () => ipcRenderer.invoke("app:version"),
  capturePdf: () => ipcRenderer.invoke("archive:pdf"),
  archiveList: () => ipcRenderer.invoke("archive:list"),
  archiveSave: item => ipcRenderer.invoke("archive:save", item),
  archiveDelete: id => ipcRenderer.invoke("archive:delete", id),
  archiveClear: () => ipcRenderer.invoke("archive:clear"),
  archiveExportFile: (id, kind) => ipcRenderer.invoke("archive:export-file", id, kind),
  settingsSetToken: token => ipcRenderer.invoke("settings:set-token", token),
  settingsGetToken: () => ipcRenderer.invoke("settings:get-token"),
  debugSend: payload => ipcRenderer.invoke("debug:send", payload)
});
