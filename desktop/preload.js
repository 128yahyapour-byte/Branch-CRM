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
  settingsGetSaveDir: () => ipcRenderer.invoke("settings:get-save-dir"),
  settingsChooseSaveDir: () => ipcRenderer.invoke("settings:choose-save-dir"),
  settingsOpenSaveDir: () => ipcRenderer.invoke("settings:open-save-dir"),
  lanGet: () => ipcRenderer.invoke("lan:get")
});
