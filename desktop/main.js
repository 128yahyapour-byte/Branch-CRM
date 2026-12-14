/* پوسته دسکتاپ گزارش — نصب یک‌بار؛ خودِ گزارش از سایت به‌روزرسانی می‌شود.
   ۱) در اجرای هر برنامه، نسخه تازه گزارش (manifest + فایل‌های هش‌دار) از GitHub Pages گرفته می‌شود
   ۲) اگر اینترنت نبود، نسخه ذخیره‌شده قبلی در AppData باز می‌شود
   ۳) آرشیو گزارش‌ها در پوشه داده خود نرم‌افزار ذخیره می‌شود */
const { app, BrowserWindow, Menu, ipcMain, protocol, net, dialog } = require("electron");
const { pathToFileURL } = require("node:url");
const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");

const SOURCE = "https://128yahyapour-byte.github.io/Branch-CRM/";
const GITHUB_REPO = "128yahyapour-byte/excel-analysis";
const DEBUG_DIR = "debug-reports";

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
    width: 1280, height: 860, minWidth: 980, minHeight: 640,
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

  /* کنترل ایرادات سازنده: ارسال گزارش شماره‌دار به مخزن خصوصی تا سازنده آن را بررسی کند */
  const settingsFile = () => path.join(app.getPath("userData"), "settings.json");
  ipcMain.handle("settings:set-token", async (e, token) => {
    await fsp.writeFile(settingsFile(), JSON.stringify({ token: String(token || "").trim() }));
    return true;
  });
  ipcMain.handle("settings:get-token", async () => {
    const s = await readJSON(settingsFile(), {});
    return { saved: !!s.token };
  });
  const gh = (token, url, method = "GET", body = null) => net.fetch(url, {
    method,
    headers: {
      Authorization: "Bearer " + token, Accept: "application/vnd.github+json",
      "Content-Type": "application/json", "User-Agent": "ibshop-report-desktop"
    },
    body: body ? JSON.stringify(body) : undefined
  });
  ipcMain.handle("debug:send", async (e, payload) => {
    const s = await readJSON(settingsFile(), {});
    const token = s.token;
    if (!token) throw new Error("توکن دسترسی GitHub ذخیره نشده است.");
    const listRes = await gh(token, "https://api.github.com/repos/" + GITHUB_REPO + "/contents/" + DEBUG_DIR);
    let next = 1;
    if (listRes.ok) {
      const entries = await listRes.json();
      const numbers = (Array.isArray(entries) ? entries : [])
        .map(x => /^report-(\d+)$/.exec(x.name || "")).filter(Boolean).map(m => Number(m[1]));
      next = numbers.length ? Math.max(...numbers) + 1 : 1;
    } else if (listRes.status !== 404) {
      throw new Error("دسترسی به مخزن ممکن نشد (HTTP " + listRes.status + ")");
    }
    const files = [["branchFile", payload?.branchFile], ["crmFile", payload?.crmFile]].filter(([, f]) => f && f.b64);
    if (!files.length) throw new Error("فایلی برای ارسال پیدا نشد؛ ابتدا گزارش را کامل کنید.");
    const n = next, base = "https://api.github.com/repos/" + GITHUB_REPO + "/contents/" + DEBUG_DIR + "/report-" + n + "/";
    for (const [kind, f] of files) {
      const put = await gh(token, base + encodeURIComponent(String(f.name || kind)), "PUT", {
        message: "debug report " + n + ": " + kind,
        content: String(f.b64 || "")
      });
      if (!put.ok) throw new Error("بارگذاری «" + kind + "» ناموفق بود (HTTP " + put.status + ")");
    }
    const meta = { number: n, savedAt: new Date().toISOString(), branch: payload?.branch || "", day: payload?.day || "", recipient: payload?.recipient || "", note: String(payload?.note || ""), files: files.map(([, f]) => f.name) };
    const putMeta = await gh(token, base + "meta.json", "PUT", { message: "debug report " + n + ": meta", content: Buffer.from(JSON.stringify(meta, null, 2)).toString("base64") });
    if (!putMeta.ok) throw new Error("بارگذاری شناسنامه ناموفق بود (HTTP " + putMeta.status + ")");
    return { number: n, files: meta.files };
  });
  ipcMain.handle("archive:pdf", async e => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return null;
    const buf = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
    return buf.toString("base64");
  });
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
    return true;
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
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
