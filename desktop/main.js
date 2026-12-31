/* پوسته دسکتاپ گزارش — نصب یک‌بار؛ خودِ گزارش از سایت به‌روزرسانی می‌شود.
   ۱) در اجرای هر برنامه، نسخه تازه گزارش (manifest + فایل‌های هش‌دار) از GitHub Pages گرفته می‌شود
   ۲) اگر اینترنت نبود، نسخه ذخیره‌شده قبلی در AppData باز می‌شود
   ۳) آرشیو گزارش‌ها در پوشه داده خود نرم‌افزار ذخیره می‌شود */
const { app, BrowserWindow, Menu, ipcMain, protocol, net, dialog, shell, Tray, Notification, nativeImage, screen } = require("electron");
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

/* صدای اعلان پیام‌ها در پنجرهٔ برنامه، حتی وقتی پنجره در سینی پنهان است، بدون نیاز به کلیک قبلی */
try { app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required"); } catch { /* نادیده گرفته می‌شود */ }

const cacheDir = () => path.join(app.getPath("userData"), "appcache");
const archiveFile = () => path.join(app.getPath("userData"), "archive.json");
const alarmsFile = () => path.join(app.getPath("userData"), "alarms.json");
const chatFile = () => path.join(app.getPath("userData"), "branch-chat.json");
const readJSON = async (file, fallback) => {
  try { return JSON.parse(await fsp.readFile(file, "utf8")); } catch { return fallback; }
};
/* دادهٔ اولیهٔ طرح‌های آی بی کراد فقط یک بار از سرور خوانده می‌شود و بعد از آن روی همین کامپیوتر می‌ماند */
const ibSeedFile = () => path.join(app.getPath("userData"), "ibcrowd-seeded.json");
const readIbSeedFlag = async () => {
  const j = await readJSON(ibSeedFile(), {});
  return Boolean(j && j.seeded);
};
/* اکسل دادهٔ اولیه اگر از کش حذف شده باشد، از پوشهٔ همراه نصاب خوانده می‌شود تا بارگذاری مجدد بدون اینترنت هم ممکن باشد */
const bundledSeedFile = rel => {
  if (!/\.xlsx$/i.test(rel)) return "";
  const base = path.resolve(process.resourcesPath || __dirname, "site");
  const file = path.resolve(base, rel);
  return file.startsWith(base + path.sep) && fs.existsSync(file) ? file : "";
};

/* ---------- به‌روزرسانی کامل خود پوسته: بعد از اولین نصب، هر نسخهٔ تازه از Releases گیت‌هاب
   دانلود و در بستن برنامه بی‌سروصدا نصب می‌شود؛ دیگر نیازی به دانلود نصاب نیست ---------- */
let shellUpdater = null;
try { shellUpdater = require("electron-updater").autoUpdater; } catch (e) { console.log("shell updater unavailable:", e.message); }
function setupShellUpdate() {
  if (!shellUpdater) return;
  try {
    shellUpdater.autoDownload = true;
    shellUpdater.autoInstallOnAppQuit = true;
    shellUpdater.logger = console;
    const tell = state => {
      try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("update:status", state); } catch { /* پنجره بسته است */ }
    };
    shellUpdater.on("download-progress", p => tell({ state: "downloading", percent: Math.round((p && p.percent) || 0) }));
    shellUpdater.on("update-downloaded", i => tell({ state: "downloaded", version: (i && i.version) || "" }));
    shellUpdater.on("error", e => { console.log("shell update skipped:", e && e.message); tell({ state: "error" }); });
    shellUpdater.checkForUpdates().catch(e => console.log("shell update skipped:", e && e.message));
    const timer = setInterval(() => { shellUpdater.checkForUpdates().catch(() => {}); }, 3 * 60 * 60 * 1000);
    if (typeof timer.unref === "function") timer.unref();
  } catch (e) { console.log("shell update skipped:", e && e.message); }
}

const gotSingleInstance = app.requestSingleInstanceLock();
if (!gotSingleInstance) app.quit();

let mainWindow = null;
let calendarWindow = null;
let tray = null;

/* ---------- برنامه در کنار ساعت ویندوز: آیکن سینی، پنجرهٔ تقویم و یادآورها ---------- */
function trayIcon() {
  const candidates = [
    path.join(cacheDir(), "favicon.png"),
    path.join(process.resourcesPath || __dirname, "site", "favicon.png"),
    path.join(__dirname, "resources", "site", "favicon.png")
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const img = nativeImage.createFromPath(file);
      if (!img.isEmpty()) return img.resize({ width: 16, height: 16 });
    } catch { /* try the next path */ }
  }
  try {
    return nativeImage.createFromDataURL("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=");
  } catch { return nativeImage.createEmpty(); }
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) { createWindow(); return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function openCalendarWindow() {
  if (calendarWindow && !calendarWindow.isDestroyed()) {
    if (calendarWindow.isMinimized()) calendarWindow.restore();
    calendarWindow.show();
    calendarWindow.focus();
    return calendarWindow;
  }
  const win = new BrowserWindow({
    width: 480, height: 720, minWidth: 400, minHeight: 560,
    autoHideMenuBar: true, backgroundColor: "#f4f7f6", show: false,
    title: "تقویم و یادآورها",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true, nodeIntegration: false, sandbox: false
    }
  });
  calendarWindow = win;
  try {
    const area = screen.getPrimaryDisplay().workArea;
    const [w, h] = win.getSize();
    win.setPosition(Math.max(area.x, area.x + area.width - w - 12), Math.max(area.y, area.y + area.height - h - 12));
  } catch { /* default position */ }
  win.once("ready-to-show", () => win.show());
  win.on("close", e => {
    if (app.isQuitting) return;
    e.preventDefault();
    win.hide();
  });
  win.loadFile(path.join(__dirname, "calendar.html")).catch(err => console.log("calendar load failed:", err.message));
  return win;
}

function setupTray() {
  if (tray) return;
  try {
    tray = new Tray(trayIcon());
    tray.setToolTip("گزارش نظارت روزانه iBshop — تقویم و یادآور");
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: "باز کردن برنامه گزارش", click: () => showMainWindow() },
      { label: "تقویم و یادآورها", click: () => openCalendarWindow() },
      { type: "separator" },
      { label: "خروج", click: () => { app.isQuitting = true; app.quit(); } }
    ]));
    tray.on("click", () => openCalendarWindow());
    tray.on("double-click", () => showMainWindow());
  } catch (e) { console.log("tray unavailable:", e.message); }
}

/* ---------- اجرای خودکار با روشن شدن ویندوز: پیش‌فرض روشن است و در هر اجرا برقرار می‌ماند؛
   اگر کاربر در تنظیمات خاموشش کند، در فایل تنظیم می‌ماند و دیگر خودبه‌خود روشن نمی‌شود ---------- */
const autostartPrefFile = () => path.join(app.getPath("userData"), "autostart.json");
const readAutostartPref = async () => {
  const j = await readJSON(autostartPrefFile(), {});
  return j && typeof j.enabled === "boolean" ? j.enabled : true;
};
async function enableAutoStart() {
  if (!app.isPackaged) return;
  try {
    if (!(await readAutostartPref())) return;
    app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args: ["--tray"] });
  } catch (e) { console.log("autostart skipped:", e.message); }
}
function readAutostartState() {
  let registered = false;
  try { registered = app.getLoginItemSettings().openAtLogin; } catch { /* نسخه‌های قدیمی ویندوز */ }
  return { registered };
}

/* ---------- یادآورها (الارم‌ها): ذخیره در AppData و اعلان ویندوز ---------- */
const ALARM_REPEATS = new Set(["once", "daily", "weekly", "yearly"]);
const pad2 = n => String(n).padStart(2, "0");
const localDateKey = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const localTimeKey = d => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const validAlarmTime = t => {
  if (!/^\d{2}:\d{2}$/.test(t)) return false;
  const [h, m] = t.split(":").map(Number);
  return h >= 0 && h < 24 && m >= 0 && m < 60;
};
function cleanAlarms(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 120).map((a, i) => {
    const time = String(a?.time || "");
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(a?.date || "")) ? String(a.date) : "";
    return {
      id: String(a?.id || `${Date.now()}-${i}`).slice(0, 60),
      title: (String(a?.title || "").trim() || "یادآور").slice(0, 120),
      time: validAlarmTime(time) ? time : "08:00",
      date,
      repeat: ALARM_REPEATS.has(a?.repeat) ? a.repeat : "once",
      enabled: a?.enabled !== false
    };
  });
}
function alarmMatches(a, now) {
  if (a.repeat === "once") return a.date === localDateKey(now);
  if (a.repeat === "daily") return true;
  if (!a.date) return false;
  const d = new Date(a.date + "T00:00:00");
  if (isNaN(d.getTime())) return false;
  if (a.repeat === "weekly") return d.getDay() === now.getDay();
  if (a.repeat === "yearly") return d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return false;
}
const firedAlarmKeys = new Set();
async function checkAlarms() {
  try {
    const alarms = cleanAlarms(await readJSON(alarmsFile(), []));
    if (!alarms.length) return;
    const now = new Date();
    const time = localTimeKey(now), today = localDateKey(now);
    let changed = false;
    for (const a of alarms) {
      if (!a.enabled || a.time !== time || !alarmMatches(a, now)) continue;
      const key = `${a.id}|${today}T${time}`;
      if (firedAlarmKeys.has(key)) continue;
      firedAlarmKeys.add(key);
      try {
        if (Notification.isSupported()) new Notification({ title: "یادآور: " + a.title, body: "ساعت " + a.time + " — گزارش نظارت روزانه" }).show();
      } catch { /* notification unavailable */ }
      if (a.repeat === "once") { a.enabled = false; changed = true; }
    }
    if (changed) await fsp.writeFile(alarmsFile(), JSON.stringify(alarms));
  } catch (e) { console.log("alarm check skipped:", e.message); }
}

/* اگر هنوز هیچ نسخه‌ای کش نشده، نسخه داخل نصاب به‌عنوان پشتیبان کپی می‌شود؛
   اکسل‌های دادهٔ اولیهٔ طرح‌ها فقط تا پیش از نخستین بارگذاری از نصاب کپی می‌شوند و پس از آن
   از کش (که روی شبکه سرو می‌شود) حذف می‌مانند؛ همهٔ داده‌های آی بی کراد روی کامپیوتر نگه داشته می‌شود */
async function ensureCache() {
  const dir = cacheDir();
  const bundled = path.join(process.resourcesPath || __dirname, "site");
  const seeded = await readIbSeedFlag();
  await fsp.mkdir(dir, { recursive: true });
  if (seeded) {
    for (const f of ["ibcrowd-internal.xlsx", "ibcrowd-site.xlsx"]) {
      try { await fsp.rm(path.join(dir, f), { force: true }); } catch { /* فایلی نبود */ }
    }
  }
  if (!fs.existsSync(bundled)) return;
  const hasApp = fs.existsSync(path.join(dir, "index.html"));
  for (const f of fs.readdirSync(bundled)) {
    const dst = path.join(dir, f);
    /* اکسل دادهٔ اولیه هرگز از وب نمی‌آید؛ فقط بار اول از خود نصاب کپی می‌شود */
    if (/\.xlsx$/i.test(f)) {
      if (!seeded && !fs.existsSync(dst)) await fsp.copyFile(path.join(bundled, f), dst);
      continue;
    }
    if (hasApp) continue;
    await fsp.copyFile(path.join(bundled, f), dst);
  }
}

async function updateFromWeb() {
  const res = await net.fetch(SOURCE + "manifest.json?t=" + Date.now(), { cache: "no-store" });
  if (!res.ok) throw new Error("manifest HTTP " + res.status);
  const manifest = await res.json();
  if (!manifest || !manifest.files || !manifest.files.app || !manifest.files.gate) throw new Error("manifest shape");
  const dir = cacheDir();
  const current = await readJSON(path.join(dir, "manifest.json"), null);
  if (current && current.files && current.files.app === manifest.files.app && current.files.gate === manifest.files.gate) return false;
  /* اکسل‌های دادهٔ اولیه دیگر از سرور گرفته نمی‌شوند؛ دادهٔ آی بی کراد روی خود کامپیوتر است */
  for (const f of ["index.html", manifest.files.gate, manifest.files.app, manifest.files.icon, manifest.files.touchIcon, manifest.files.font].filter(Boolean)) {
    const r = await net.fetch(SOURCE + f + "?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error(f + " HTTP " + r.status);
    await fsp.writeFile(path.join(dir, f), Buffer.from(await r.arrayBuffer()));
  }
  if (await readIbSeedFlag()) {
    for (const f of ["ibcrowd-internal.xlsx", "ibcrowd-site.xlsx"]) {
      try { await fsp.rm(path.join(dir, f), { force: true }); } catch { /* فایلی نبود */ }
    }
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
  const startHidden = process.argv.includes("--tray");
  const win = new BrowserWindow({
    width: 1024, height: 690, minWidth: 880, minHeight: 600,
    autoHideMenuBar: true, backgroundColor: "#eef2f4",
    show: false,
    title: "گزارش نظارت روزانه",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true, nodeIntegration: false, sandbox: false,
      backgroundThrottling: false
    }
  });
  mainWindow = win;
  /* برنامه از ابتدا فول‌اسکرین (تمام‌صفحه) باز می‌شود */
  win.once("ready-to-show", () => {
    if (startHidden) return;
    try { win.maximize(); } catch { /* maximize unavailable */ }
    win.show();
  });
  /* بستن پنجره برنامه را نمی‌بندد؛ برنامه در کنار ساعت ویندوز می‌ماند */
  win.on("close", e => {
    if (app.isQuitting) return;
    e.preventDefault();
    win.hide();
    try {
      if (tray && !win.trayNoteShown) {
        win.trayNoteShown = true;
        tray.displayBalloon({
          title: "گزارش نظارت روزانه",
          content: "برنامه در کنار ساعت ویندوز در حال اجراست؛ با کلیک روی آیکن آن تقویم و یادآورها باز می‌شود."
        });
      }
    } catch { /* balloon unavailable */ }
  });
  if (hasApp) await win.loadURL("report://app/index.html");
  else await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(offlineHtml()));
  return win;
}

app.whenReady().then(async () => {
  if (!gotSingleInstance) return;
  app.setAppUserModelId("ir.128y.report.desktop");
  Menu.setApplicationMenu(null);
  protocol.handle("report", req => {
    const { pathname } = new URL(req.url);
    const rel = decodeURIComponent(pathname).replace(/^\/+/, "") || "index.html";
    let file = path.resolve(cacheDir(), rel);
    if (!file.startsWith(cacheDir() + path.sep)) return new Response("forbidden", { status: 403 });
    if (!fs.existsSync(file) && bundledSeedFile(rel)) file = bundledSeedFile(rel);
    if (!fs.existsSync(file)) return new Response("not found", { status: 404 });
    /* بدون این سربرگ‌ها، پنجره نسخهٔ کهنهٔ کش‌شدهٔ index.html را پس از به‌روزرسانی نشان می‌دهد */
    return new Response(new Uint8Array(fs.readFileSync(file)), {
      headers: { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" }
    });
  });

  /* آرشیو گزارش‌ها: در پوشه داده خود نرم‌افزار (AppData) نگه‌داری می‌شود؛ فقط اضافه می‌شود و حذف ندارد */
  ipcMain.handle("archive:list", async () => (await readJSON(archiveFile(), { items: [] })).items || []);
  ipcMain.handle("app:version", () => app.getVersion());
  ipcMain.handle("autostart:get", async () => Object.assign({ enabled: await readAutostartPref(), supported: app.isPackaged }, readAutostartState()));
  ipcMain.handle("autostart:set", async (e, on) => {
    const enabled = Boolean(on);
    try { await fsp.writeFile(autostartPrefFile(), JSON.stringify({ enabled, at: new Date().toISOString() })); } catch { /* نادیده گرفته می‌شود */ }
    try { app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath, args: enabled ? ["--tray"] : [] }); } catch (err) { console.log("autostart set skipped:", err && err.message); }
    return Object.assign({ enabled }, readAutostartState());
  });
  ipcMain.handle("update:install", () => {
    try { if (shellUpdater) shellUpdater.quitAndInstall(); } catch { /* بستن دستی هم نصب می‌کند */ }
  });
  /* درخواست به سرویس‌های آی‌بی‌شاپ برای «تغییر رمز مشتری»: از خود برنامه فرستاده می‌شود تا محدودیت CORS مرورگر پیش نیاید.
     همان تابع برای سیستم‌های شبکهٔ شعبه هم از مسیر /api/ibshop استفاده می‌شود. */
  const ibshopRelay = async req => {
    try {
      const url = String(req?.url || "");
      if (!/^https:\/\/services\.ibshop\.ir\//.test(url)) return { ok: false, message: "نشانی درخواست مجاز نیست." };
      const method = String(req?.method || "GET").toUpperCase();
      if (!["GET", "POST", "PUT"].includes(method)) return { ok: false, message: "روش درخواست مجاز نیست." };
      const headers = {};
      for (const [k, v] of Object.entries(req?.headers || {})) {
        if (/^[A-Za-z-]{1,40}$/.test(k) && typeof v === "string") headers[k] = v.slice(0, 300);
      }
      const body = req && req.body != null ? JSON.stringify(req.body) : undefined;
      if (body) headers["content-type"] = "application/json";
      const r = await net.fetch(url, { method, headers, body });
      const text = await r.text();
      return { ok: true, status: r.status, text };
    } catch (err) {
      return { ok: false, message: String(err && err.message ? err.message : err) };
    }
  };
  ipcMain.handle("ibshop:request", async (e, req) => ibshopRelay(req));
  /* یادداشت‌های پیگیری مغایرت‌ها: روی رایانهٔ اصلی شعبه نگه داشته می‌شود و از شبکه به همهٔ سیستم‌ها داده می‌شود.
     یادداشت پاک‌شده به‌صورت رشتهٔ خالی می‌ماند تا پاک شدنش روی سیستم‌های دیگر هم اعمال شود. */
  const notesFile = () => path.join(app.getPath("userData"), "disc-notes.json");
  const noteText = t => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 280);
  const readDiscNotes = async () => {
    const raw = await readJSON(notesFile(), {});
    const out = {};
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      for (const [k, v] of Object.entries(raw)) {
        if (typeof k === "string" && k && k.length <= 400 && typeof v === "string") out[k] = noteText(v);
      }
    }
    return out;
  };
  const setDiscNote = async (key, text) => {
    const k = String(key ?? "").trim().slice(0, 400);
    if (!k) return { ok: false };
    const map = await readDiscNotes();
    map[k] = noteText(text);
    await fsp.writeFile(notesFile(), JSON.stringify(map));
    return { ok: true, notes: map };
  };
  ipcMain.handle("notes:get", async () => readDiscNotes());
  ipcMain.handle("notes:set", async (e, key, text) => setDiscNote(key, text));
  /* آی بی کراد (طرح‌ها، سرمایه‌گذاران، مشتریان در انتظار) روی همین کامپیوتر (رایانهٔ اصلی شعبه) نگه داشته می‌شود
     و از شبکه به سایر سیستم‌های شعبه هم داده می‌شود؛ هیچ داده‌ای به اینترنت نمی‌رود */
  const ibPlansFile = () => path.join(app.getPath("userData"), "ibcrowd-plans.json");
  const cleanIbList = list => (Array.isArray(list) ? list : []).filter(p => p && typeof p === "object").slice(0, 5000);
  const readIbPlans = async () => {
    const raw = await readJSON(ibPlansFile(), { plans: [], waiting: [], investors: [] });
    const plans = Array.isArray(raw) ? raw : (raw && raw.plans);
    const waiting = raw && !Array.isArray(raw) && Array.isArray(raw.waiting) ? raw.waiting : [];
    const investors = raw && !Array.isArray(raw) && Array.isArray(raw.investors) ? raw.investors : [];
    return { plans: cleanIbList(plans), waiting: cleanIbList(waiting), investors: cleanIbList(investors) };
  };
  const writeIbPlans = async body => {
    const prev = await readIbPlans();
    const plans = cleanIbList(Array.isArray(body) ? body : (body && body.plans));
    const waiting = body && !Array.isArray(body) && Array.isArray(body.waiting) ? cleanIbList(body.waiting) : prev.waiting;
    const investors = body && !Array.isArray(body) && Array.isArray(body.investors) && body.investors.length ? cleanIbList(body.investors) : prev.investors;
    await fsp.writeFile(ibPlansFile(), JSON.stringify({ plans, waiting, investors }));
    return { plans, waiting, investors };
  };
  ipcMain.handle("ibcrowd:plans-get", async () => readIbPlans());
  ipcMain.handle("ibcrowd:plans-set", async (e, body) => {
    const saved = await writeIbPlans(body);
    return { ok: true, count: saved.plans.length, waiting: saved.waiting.length, investors: saved.investors.length };
  });
  /* پرچم «دادهٔ اولیه یک‌بار خوانده شد»: از آن پس فایل‌های اکسل اولیه از کش حذف می‌مانند و دیگر روی شبکه سرو نمی‌شوند */
  ipcMain.handle("ibcrowd:seed-done", async () => {
    try {
      await fsp.writeFile(ibSeedFile(), JSON.stringify({ seeded: true, at: new Date().toISOString() }));
      for (const f of ["ibcrowd-internal.xlsx", "ibcrowd-site.xlsx"]) {
        try { await fsp.rm(path.join(cacheDir(), f), { force: true }); } catch { /* فایلی نبود */ }
      }
      return true;
    } catch { return false; }
  });

  /* تنظیمات: پوشه ذخیره گزارش‌ها روی دیسک کاربر (ساختار: گزارشات روزانه/شعبه/سال/ماه/روز/ساعت و شماره گزارش) */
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
  /* نرخ سود صندوق‌ها: روی رایانهٔ اصلی شعبه نگه داشته می‌شود و از نشانی شبکه به بقیه هم داده می‌شود */
  const cleanFundRates = input => {
    const out = {};
    if (input && typeof input === "object") {
      for (const k of ["ganjineh", "tadavom", "edbi", "padash", "crowd"]) {
        const v = Number(input[k]);
        if (Number.isFinite(v) && v > 0 && v <= 200) out[k] = v;
      }
    }
    return out;
  };
  const saveFundRates = async rates => {
    const s = await readSettings();
    s.fundRates = cleanFundRates(rates);
    await fsp.writeFile(settingsFile(), JSON.stringify(s, null, 2));
    return s.fundRates;
  };
  ipcMain.handle("settings:get-fund-rates", async () => ({ rates: cleanFundRates((await readSettings()).fundRates) }));
  ipcMain.handle("settings:set-fund-rates", async (e, rates) => ({ ok: true, rates: await saveFundRates(rates) }));

  /* تبدیل کارت به حساب/شبا و حساب به شبا — آداپتور سندباکس فینوتک (استاندارد سرویس‌بان) */
  const FIN_BASE = "https://sandboxapi.finnotech.ir";
  const FIN_TIMEOUT = 10000;
  const FIN_OPS = {
    "card-to-iban": { path: "/facility/v2/clients/{clientId}/cardToIban", scope: "facility:card-to-iban:get", params: i => ({ cardNumber: i.card }) },
    "account-to-iban": { path: "/facility/v2/clients/{clientId}/depositToIban", scope: "facility:cc-deposit-iban:get", params: i => ({ deposit: i.account, bank: i.bank }) }
  };
  const FIN_ACCOUNT_STATUS = {
    "01": "حساب بسته شده است", "02": "حساب فعال است", "03": "حساب مسدود با قابلیت واریز",
    "04": "حساب مسدود بدون قابلیت واریز", "05": "حساب راکد است", "06": "خطا در پاسخ‌دهی سامانه شبا",
    "07": "خطای نامشخص سامانه شبا", "08": "متقاضی فاقد حساب است"
  };
  const luhnOk = n => {
    const s = String(n || "").replace(/\D/g, "");
    if (s.length !== 16) return false;
    let sum = 0;
    for (let i = 0; i < 16; i++) {
      let d = Number(s[i]);
      if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; }
      sum += d;
    }
    return sum % 10 === 0;
  };
  const finTokenCache = new Map();
  const finToken = async (cred, scope) => {
    const cached = finTokenCache.get(scope);
    if (cached && cached.expiresAt > Date.now() + 60000) return cached.token;
    const basic = Buffer.from(cred.clientId + ":" + cred.clientSecret).toString("base64");
    const r = await net.fetch(FIN_BASE + "/dev/v2/oauth2/token", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Basic " + basic },
      body: JSON.stringify({ nid: cred.nid, grant_type: "client_credentials", scopes: scope }),
      signal: AbortSignal.timeout(FIN_TIMEOUT)
    });
    const p = await r.json().catch(() => ({}));
    const value = p && p.result && p.result.value;
    const lifeTime = p && p.result && p.result.lifeTime;
    if (!value) throw new Error((p && p.error && p.error.message) || "گرفتن توکن فینوتک ناموفق بود.");
    finTokenCache.set(scope, { token: value, expiresAt: Date.now() + (Number(lifeTime) || 600000) });
    return value;
  };
  const finCall = async (serviceId, input) => {
    const s = await readSettings();
    const cred = {
      clientId: s.finClientId || process.env.FINOTECH_CLIENT_ID || "",
      clientSecret: s.finClientSecret || process.env.FINOTECH_CLIENT_SECRET || "",
      nid: s.finNid || process.env.FINOTECH_NID || ""
    };
    if (!cred.clientId || !cred.clientSecret || !cred.nid) {
      return { success: false, code: "fin-not-configured", message: "کلیدهای فینوتک سندباکس در «تنظیمات» وارد نشده‌اند. از console.finnotech.ir (رایگان) شناسه و رمز کلاینت و کد ملی را بگیرید و در تنظیمات ذخیره کنید." };
    }
    const op = FIN_OPS[serviceId];
    if (!op) return { success: false, code: "unknown-service", message: "سرویس ناشناخته." };
    if (serviceId === "card-to-iban" && !luhnOk(input.card)) return { success: false, code: "invalid-card", message: "شماره کارت نامعتبر است (۱۶ رقم با رقم کنترل درست)." };
    if (serviceId === "account-to-iban" && !/^\d{10,20}$/.test(String(input.account || ""))) return { success: false, code: "invalid-account", message: "شماره حساب نامعتبر است (۱۰ تا ۲۰ رقم، بدون خط تیره)." };
    const p = op.path.replace("{clientId}", encodeURIComponent(cred.clientId));
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(op.params(input))) if (v !== undefined && v !== null && String(v).trim() !== "") q.set(k, String(v));
    const trackId = "kb-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
    try {
      const token = await finToken(cred, op.scope);
      const r = await net.fetch(FIN_BASE + p + "?" + q.toString() + "&trackId=" + trackId, {
        headers: { authorization: "Bearer " + token },
        signal: AbortSignal.timeout(FIN_TIMEOUT)
      });
      const payload = await r.json().catch(() => ({}));
      const ok = String((payload && payload.responseCode) || "").slice(-5) === "00000";
      if (ok) {
        const data = Object.assign({}, (payload && payload.result) || {});
        const st = data.depositStatus || data.status;
        if (st && FIN_ACCOUNT_STATUS[String(st)]) data.depositStatusMeaning = FIN_ACCOUNT_STATUS[String(st)];
        return { success: true, data };
      }
      const err = (payload && payload.error) || {};
      return { success: false, code: err.code || "finnotech-error", message: err.message || "خطای فینوتک (responseCode: " + ((payload && payload.responseCode) || "؟") + ")" };
    } catch (e) {
      return { success: false, code: "finnotech-unreachable", message: "دسترسی به فینوتک ممکن نشد: " + (e && e.message ? e.message : e) };
    }
  };
  ipcMain.handle("convert:card-to-iban", (e, card) => finCall("card-to-iban", { card }));
  ipcMain.handle("convert:account-to-iban", (e, account, bank) => finCall("account-to-iban", { account, bank }));

  /* دستیار هوشمند آموزش — پیش‌فرض: سرویس متن‌آزاد رایگان (بدون کلید)؛ در صورت درج کلید Gemini از آن استفاده می‌شود */
  const AI_SYSTEM = "تو «دستیار آموزشی شعب iBshop» هستی و با کارشناس شعبه گفتگوی فارسی و مودبانه داری. " +
    "پاسخ را فقط بر اساس «دانش مرتبط جزوه» که همراه سؤال می‌آید بده؛ اگر پاسخ در آن نبود صادقانه بگو این مورد در جزوه تو نیست و پیشنهاد بده از واحد امور شعب استعلام شود. " +
    "از ساخت‌سازی مطلقاً پرهیز کن؛ مبالغ، سقف‌ها، ساعت‌ها و نام صندوق‌ها را دقیق و بدون تغییر نقل کن. پاسخ کوتاه و اجرایی باشد (چند سطر، در صورت نیاز فهرست).";
  const aiBuildMessages = payload => {
    const history = Array.isArray(payload?.history) ? payload.history.slice(-6)
      .map(m => ({ role: m.role === "user" ? "user" : "assistant", content: String(m.text || "").slice(0, 1500) }))
      .filter(m => m.content) : [];
    const contextText = (Array.isArray(payload?.context) ? payload.context : [])
      .map(c => "س: " + String(c.q || "") + "\nج: " + String(c.a || "")).join("\n\n");
    const question = String(payload?.question || "").slice(0, 500);
    return { history, contextText, question };
  };
  const aiCache = new Map();
  const GH_AI_REPO = "128yahyapour-byte/excel-analysis";
  /* کانال واسط گیت‌هاب: سؤال به‌صورت Issue در مخزن خصوصی می‌رود، workflow پاسخ LLM را کامنت می‌کند و اینجا خوانده می‌شود */
  const githubRelay = async payload => {
    const s = await readSettings();
    const token = s.githubToken || process.env.GH_AI_TOKEN || "";
    if (!token) return { success: false, code: "relay-off", message: "" };
    const gh = async (path, method = "POST", body = null) => {
      const r = await net.fetch("https://api.github.com" + path, {
        method,
        headers: { authorization: "Bearer " + token, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "ibshop-report-desktop" },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000)
      });
      let j = null; try { j = await r.json(); } catch { j = null; }
      if (!r.ok) throw new Error("GitHub (HTTP " + r.status + (j && j.message ? ": " + j.message : "") + ")");
      return j;
    };
    const relayBlock = "```ai-relay\n" + JSON.stringify({ question: String(payload?.question || ""), context: payload?.context || [], history: payload?.history || [] }) + "\n```";
    const issue = await gh("/repos/" + GH_AI_REPO + "/issues", "POST", { title: "دستیار: " + String(payload?.question || "").slice(0, 80), body: relayBlock });
    if (!issue || !issue.number) throw new Error("ایجاد گفتگو در گیت‌هاب ناموفق بود.");
    const since = new Date(issue.created_at).getTime();
    for (let i = 0; i < 24; i++) {
      await new Promise(res => setTimeout(res, 2500));
      const comments = await gh("/repos/" + GH_AI_REPO + "/issues/" + issue.number + "/comments", "GET");
      const ans = (Array.isArray(comments) ? comments : []).find(c => new Date(c.created_at).getTime() >= since && String((c.user && c.user.login) || "").includes("actions"));
      if (ans) return { success: true, text: String(ans.body || "").trim() };
    }
    throw new Error("پاسخ از کانال گیت‌هاب دیر آمد.");
  };
  const pollinationsCall = async payload => {
    const { history, contextText, question } = aiBuildMessages(payload);
    const sys = AI_SYSTEM + "\n\nدانش مرتبط جزوه:\n" + (contextText || "—");
    const messages = [{ role: "system", content: sys }].concat(history, [{ role: "user", content: question }]);
    const attempt = async (url, opts) => {
      try {
        const r = await net.fetch(url, opts);
        const text = (await r.text()).trim();
        return r.ok && text && text.length < 4000 && !/^</.test(text) ? { success: true, text } : { success: false, code: "ai-empty" };
      } catch (e) {
        return { success: false, code: "ai-unreachable", message: "اتصال به سرویس آزاد ممکن نشد: " + (e && e.message ? e.message : e) };
      }
    };
    for (const model of ["openai", "mistral"]) {
      const post = await attempt("https://text.pollinations.ai/", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ model, messages, referrer: "gozareshgiri" }),
        signal: AbortSignal.timeout(18000)
      });
      if (post.success) return post;
      const prompt = sys + "\n\n" + history.map(h => (h.role === "user" ? "کاربر: " : "دستیار: ") + h.content).join("\n") + "\n\nکاربر: " + question + "\nدستیار:";
      const get = await attempt("https://text.pollinations.ai/" + encodeURIComponent(prompt.slice(0, 3500)) + "?model=" + model + "&referrer=gozareshgiri", { signal: AbortSignal.timeout(18000) });
      if (get.success) return get;
    }
    return { success: false, code: "ai-unreachable", message: "سرویس آزاد پاسخ نداد؛ زنجیرهٔ پشتیبان هم پاسخ معتبری برنگرداند." };
  };
  /* مدل‌های رایگان گیت‌هاب (GitHub Models): همان توکن گیت‌هاب، بدون هزینه، از ایران مستقیم وصل می‌شود */
  const githubModels = async payload => {
    const s = await readSettings();
    const token = s.githubToken || process.env.GH_AI_TOKEN || "";
    if (!token) return { success: false, code: "models-off", message: "" };
    const { history, contextText, question } = aiBuildMessages(payload);
    const messages = [{ role: "system", content: AI_SYSTEM + "\n\nدانش مرتبط جزوه:\n" + (contextText || "—") }].concat(history, [{ role: "user", content: question }]);
    for (const model of ["openai/gpt-4.1-mini", "meta/llama-3.3-70b-instruct"]) {
      try {
        const r = await net.fetch("https://models.github.ai/inference/chat/completions", {
          method: "POST",
          headers: { authorization: "Bearer " + token, "content-type": "application/json", "user-agent": "ibshop-report-desktop" },
          body: JSON.stringify({ model, messages, temperature: 0.3, max_tokens: 700 }),
          signal: AbortSignal.timeout(30000)
        });
        const p = await r.json().catch(() => ({}));
        const text = p && p.choices && p.choices[0] && p.choices[0].message && p.choices[0].message.content ? String(p.choices[0].message.content).trim() : "";
        if (r.ok && text) return { success: true, text };
        if (r.status === 401 || r.status === 403) return { success: false, code: "models-auth", message: "توکن گیت‌هاب مدل‌های رایگان را پوشش نمی‌دهد (Permissions → Models: Read را اضافه کنید)." };
      } catch { /* مدل بعدی */ }
    }
    return { success: false, code: "models-failed", message: "" };
  };
  const deepseekCall = async (payload, key) => {
    const { history, contextText, question } = aiBuildMessages(payload);
    const messages = [{ role: "system", content: AI_SYSTEM + "\n\nدانش مرتبط جزوه:\n" + (contextText || "—") }]
      .concat(history, [{ role: "user", content: question }]);
    try {
      const r = await net.fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + key },
        body: JSON.stringify({ model: "deepseek-chat", messages, temperature: 0.3, max_tokens: 800, stream: false }),
        signal: AbortSignal.timeout(40000)
      });
      const p = await r.json().catch(() => ({}));
      const text = p && p.choices && p.choices[0] && p.choices[0].message && p.choices[0].message.content ? String(p.choices[0].message.content).trim() : "";
      if (!text) return { success: false, code: "ai-empty", message: (p && p.error && p.error.message) || "پاسخی از دیپ‌سیک برگردانده نشد." };
      return { success: true, text };
    } catch (e) {
      return { success: false, code: "ai-unreachable", message: "دسترسی به دیپ‌سیک ممکن نشد: " + (e && e.message ? e.message : e) };
    }
  };
  /* وب‌سرویس FreeModel — همان استاندارد پروژهٔ وکیل خلیلی: freemodel.in/v1/chat/completions با Bearer */
  const FREEMODEL_BASE = "https://freemodel.in/v1";
  const FREEMODEL_MODEL = "deepseek-v4.1-flash-1017";
  /* کلید FreeModel: بدون هیچ فیلدی برای کاربر — از متغیر محیطی یا فایل «freemodel.key» خوانده می‌شود
     (پوشهٔ دادهٔ نرم‌افزار یا پوشهٔ Documents)؛ در هیچ فایل عمومی یا تنظیمات قابل‌مشاهده نمی‌نشیند */
  const fmKeyCandidates = async () => {
    const s = await readSettings();
    if (s.fmKey) return s.fmKey;
    if (process.env.FREEMODEL_API_KEY) return process.env.FREEMODEL_API_KEY;
    const files = [
      path.join(app.getPath("userData"), "freemodel.key"),
      path.join(app.getPath("documents"), "freemodel.key")
    ];
    for (const f of files) {
      try {
        const t = (await fsp.readFile(f, "utf8")).trim();
        if (t) return t;
      } catch { /* فایل نیست */ }
    }
    return "";
  };
  const freemodelCall = async (payload, key) => {
    const { history, contextText, question } = aiBuildMessages(payload);
    const messages = [{ role: "system", content: AI_SYSTEM + "\n\nدانش مرتبط جزوه:\n" + (contextText || "—") }]
      .concat(history, [{ role: "user", content: question }]);
    /* سرویس گاهی پاسخ خالی یا خیلی کوتاه می‌دهد؛ تا دو تلاش، و پاسخ کوتاه‌تر از ۴۰ نویسه مثل خطا رد می‌شود تا زنجیره به پشتیبان برسد */
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await net.fetch(FREEMODEL_BASE + "/chat/completions", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer " + key },
          body: JSON.stringify({ model: FREEMODEL_MODEL, messages, temperature: 0.3, max_tokens: 800 }),
          signal: AbortSignal.timeout(40000)
        });
        const p = await r.json().catch(() => ({}));
        const text = p && p.choices && p.choices[0] && p.choices[0].message && p.choices[0].message.content ? String(p.choices[0].message.content).trim() : "";
        if (r.ok && text.length >= 40) return { success: true, text };
        if (attempt === 1) {
          const err = (p && (p.error || p.message) && String((p.error && p.error.message) || p.message).slice(0, 200)) || "";
          return { success: false, code: "ai-empty", message: "FreeModel (HTTP " + r.status + ")" + (err ? ": " + err : " پاسخ معتبری برنگرداند.") };
        }
        await new Promise(res => setTimeout(res, 3000));
      } catch (e) {
        if (attempt === 1) return { success: false, code: "ai-unreachable", message: "دسترسی به FreeModel ممکن نشد: " + (e && e.message ? e.message : e) };
        await new Promise(res => setTimeout(res, 3000));
      }
    }
    return { success: false, code: "ai-empty", message: "FreeModel پاسخ معتبری برنگرداند." };
  };
  const aiCall = async payload => {
    const q = String(payload?.question || "").trim();
    const ck = q.toLowerCase();
    if (q && aiCache.has(ck)) {
      const c = aiCache.get(ck);
      aiCache.delete(ck); aiCache.set(ck, c);
      return { success: true, text: c };
    }
    const s = await readSettings();
    const fmKey = await fmKeyCandidates();
    const ghToken = s.githubToken || process.env.GH_AI_TOKEN || "";
    const key = s.deepseekKey || process.env.DEEPSEEK_API_KEY || "";
    const deadline = ms => new Promise(res => setTimeout(() => res({ success: false, code: "timeout", message: "" }), ms));
    /* زنجیرهٔ پاسخ‌دهی: FreeModel ← مدل‌های گیت‌هاب ← کانال واسط گیت‌هاب ← سرویس آزاد ← (اختیاری) دیپ‌سیک */
    let result = null;
    const stages = [];
    if (fmKey) stages.push([freemodelCall(payload, fmKey), 40000]);
    if (ghToken) stages.push([githubModels(payload), 25000], [githubRelay(payload), 45000]);
    stages.push([pollinationsCall(payload), 20000]);
    if (key) stages.push([deepseekCall(payload, key), 40000]);
    for (const [stage, limit] of stages) {
      result = await Promise.race([stage.catch(e => ({ success: false, code: "stage-failed", message: String((e && e.message) || e) })), deadline(limit)]);
      if (result && result.success) break;
    }
    if (result && result.success && q) {
      aiCache.set(ck, result.text);
      if (aiCache.size > 100) aiCache.delete(aiCache.keys().next().value);
    }
    return result || { success: false, message: "پاسخی دریافت نشد؛ دوباره تلاش کنید." };
  };
  ipcMain.handle("ai:chat", (e, payload) => aiCall(payload));
  /* وضعیت دستیار: کلید FreeModel از کدام مسیر خوانده شد — بدون هیچ فیلدی برای کاربر */
  ipcMain.handle("settings:get-ai", async () => {
    const s = await readSettings();
    let source = "none";
    if (s.fmKey) source = "settings";
    else if (process.env.FREEMODEL_API_KEY) source = "env";
    else {
      for (const [k, f] of [
        ["userdata", path.join(app.getPath("userData"), "freemodel.key")],
        ["documents", path.join(app.getPath("documents"), "freemodel.key")]
      ]) {
        try { const t = (await fsp.readFile(f, "utf8")).trim(); if (t) { source = k; break; } } catch { /* فایل نیست */ }
      }
    }
    const key = await fmKeyCandidates();
    return { saved: Boolean(key), mask: key ? key.slice(0, 6) + "…" : "", source };
  });
  ipcMain.handle("settings:set-fin", async (e, f) => {
    const s = await readSettings();
    await fsp.writeFile(settingsFile(), JSON.stringify(Object.assign(s, {
      finClientId: String(f?.clientId || "").trim(),
      finClientSecret: String(f?.clientSecret || "").trim(),
      finNid: String(f?.nid || "").trim()
    })));
    finTokenCache.clear();
    return true;
  });
  ipcMain.handle("settings:get-fin", async () => {
    const s = await readSettings();
    const envOk = process.env.FINOTECH_CLIENT_ID && process.env.FINOTECH_CLIENT_SECRET && process.env.FINOTECH_NID;
    return {
      saved: Boolean((s.finClientId && s.finClientSecret && s.finNid) || envOk),
      fromEnv: Boolean(envOk),
      clientIdMask: (s.finClientId || process.env.FINOTECH_CLIENT_ID || "") ? String(s.finClientId || process.env.FINOTECH_CLIENT_ID).slice(0, 4) + "…" : ""
    };
  });
  const safeName = s => String(s ?? "").replace(/[\\/:*?"<>|]/g, "-").replace(/\u200c/g, " ").trim() || "بدون نام";
  /* دسترسی شعبه: همان گزارش به‌صورت صفحه شبکه (LAN) سرو می‌شود تا در سایر سیستم‌های شعبه هم باز شود */
  const lan = { server: null, port: 0 };
  const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".woff2": "font/woff2" };
  const MIME_FILE = { ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".pdf": "application/pdf", ".csv": "text/csv" };
  const sendJson = (res, code, obj) => {
    try { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(obj)); } catch { /* پاسخ بسته شده */ }
  };
  const readBody = (req, limit) => new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", c => { raw += c; if (raw.length > limit) { reject(new Error("too-large")); try { req.destroy(); } catch { /* بسته شده */ } } });
    req.on("end", () => resolve(raw));
    req.on("error", reject);
  });

  /* ---------- گفت‌وگوی شعبه: پیام‌های گروهی و خصوصی روی رایانهٔ اصلی شعبه، با حضور آنلاین و اعلان ---------- */
  const chatPresence = new Map();
  const chatSseClients = new Set();
  let chatSseHeartbeat = null;
  const CHAT_MAX_MESSAGES = 2000;
  const CHAT_TEXT_LIMIT = 2000;
  const CHAT_TEMPLATE_LIMIT = 300;
  const CHAT_TEMPLATES_MAX = 50;
  const CHAT_DEFAULT_TEMPLATES = [
    { id: "t-default-1", text: "مشتری منتظر است" },
    { id: "t-default-2", text: "مغایرت پیگیری شد" },
    { id: "t-default-3", text: "لطفاً بررسی کنید" }
  ];
  let chatWriteChain = Promise.resolve();
  const cleanChatNid = v => {
    let d = String(v == null ? "" : v).replace(/[^0-9]/g, "").slice(0, 10);
    /* کد ملی ۱۰ رقمی است؛ اگر در دادهٔ قدیمی صفر اول افتاده باشد، برمی‌گردد */
    if (d.length === 9) d = "0" + d;
    return d;
  };
  const cleanChatName = v => (String(v == null ? "" : v).trim() || "کارشناس").slice(0, 60);
  /* پیام‌های آماده: متن تمیز و کوتاه، بدون تکراری، حداکثر ۵۰ مورد */
  const cleanChatTemplates = list => {
    const out = [];
    const seenId = new Set();
    const seenText = new Set();
    for (const item of (Array.isArray(list) ? list : [])) {
      const obj = item && typeof item === "object";
      const text = String(obj ? item.text : (item == null ? "" : item)).replace(/\s+/g, " ").trim().slice(0, CHAT_TEMPLATE_LIMIT);
      const key = text.replace(/\s+/g, " ").toLowerCase();
      if (!text || seenText.has(key)) continue;
      let id = obj ? String(item.id || "").trim().slice(0, 40) : "";
      if (!id || seenId.has(id)) id = "t-" + crypto.randomBytes(4).toString("hex");
      seenId.add(id);
      seenText.add(key);
      out.push({ id, text });
      if (out.length >= CHAT_TEMPLATES_MAX) break;
    }
    return out;
  };
  const readChat = async () => {
    const raw = await readJSON(chatFile(), { messages: [] });
    const messages = (Array.isArray(raw && raw.messages) ? raw.messages : [])
      .filter(m => m && typeof m === "object" && m.from && typeof m.text === "string")
      .map(m => {
        const fromNid = cleanChatNid(m.from.nid);
        const toNid = m.to === "all" ? "all" : (cleanChatNid(m.to) || "all");
        return Object.assign({}, m, {
          from: Object.assign({}, m.from, { nid: fromNid, name: cleanChatName(m.from.name) }),
          to: toNid,
          toName: String(m.toName || "").trim().slice(0, 60),
          replyTo: String(m.replyTo || "").trim().slice(0, 80)
        });
      });
    /* اگر فهرست پیام‌های آماده هنوز روی این رایانه نیست، پیش‌فرض‌های شعبه گذاشته می‌شود؛
       فهرست خالی ذخیره‌شده (که کاربر همه را حذف کرده) خالی می‌ماند */
    const templates = Array.isArray(raw && raw.templates)
      ? cleanChatTemplates(raw.templates)
      : cleanChatTemplates(CHAT_DEFAULT_TEMPLATES);
    return { messages, templates };
  };
  const writeChat = async data => {
    await fsp.mkdir(app.getPath("userData"), { recursive: true });
    await fsp.writeFile(chatFile(), JSON.stringify({
      messages: data.messages.slice(-CHAT_MAX_MESSAGES),
      templates: cleanChatTemplates(data.templates)
    }));
  };
  const mutateChat = fn => {
    const run = chatWriteChain.then(async () => {
      const data = await readChat();
      const out = await fn(data);
      await writeChat(data);
      return out;
    });
    chatWriteChain = run.catch(() => {});
    return run;
  };
  const touchChatPresence = (nid, name) => {
    const k = cleanChatNid(nid);
    if (!k) return;
    chatPresence.set(k, { nid: k, name: cleanChatName(name), lastSeen: Date.now() });
    if (chatPresence.size > 200) {
      for (const [key, p] of chatPresence) if (Date.now() - p.lastSeen > 60000) chatPresence.delete(key);
    }
  };
  const chatOnlineList = () => [...chatPresence.values()]
    .filter(p => Date.now() - p.lastSeen < 20000)
    .map(p => ({ nid: p.nid, name: p.name, lastSeen: p.lastSeen }));
  const chatVisibleTo = (m, nid) => Boolean(m) && (m.to === "all" || m.to === nid || (m.from && m.from.nid === nid));
  const chatPull = async info => {
    const me = cleanChatNid(info && info.nid);
    touchChatPresence(me, info && info.name);
    const data = await readChat();
    const visible = me ? data.messages.filter(m => chatVisibleTo(m, me)) : data.messages.filter(m => m.to === "all");
    return { ok: true, messages: visible.slice(-500), online: chatOnlineList(), templates: data.templates, serverTime: new Date().toISOString() };
  };
  /* ذخیرهٔ فهرست پیام‌های آماده روی رایانهٔ اصلی شعبه */
  const chatSetTemplates = body => {
    const list = Array.isArray(body) ? body : (body && Array.isArray(body.templates) ? body.templates : []);
    const clean = cleanChatTemplates(list);
    return mutateChat(data => {
      data.templates = clean;
      return { ok: true, templates: clean };
    }).then(out => {
      chatBroadcastTemplates();
      return out;
    }).catch(() => ({ ok: false, message: "ذخیرهٔ پیام‌های آماده ممکن نشد." }));
  };
  const chatSend = body => {
    const fromNid = cleanChatNid(body && body.from && body.from.nid);
    const fromName = cleanChatName(body && body.from && body.from.name);
    const text = String((body && body.text) || "").replace(/\r\n/g, "\n").trim().slice(0, CHAT_TEXT_LIMIT);
    const toRaw = String((body && body.to) || "all");
    const to = toRaw === "all" ? "all" : cleanChatNid(toRaw);
    const toName = to === "all" ? "" : String((body && body.toName) || "").trim().slice(0, 60);
    const replyTo = String((body && body.replyTo) || "").trim().slice(0, 80);
    if (!fromNid) return Promise.resolve({ ok: false, message: "کاربر واردشده مشخص نیست؛ ابتدا با کد ملی وارد شوید." });
    if (!text) return Promise.resolve({ ok: false, message: "متن پیام خالی است." });
    if (to !== "all" && !/^\d{10}$/.test(to)) return Promise.resolve({ ok: false, message: "گیرندهٔ پیام مشخص نیست." });
    touchChatPresence(fromNid, fromName);
    return mutateChat(data => {
      const msg = {
        id: "c-" + Date.now().toString(36) + "-" + crypto.randomBytes(4).toString("hex"),
        from: { nid: fromNid, name: fromName },
        to, toName, text, alert: Boolean(body && body.alert),
        replyTo: replyTo || "",
        at: new Date().toISOString()
      };
      data.messages.push(msg);
      return { ok: true, message: msg };
    }).then(out => {
      if (out && out.ok && out.message) chatBroadcastMessage(out.message);
      return out;
    }).catch(() => ({ ok: false, message: "ذخیرهٔ پیام ممکن نشد." }));
  };
  /* پیام تازه بی‌درنگ به همهٔ سیستم‌های شعبه و پنجرهٔ رایانهٔ اصلی فرستاده می‌شود (بدون معطل ماندن تا نوبت بعدی) */
  function chatBroadcastMessage(msg) {
    if (!msg) return;
    const payload = "data: " + JSON.stringify({ type: "message", message: msg }) + "\n\n";
    for (const client of [...chatSseClients]) {
      try {
        if (msg.to === "all" || msg.to === client.nid || (msg.from && msg.from.nid === client.nid)) client.res.write(payload);
      } catch { chatSseClients.delete(client); }
    }
    try {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("chat:changed", { reason: "message" });
    } catch { /* پنجره بسته است */ }
  }
  /* فهرست پیام‌های آمادهٔ تازه بی‌درنگ به سیستم‌های شبکه و پنجرهٔ رایانهٔ اصلی خبر داده می‌شود */
  function chatBroadcastTemplates() {
    const payload = "data: " + JSON.stringify({ type: "templates" }) + "\n\n";
    for (const client of [...chatSseClients]) {
      try { client.res.write(payload); } catch { chatSseClients.delete(client); }
    }
    try {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("chat:changed", { reason: "templates" });
    } catch { /* پنجره بسته است */ }
  }
  ipcMain.handle("chat:pull", async (e, info) => chatPull(info || {}));
  ipcMain.handle("chat:send", async (e, body) => chatSend(body || {}));
  ipcMain.handle("chat:templates-set", async (e, body) => chatSetTemplates(body || {}));
  ipcMain.handle("chat:notify", async (e, payload) => {
    try {
      if (!Notification.isSupported()) return false;
      const n = new Notification({
        title: String((payload && payload.title) || "پیام تازه").slice(0, 120),
        body: String((payload && payload.body) || "").slice(0, 300),
        /* صدای زنگ اعلان را خود برنامه در پنجره پخش می‌کند تا روی همهٔ سیستم‌ها یک صدا باشد */
        silent: true
      });
      n.on("click", () => { try { showMainWindow(); } catch { /* پنجره در دسترس نیست */ } });
      n.show();
      return true;
    } catch { return false; }
  });
  ipcMain.handle("chat:tray-unread", async (e, count) => {
    const n = Math.max(0, Number(count) || 0);
    try {
      if (tray) tray.setToolTip("گزارش نظارت روزانه iBshop" + (n > 0 ? " — " + n + " پیام تازه" : " — تقویم و یادآور"));
    } catch { /* سینی در دسترس نیست */ }
    return true;
  });
  function startLanServer() {
    const ports = [8089, 8090, 8091, 8092];
    const tryListen = i => {
      if (i >= ports.length) return;
      const srv = http.createServer((req, res) => {
        try {
          const u = new URL(req.url, "http://lan");
          const pathname = u.pathname;
          /* ---------- داده‌های مشترک شعبه: همهٔ سیستم‌های شبکه آرشیو، یادداشت‌ها و نرخ‌ها را از این سرور می‌گیرند ---------- */
          if (pathname === "/api/archive/list" && req.method === "GET") {
            archiveItems().then(items => sendJson(res, 200, { ok: true, items: items.map(it => compactArchiveItem(it, u.searchParams.get("xlsx") === "1")) }))
              .catch(() => sendJson(res, 500, { ok: false, items: [] }));
            return;
          }
          if (pathname === "/api/archive/item" && req.method === "GET") {
            const id = u.searchParams.get("id") || "";
            archiveItems().then(items => sendJson(res, 200, { ok: true, item: items.find(x => x && x.id === id) || null }))
              .catch(() => sendJson(res, 500, { ok: false, item: null }));
            return;
          }
          if (pathname === "/api/archive/export" && req.method === "GET") {
            const id = u.searchParams.get("id") || "", kind = u.searchParams.get("kind") || "";
            const pick = ARCHIVE_FIELDS[kind];
            archiveItems().then(items => {
              const item = items.find(x => x && x.id === id);
              if (!item || !pick) return sendJson(res, 404, { ok: false });
              const [defaultName, b64, ext] = pick(item);
              if (!b64) return sendJson(res, 404, { ok: false });
              sendJson(res, 200, { ok: true, name: String(defaultName || item.name || "file").replace(/[\\/:*?"<>|]/g, "-") + ext, mime: MIME_FILE[ext] || "application/octet-stream", b64 });
            }).catch(() => sendJson(res, 500, { ok: false }));
            return;
          }
          if (pathname === "/api/archive/save" && req.method === "POST") {
            readBody(req, 80 * 1024 * 1024).then(async raw => {
              await saveArchiveItem(JSON.parse(raw || "{}"));
              sendJson(res, 200, { ok: true });
            }).catch(() => { try { sendJson(res, 400, { ok: false }); } catch { /* پاسخ بسته شده */ } });
            return;
          }
          if (pathname === "/api/disc-notes") {
            if (req.method === "POST") {
              readBody(req, 262144).then(async raw => {
                const body = JSON.parse(raw || "{}");
                sendJson(res, 200, await setDiscNote(body && body.key, body && body.text));
              }).catch(() => { try { sendJson(res, 400, { ok: false }); } catch { /* پاسخ بسته شده */ } });
              return;
            }
            readDiscNotes().then(notes => sendJson(res, 200, { ok: true, notes })).catch(() => sendJson(res, 500, { ok: false, notes: {} }));
            return;
          }
          if (pathname === "/api/ibcrowd-plans") {
            if (req.method === "POST") {
              readBody(req, 8 * 1024 * 1024).then(async raw => {
                const body = JSON.parse(raw || "{}");
                const saved = await writeIbPlans(body);
                sendJson(res, 200, { ok: true, count: saved.plans.length, waiting: saved.waiting.length, investors: saved.investors.length });
              }).catch(() => { try { sendJson(res, 400, { ok: false }); } catch { /* پاسخ بسته شده */ } });
              return;
            }
            readIbPlans().then(d => sendJson(res, 200, { ok: true, plans: d.plans, waiting: d.waiting, investors: d.investors })).catch(() => sendJson(res, 500, { ok: false, plans: [], waiting: [], investors: [] }));
            return;
          }
          if (pathname === "/api/chat/stream" && req.method === "GET") {
            const streamNid = cleanChatNid(u.searchParams.get("nid"));
            const streamName = u.searchParams.get("name") || "";
            touchChatPresence(streamNid, streamName);
            res.writeHead(200, {
              "Content-Type": "text/event-stream; charset=utf-8",
              "Cache-Control": "no-store",
              "Connection": "keep-alive",
              "X-Accel-Buffering": "no"
            });
            res.write(": connected\n\n");
            const client = { res, nid: streamNid };
            chatSseClients.add(client);
            if (!chatSseHeartbeat) {
              chatSseHeartbeat = setInterval(() => {
                for (const c of [...chatSseClients]) {
                  try { c.res.write(": ping\n\n"); } catch { chatSseClients.delete(c); }
                }
              }, 20000);
              if (typeof chatSseHeartbeat.unref === "function") chatSseHeartbeat.unref();
            }
            req.on("close", () => { chatSseClients.delete(client); });
            return;
          }
          if (pathname === "/api/chat/templates") {
            if (req.method === "POST") {
              readBody(req, 65536).then(async raw => {
                const out = await chatSetTemplates(JSON.parse(raw || "{}"));
                sendJson(res, out.ok ? 200 : 400, out);
              }).catch(() => { try { sendJson(res, 400, { ok: false, message: "فهرست پیام‌های آماده نامعتبر است." }); } catch { /* پاسخ بسته شده */ } });
              return;
            }
            readChat().then(d => sendJson(res, 200, { ok: true, templates: d.templates }))
              .catch(() => sendJson(res, 500, { ok: false, templates: [] }));
            return;
          }
          if (pathname === "/api/chat") {
            if (req.method === "POST") {
              readBody(req, 65536).then(async raw => {
                const out = await chatSend(JSON.parse(raw || "{}"));
                sendJson(res, out.ok ? 200 : 400, out);
              }).catch(() => { try { sendJson(res, 400, { ok: false, message: "پیام نامعتبر است." }); } catch { /* پاسخ بسته شده */ } });
              return;
            }
            const chatNid = cleanChatNid(u.searchParams.get("nid"));
            const chatName = u.searchParams.get("name") || "";
            chatPull({ nid: chatNid, name: chatName })
              .then(out => sendJson(res, 200, out))
              .catch(() => sendJson(res, 500, { ok: false, messages: [], online: [] }));
            return;
          }
          /* API تبدیل و دستیار برای سایر سیستم‌های شعبه (همان مبدأ، بدون CORS) */
          if (pathname === "/api/fund-rates") {
            if (req.method === "POST") {
              let raw = "";
              req.on("data", c => { raw += c; if (raw.length > 65536) req.destroy(); });
              req.on("end", async () => {
                try {
                  const body = JSON.parse(raw || "{}");
                  const rates = await saveFundRates(body && body.rates);
                  res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
                  res.end(JSON.stringify({ ok: true, rates }));
                } catch {
                  try { res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify({ ok: false })); } catch { /* پاسخ بسته شده */ }
                }
              });
              return;
            }
            readSettings().then(s => {
              res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
              res.end(JSON.stringify({ rates: cleanFundRates(s && s.fundRates) }));
            }).catch(() => { try { res.writeHead(500); res.end(); } catch { /* پاسخ بسته شده */ } });
            return;
          }
          if (req.method === "POST" && pathname === "/api/ibshop") {
            /* تغییر رمز مشتری از سیستم‌های شبکهٔ شعبه: درخواست از رایانهٔ اصلی به سرویس‌های آی‌بی‌شاپ می‌رود */
            readBody(req, 262144).then(async raw => {
              const body = JSON.parse(raw || "{}");
              sendJson(res, 200, await ibshopRelay(body));
            }).catch(() => { try { sendJson(res, 400, { ok: false, message: "درخواست نامعتبر است." }); } catch { /* پاسخ بسته شده */ } });
            return;
          }
          if (req.method === "POST" && (pathname === "/api/card-to-iban" || pathname === "/api/account-to-iban" || pathname === "/api/ai-chat")) {
            let raw = "";
            req.on("data", c => { raw += c; if (raw.length > 262144) req.destroy(); });
            req.on("end", async () => {
              try {
                const body = JSON.parse(raw || "{}");
                const out = pathname === "/api/ai-chat"
                  ? await aiCall({ question: body.question, context: body.context, history: body.history })
                  : pathname === "/api/card-to-iban"
                    ? await finCall("card-to-iban", { card: body.card })
                    : await finCall("account-to-iban", { account: body.account, bank: body.bank });
                res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify(out));
              } catch (e) {
                res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify({ success: false, code: "bad-request", message: "درخواست نامعتبر است." }));
              }
            });
            return;
          }
          const rel = decodeURIComponent(pathname).replace(/^\/+/, "") || "index.html";
          let file = path.resolve(cacheDir(), rel);
          if (!file.startsWith(cacheDir() + path.sep)) { res.writeHead(403); res.end(); return; }
          if (!fs.existsSync(file) && bundledSeedFile(rel)) file = bundledSeedFile(rel);
          if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end("not found"); return; }
          /* پاسخ‌ها کش نشوند تا مرورگر رایانه‌های دیگر شعبه همیشه نسخهٔ تازه را بگیرد */
          res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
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
    const [year, month, day] = String(item?.day || "").split("/");
    if (!year || !month || !day) return;
    /* پوشهٔ روز هم میان ماه و ساعت ساخته می‌شود: سال ← ماه ← روز ← ساعت و شماره گزارش */
    const dayName = /^\d{1,2}$/.test(day) ? day.padStart(2, "0") : day;
    const dayDir = path.join(baseDir, "گزارشات روزانه", safeName(item?.branch), "سال " + safeName(year), "ماه " + safeName(month), "روز " + safeName(dayName));
    let n = 1;
    try { n = (await fsp.readdir(dayDir)).filter(x => /^گزارش /.test(x)).length + 1; } catch { /* پوشه روز هنوز ساخته نشده */ }
    const now = new Date();
    const dir = path.join(dayDir, "گزارش " + n + " - ساعت " + String(now.getHours()).padStart(2, "0") + "-" + String(now.getMinutes()).padStart(2, "0"));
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
  /* اعداد روزانهٔ گزارش (تعداد مغایرت، گردش، کارشناس و صندوق پرتکرار) برای فهرست بایگانی و روند ۳۰ روزه */
  const metricNum = v => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  const archiveMetrics = m => {
    if (!m || typeof m !== "object") return null;
    const out = {};
    for (const [k, v] of Object.entries(m)) {
      if (!/^[A-Za-z]{1,16}$/.test(k)) continue;
      out[k] = typeof v === "number" ? metricNum(v) : typeof v === "string" ? v.slice(0, 120) : null;
    }
    return Object.keys(out).length ? out : null;
  };
  /* ورودی‌های دستی همان گزارش (مبالغ واردشده، شمارش ثبت‌نام و روزهای گزارش) برای بازکردن دوبارهٔ گزارش
     از روی بستهٔ ذخیره‌شده؛ فقط همان شکل موردانتظار نگه داشته می‌شود */
  const archiveReport = r => {
    if (!r || typeof r !== "object") return null;
    const rows = list => (Array.isArray(list) ? list : []).filter(x => x && typeof x === "object").map(x => ({
      label: String(x.label || "").slice(0, 120),
      expected: metricNum(x.expected),
      entered: x.entered === null || x.entered === undefined ? null : metricNum(x.entered),
      ok: x.ok === null || x.ok === undefined ? null : Boolean(x.ok)
    }));
    const names = list => (Array.isArray(list) ? list : []).filter(x => typeof x === "string").map(x => x.slice(0, 120));
    return {
      recipient: String(r.recipient || "").slice(0, 120),
      manual: rows(r.manual), regManual: rows(r.regManual),
      sites: names(r.sites), branches: names(r.branches)
    };
  };
  async function archiveItems() {
    const data = await readJSON(archiveFile(), { items: [] });
    return Array.isArray(data.items) ? data.items : [];
  }
  /* برای فهرست شبکه، فایل‌های سنگین (PDF، اکسل و فایل‌های برنچ/CRM) فرستاده نمی‌شوند تا فهرست تند بیاید؛
     فقط وجود و نام آن‌ها می‌ماند و هنگام باز کردن یا دانلود کامل خوانده می‌شوند */
  const compactArchiveItem = (it, keepXlsx) => {
    const out = Object.assign({}, it);
    out.has = {
      xlsx: Boolean(it.xlsx), pdf: Boolean(it.pdf),
      branchFile: Boolean(it.branchFile && it.branchFile.b64), crmFile: Boolean(it.crmFile && it.crmFile.b64)
    };
    out.hasFiles = out.has.branchFile && out.has.crmFile;
    delete out.pdf;
    if (!keepXlsx) delete out.xlsx;
    if (out.branchFile) out.branchFile = { name: String(it.branchFile.name || "") };
    if (out.crmFile) out.crmFile = { name: String(it.crmFile.name || "") };
    return out;
  };
  async function saveArchiveItem(item) {
    const data = await readJSON(archiveFile(), { items: [] });
    data.items = data.items || [];
    data.items.unshift({
      id: crypto.randomUUID(), savedAt: new Date().toISOString(),
      name: String(item?.name || "گزارش"), branch: String(item?.branch || ""), day: String(item?.day || ""),
      recipient: String(item?.recipient || ""), issues: Number(item?.issues) || 0, xlsx: String(item?.xlsx || ""),
      pdf: String(item?.pdf || ""), branchFile: item?.branchFile || null, crmFile: item?.crmFile || null,
      metrics: archiveMetrics(item?.metrics), report: archiveReport(item?.report)
    });
    await fsp.writeFile(archiveFile(), JSON.stringify(data));
    try { await writeReportFiles(item); } catch (err) { console.log("structured save skipped:", err.message); }
    return true;
  }
  ipcMain.handle("archive:save", async (e, item) => saveArchiveItem(item));
  ipcMain.handle("archive:pdf", async e => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return null;
    const buf = await win.webContents.printToPDF({
      printBackground: true,
      landscape: true,
      pageSize: "A4",
      margins: { top: 0.47, bottom: 0.47, left: 0.47, right: 0.47 },
      preferCSSPageSize: false
    });
    return buf.toString("base64");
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

  ipcMain.handle("alarms:list", async () => cleanAlarms(await readJSON(alarmsFile(), [])));
  ipcMain.handle("alarms:set", async (e, list) => {
    const clean = cleanAlarms(list);
    await fsp.writeFile(alarmsFile(), JSON.stringify(clean));
    return clean;
  });
  ipcMain.handle("window:show-main", () => { showMainWindow(); return true; });
  ipcMain.handle("calendar:hide", () => {
    if (calendarWindow && !calendarWindow.isDestroyed()) calendarWindow.hide();
    return true;
  });

  await createWindow();
  startLanServer();
  setupTray();
  enableAutoStart();
  setupShellUpdate();
  setInterval(checkAlarms, 15000);
  checkAlarms();
  app.on("activate", () => { showMainWindow(); });
});
app.on("second-instance", () => { showMainWindow(); });
app.on("before-quit", () => { app.isQuitting = true; });
/* برنامه در کنار ساعت ویندوز می‌ماند؛ خروج فقط از منوی آیکن سینی انجام می‌شود */
app.on("window-all-closed", () => { /* keep running in the tray */ });
