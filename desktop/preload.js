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
  lanGet: () => ipcRenderer.invoke("lan:get"),
  convertCardToIban: card => ipcRenderer.invoke("convert:card-to-iban", card),
  convertAccountToIban: (account, bank) => ipcRenderer.invoke("convert:account-to-iban", account, bank),
  settingsSetFin: f => ipcRenderer.invoke("settings:set-fin", f),
  settingsGetFin: () => ipcRenderer.invoke("settings:get-fin"),
  aiChat: payload => ipcRenderer.invoke("ai:chat", payload),
  settingsSetAi: f => ipcRenderer.invoke("settings:set-ai", f),
  settingsGetAi: () => ipcRenderer.invoke("settings:get-ai"),
  settingsSetGithub: f => ipcRenderer.invoke("settings:set-github", f),
  settingsGetGithub: () => ipcRenderer.invoke("settings:get-github")
});
