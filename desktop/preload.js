const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("desktop", {
  isDesktop: true,
  version: () => ipcRenderer.invoke("app:version"),
  capturePdf: () => ipcRenderer.invoke("archive:pdf"),
  archiveList: () => ipcRenderer.invoke("archive:list"),
  archiveSave: item => ipcRenderer.invoke("archive:save", item),
  archiveExportFile: (id, kind) => ipcRenderer.invoke("archive:export-file", id, kind),
  notesGet: () => ipcRenderer.invoke("notes:get"),
  notesSet: (key, text) => ipcRenderer.invoke("notes:set", key, text),
  settingsGetSaveDir: () => ipcRenderer.invoke("settings:get-save-dir"),
  settingsChooseSaveDir: () => ipcRenderer.invoke("settings:choose-save-dir"),
  settingsOpenSaveDir: () => ipcRenderer.invoke("settings:open-save-dir"),
  lanGet: () => ipcRenderer.invoke("lan:get"),
  convertCardToIban: card => ipcRenderer.invoke("convert:card-to-iban", card),
  convertAccountToIban: (account, bank) => ipcRenderer.invoke("convert:account-to-iban", account, bank),
  settingsSetFin: f => ipcRenderer.invoke("settings:set-fin", f),
  settingsGetFin: () => ipcRenderer.invoke("settings:get-fin"),
  settingsGetFundRates: () => ipcRenderer.invoke("settings:get-fund-rates"),
  settingsSetFundRates: rates => ipcRenderer.invoke("settings:set-fund-rates", rates),
  aiChat: payload => ipcRenderer.invoke("ai:chat", payload),
  settingsGetAi: () => ipcRenderer.invoke("settings:get-ai")
});
