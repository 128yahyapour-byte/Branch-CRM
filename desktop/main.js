/* پوسته دسکتاپ گزارش — نصب یک‌بار؛ خودِ گزارش از سایت به‌روزرسانی می‌شود.
   ۱) در اجرای هر برنامه، نسخه تازه گزارش (manifest + فایل‌های هش‌دار) از GitHub Pages گرفته می‌شود
   ۲) اگر اینترنت نبود، نسخه ذخیره‌شده قبلی در AppData باز می‌شود
   ۳) آرشیو گزارش‌ها در پوشه داده خود نرم‌افزار ذخیره می‌شود */
const { app, BrowserWindow, Menu, ipcMain, protocol, net, dialog, shell } = require("electron");
const { pathToFileURL } = require("node:url");
const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const SOURCE = "https://128yahyapour-byte.github.io/Branch-CRM/";

protocol.registerSchemesAsPrivileged([
  { scheme: "report", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
]);

const cacheDir = () => path.join(app.getPath("userData"), "appcache");
const archiveFile = () => path.join(app.getPath("userData"), "archive.json");
const readJSON = async (file, fallback) => {
  try { return JSON.parse(await fsp.readFile(file, "utf8")); } catch { return fallback; }
};

/* اگر هنوز هیچ نسخه‌ای کش نشده، نسخه داخل نصاب به‌عنوان پشتیبان کپی می‌شود */
async function ensureCache() {
  const dir = cacheDir();
  if (fs.existsSync(path.join(dir, "index.html"))) return;
  await fsp.mkdir(dir, { recursive: true });
  const bundled = path.join(process.resourcesPath || __dirname, "site");
  if (!fs.existsSync(bundled)) return;
  for (const f of fs.readdirSync(bundled)) await fsp.copyFile(path.join(bundled, f), path.join(dir, f));
}

async function updateFromWeb() {
  const res = await net.fetch(SOURCE + "manifest.json?t=" + Date.now(), { cache: "no-store" });
  if (!res.ok) throw new Error("manifest HTTP " + res.status);
  const manifest = await res.json();
  if (!manifest || !manifest.files || !manifest.files.app || !manifest.files.gate) throw new Error("manifest shape");
  const dir = cacheDir();
  const current = await readJSON(path.join(dir, "manifest.json"), null);
  if (current && current.files && current.files.app === manifest.files.app && current.files.gate === manifest.files.gate) return false;
  for (const f of ["index.html", manifest.files.gate, manifest.files.app]) {
    const r = await net.fetch(SOURCE + f + "?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error(f + " HTTP " + r.status);
    await fsp.writeFile(path.join(dir, f), Buffer.from(await r.arrayBuffer()));
  }
  await fsp.writeFile(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
  return true;
}

function offlineHtml() {
  return '<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>گزارش نظارت روزانه</title>' +
    '<style>body{font-family:Tahoma,sans-serif;display:grid;place-items:center;min-height:100vh;background:#153642;color:#eef6f3;margin:0}' +
    'div{max-width:440px;text-align:center;line-height:2;padding:20px}</style></head><body><div>' +
    '<h2>اتصال برقرار نشد</h2><p>هنوز نسخه‌ای از گزارش در این نرم‌افزار ذخیره نشده و به‌روزرسانی اولیه به اینترنت نیاز دارد. ' +
    'اتصال اینترنت را وصل کنید و نرم‌افزار را دوباره باز کنید.</p></div></body></html>';
}

async function createWindow() {
  await ensureCache();
  try { await updateFromWeb(); } catch (e) { console.log("update skipped:", e.message); }
  const hasApp = fs.existsSync(path.join(cacheDir(), "index.html"));
  const win = new BrowserWindow({
    width: 1024, height: 690, minWidth: 880, minHeight: 600,
    autoHideMenuBar: true, backgroundColor: "#eef2f4",
    title: "گزارش نظارت روزانه",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true, nodeIntegration: false, sandbox: false
    }
  });
  if (hasApp) await win.loadURL("report://app/index.html");
  else await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(offlineHtml()));
}

app.whenReady().then(async () => {
  app.setAppUserModelId("ir.128y.report.desktop");
  Menu.setApplicationMenu(null);
  protocol.handle("report", req => {
    const { pathname } = new URL(req.url);
    const rel = decodeURIComponent(pathname).replace(/^\/+/, "") || "index.html";
    const file = path.resolve(cacheDir(), rel);
    if (!file.startsWith(cacheDir() + path.sep)) return new Response("forbidden", { status: 403 });
    if (!fs.existsSync(file)) return new Response("not found", { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });

  /* آرشیو گزارش‌ها: در پوشه داده خود نرم‌افزار (AppData) نگه‌داری می‌شود */
  ipcMain.handle("archive:list", async () => (await readJSON(archiveFile(), { items: [] })).items || []);
  ipcMain.handle("app:version", () => app.getVersion());
  ipcMain.handle("archive:clear", async () => {
    await fsp.writeFile(archiveFile(), JSON.stringify({ items: [] }));
    return true;
  });

  /* تنظیمات: پوشه ذخیره گزارش‌ها روی دیسک کاربر (ساختار: گزارشات روزانه/شعبه/سال/ماه/ساعت و شماره گزارش) */
  const settingsFile = () => path.join(app.getPath("userData"), "settings.json");
  const readSettings = async () => readJSON(settingsFile(), {});
  ipcMain.handle("settings:get-save-dir", async () => ({ saveDir: (await readSettings()).saveDir || "" }));
  ipcMain.handle("settings:choose-save-dir", async e => {
    const res = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
      title: "پوشه ذخیره گزارش‌ها",
      properties: ["openDirectory", "createDirectory"]
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const saveDir = res.filePaths[0];
    const s = await readSettings();
    await fsp.writeFile(settingsFile(), JSON.stringify(Object.assign(s, { saveDir })));
    return { path: saveDir };
  });
  ipcMain.handle("settings:open-save-dir", async () => {
    const { saveDir } = await readSettings();
    if (saveDir && fs.existsSync(saveDir)) { shell.openPath(saveDir); return true; }
    return false;
  });
  const safeName = s => String(s ?? "").replace(/[\\/:*?"<>|]/g, "-").replace(/\u200c/g, " ").trim() || "بدون نام";
  /* دسترسی شعبه: همان گزارش به‌صورت صفحه شبکه (LAN) سرو می‌شود تا در سایر سیستم‌های شعبه هم باز شود */
  const lan = { server: null, port: 0 };
  const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".css": "text/css; charset=utf-8" };
  function startLanServer() {
    const ports = [8089, 8090, 8091, 8092];
    const tryListen = i => {
      if (i >= ports.length) return;
      const srv = http.createServer((req, res) => {
        try {
          const u = new URL(req.url, "http://lan");
          const rel = decodeURIComponent(u.pathname).replace(/^\/+/, "") || "index.html";
          const file = path.resolve(cacheDir(), rel);
          if (!file.startsWith(cacheDir() + path.sep)) { res.writeHead(403); res.end(); return; }
          if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end("not found"); return; }
          res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream" });
          res.end(fs.readFileSync(file));
        } catch { try { res.writeHead(500); res.end(); } catch { /* پاسخ بسته شده */ } }
      });
      srv.on("error", () => tryListen(i + 1));
      srv.listen(ports[i], "0.0.0.0", () => { lan.server = srv; lan.port = ports[i]; });
    };
    tryListen(0);
  }
  const lanUrls = () => {
    if (!lan.port) return [];
    const out = [];
    for (const list of Object.values(os.networkInterfaces()))
      for (const ni of list || [])
        if (ni && ni.family === "IPv4" && !ni.internal) out.push("http://" + ni.address + ":" + lan.port);
    return out;
  };
  ipcMain.handle("lan:get", async () => ({ port: lan.port, urls: lanUrls() }));
  /* همراه با آرشیو داخلی، فایل‌های گزارش در پوشه انتخابی با ساختار روزانه ذخیره می‌شود */
  async function writeReportFiles(item) {
    const s = await readSettings();
    const baseDir = s.saveDir;
    if (!baseDir || !fs.existsSync(baseDir)) return;
    const [year, month] = String(item?.day || "").split("/");
    if (!year || !month) return;
    const monthDir = path.join(baseDir, "گزارشات روزانه", safeName(item?.branch), "سال " + safeName(year), "ماه " + safeName(month));
    let n = 1;
    try { n = (await fsp.readdir(monthDir)).filter(x => /^گزارش /.test(x)).length + 1; } catch { /* پوشه ماه هنوز ساخته نشده */ }
    const now = new Date();
    const dir = path.join(monthDir, "گزارش " + n + " - ساعت " + String(now.getHours()).padStart(2, "0") + "-" + String(now.getMinutes()).padStart(2, "0"));
    await fsp.mkdir(dir, { recursive: true });
    const files = [
      [safeName(item?.name || "گزارش") + ".xlsx", item?.xlsx],
      [safeName(item?.name || "گزارش") + ".pdf", item?.pdf],
      [safeName(String(item?.branchFile?.name || "فایل برنچ").replace(/\.csv$/i, "")) + ".csv", item?.branchFile?.b64],
      [safeName(String(item?.crmFile?.name || "فایل CRM").replace(/\.xlsx$/i, "")) + ".xlsx", item?.crmFile?.b64]
    ];
    for (const [name, b64] of files) {
      if (!b64) continue;
      await fsp.writeFile(path.join(dir, name), Buffer.from(String(b64), "base64"));
    }
    await fsp.writeFile(path.join(dir, "شناسنامه.txt"),
      "گزارش: " + (item?.name || "") + "\nشعبه: " + (item?.branch || "") + "\nروز: " + (item?.day || "") +
      "\nگزارش‌گیرنده: " + (item?.recipient || "") + "\nتعداد مغایرت‌ها: " + (Number(item?.issues) || 0) +
      "\nزمان ذخیره: " + now.toLocaleString("fa-IR") + "\n");
  }
  ipcMain.handle("archive:save", async (e, item) => {
    const data = await readJSON(archiveFile(), { items: [] });
    data.items = data.items || [];
    data.items.unshift({
      id: crypto.randomUUID(), savedAt: new Date().toISOString(),
      name: String(item?.name || "گزارش"), branch: String(item?.branch || ""), day: String(item?.day || ""),
      recipient: String(item?.recipient || ""), issues: Number(item?.issues) || 0, xlsx: String(item?.xlsx || ""),
      pdf: String(item?.pdf || ""), branchFile: item?.branchFile || null, crmFile: item?.crmFile || null
    });
    await fsp.writeFile(archiveFile(), JSON.stringify(data));
    try { await writeReportFiles(item); } catch (err) { console.log("structured save skipped:", err.message); }
    return true;
  });
  ipcMain.handle("archive:pdf", async e => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return null;
    const buf = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
    return buf.toString("base64");
  });
  ipcMain.handle("archive:delete", async (e, id) => {
    const data = await readJSON(archiveFile(), { items: [] });
    data.items = (data.items || []).filter(x => x.id !== id);
    await fsp.writeFile(archiveFile(), JSON.stringify(data));
    return true;
  });
  const ARCHIVE_FIELDS = { xlsx: item => ["گزارش تطبیق", item.xlsx, ".xlsx"], pdf: item => [item.name, item.pdf, ".pdf"], branchFile: item => [item.branchFile?.name || "فایل برنچ", item.branchFile?.b64, ".csv"], crmFile: item => [item.crmFile?.name || "فایل CRM", item.crmFile?.b64, ".xlsx"] };
  ipcMain.handle("archive:export-file", async (e, id, kind) => {
    const data = await readJSON(archiveFile(), { items: [] });
    const item = (data.items || []).find(x => x.id === id);
    const pick = ARCHIVE_FIELDS[kind];
    if (!item || !pick) return null;
    const [defaultName, b64, ext] = pick(item);
    if (!b64) return null;
    const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), {
      defaultPath: String(defaultName || item.name).replace(/[\\/:*?"<>|]/g, "-") + ext
    });
    if (canceled || !filePath) return null;
    await fsp.writeFile(filePath, Buffer.from(b64, "base64"));
    return filePath;
  });

  await createWindow();
  startLanServer();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
