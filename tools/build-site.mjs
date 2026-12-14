/* ساخت نسخه منتشرشده از index.html:
   ۱) markup گزارش و کد آن استخراج می‌شود و به‌صورت باندل (app.js) در می‌آید
   ۲) صفحه قفل رمز (index.html + gate.js) ساخته می‌شود
   ۳) هر دو فایل JS با javascript-obfuscator مبهم‌سازی می‌شوند
   Usage: node tools/build-site.mjs [outDir]   (پیش‌فرض: dist) */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

const outDir = process.argv[2] || "dist";
const hashOf = s => createHash("sha256").update(s).digest("hex").slice(0, 10);

const html = readFileSync("index.html", "utf8");
const bodyStart = html.indexOf("<body>") + "<body>".length;
const scriptStart = html.indexOf("<script>", bodyStart);
const scriptEnd = html.indexOf("</script>", scriptStart);
if (bodyStart < 6 || scriptStart < 0 || scriptEnd < 0) {
  throw new Error("بازهٔ markup یا اسکریپت در index.html پیدا نشد؛ ساختار فایل را بررسی کنید.");
}
const markup = html.slice(bodyStart, scriptStart).trim();
const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n");
let code = html.slice(scriptStart + "<script>".length, scriptEnd).replace(/^\s*"use strict";/, "");
if (!markup.includes('id="wizard"') || !code.includes("function reconcile") || !styles.includes(":focus-visible")) {
  throw new Error("markup یا کد یا استایل گزارش کامل استخراج نشد؛ ساختار index.html تغییر کرده است.");
}

/* این ابزار برای نمایشگر رایانه ساخته شده است؛ روی گوشی به‌جای فرم و گزارش، پیام «فقط کامپیوتر» نشان داده می‌شود */
const PHONE_CHECK = `(/Android(?!.*Tablet)|iPhone|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 520))`;
const PHONE_NOTICE_INNER =
  '<div class="mark" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></svg></div>' +
  '<h1>این سامانه فقط روی کامپیوتر باز می‌شود</h1>' +
  '<p>گزارش نظارت روزانه برای نمایشگر رایانه طراحی شده است و با گوشی موبایل در دسترس نیست. لطفاً از مرورگر رایانه استفاده کنید.</p>' +
  '<div class="foot">سامانه گزارش نظارت روزانه — 128Y</div>';
const PHONE_NOTICE_HTML = '<main class="card">' + PHONE_NOTICE_INNER + "</main>";

const appBundle = `"use strict";(()=>{document.title="تطبیق برنچ و CRM — گزارش روزانه";
if (${PHONE_CHECK}) { document.body.innerHTML = ${JSON.stringify(PHONE_NOTICE_HTML)}; return; }
/* بازنشانی سبک‌های صفحه قفل: بدون این، کارت ۳۸۰px و چینش وسط‌چین body روی گزارش می‌ماند */
document.body.innerHTML="<style>"+${JSON.stringify(
  "body{display:block;place-items:initial;padding:0;min-height:0;background:#eef2f4;}" +
  ".card{width:auto;text-align:start;}" +
  "input,select,textarea{letter-spacing:normal;}"
)}+"</style><style>"+${JSON.stringify(styles)}+"</style>"+${JSON.stringify(markup)};\n${code}\n})();\n`;

/* نام فایل‌ها بر پایه هش محتوا: کش مرورگر نسخه تازه را می‌گیرد و نام فایل، منطق را لو نمی‌دهد */
const appFile = "app." + hashOf(appBundle) + ".js";

/* قفل رمز: هش PBKDF2-SHA256 (۶۰۰٬۰۰۰ دور) از رمز دسترسی با نمک ثابت.
   رمز به‌صورت متن ساده در هیچ فایلی وجود ندارد؛ جایگزینی آن یعنی محاسبه دوباره هش. */
const gateJs = `"use strict";
(()=>{
  const APP_FILE = ${JSON.stringify(appFile)};
  const SALT = "3f9a7c15d2846b0e5a1f8c27b4d39e60";
  const EXPECTED = "84b8cffd7691f1c5f5421e1a9c1b1e37a969955a27613bf0f2fb69ebaccb7c42";
  const ITER = 600000;
  if (${PHONE_CHECK}) {
    document.getElementById("gateCard").innerHTML = ${JSON.stringify(PHONE_NOTICE_INNER)};
    document.title = "سامانه گزارش نظارت روزانه";
    return;
  }
  const form = document.getElementById("gateForm");
  const input = document.getElementById("gateCode");
  const button = document.getElementById("gateSubmit");
  const msg = document.getElementById("gateMsg");
  const bytes = hex => Uint8Array.from(hex.match(/../g), h => parseInt(h, 16));
  let attempts = 0, lockUntil = 0, busy = false;
  const equal = (a, b) => {
    let d = a.length ^ b.length;
    for (let i = 0; i < a.length && i < b.length; i++) d |= a[i] ^ b[i];
    return d === 0;
  };
  const derive = code =>
    crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"]).then(key =>
      crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: bytes(SALT), iterations: ITER }, key, 256)
    ).then(bits => new Uint8Array(bits));
  const setMsg = (text, ok) => {
    msg.textContent = text;
    msg.classList.toggle("err", !ok && !!text);
    msg.classList.toggle("ok", !!ok);
  };
  const submit = async () => {
    if (busy) return;
    const code = input.value.trim();
    if (!code) { setMsg("رمز دسترسی را وارد کنید."); input.focus(); return; }
    const now = Date.now();
    if (now < lockUntil) {
      setMsg("تلاش‌های ناموفق زیاد بوده؛ تا " + Math.ceil((lockUntil - now) / 1000) + " ثانیه دیگر دوباره تلاش کنید.");
      return;
    }
    busy = true;
    button.disabled = true;
    input.readOnly = true;
    setMsg("در حال بررسی…");
    try {
      const bits = await derive(code);
      if (equal(bits, bytes(EXPECTED))) {
        document.body.innerHTML = "";
        const s = document.createElement("script");
        s.src = APP_FILE;
        document.body.appendChild(s);
        return;
      }
      attempts++;
      if (attempts >= 5) {
        lockUntil = Date.now() + 30000;
        attempts = 0;
        setMsg("رمز نادرست است. برای ۳۰ ثانیه ورود موقتاً بسته شد.");
      } else {
        setMsg("رمز نادرست است. دوباره تلاش کنید.");
      }
      input.value = "";
      input.focus();
    } catch (e) {
      setMsg("بررسی رمز ممکن نشد؛ صفحه را در بستر امن دوباره باز کنید.");
    } finally {
      busy = false;
      button.disabled = false;
      input.readOnly = false;
    }
  };
  form.addEventListener("submit", e => { e.preventDefault(); submit(); });
  input.addEventListener("input", () => { if (input.value.length >= 6) submit(); });
  input.focus();
})();
`;

const gateFile = "gate." + hashOf(gateJs) + ".js";

const gatePage = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>ورود به سامانه گزارش</title>
<style>
  :root { color-scheme: light; --ink:#153642; --teal:#155f62; --gold:#cc8d28; }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100svh; display:grid; place-items:center; padding:20px;
    background:linear-gradient(160deg,#153642,#155f62 60%,#0e2a31); color:#eef6f3; font-family:Tahoma,Vazirmatn,sans-serif; }
  .card { width:min(380px,100%); background:#fff; color:var(--ink); border-radius:18px;
    padding:28px 24px 20px; box-shadow:0 18px 50px rgba(0,0,0,.35); text-align:center; }
  .mark { width:52px; height:52px; margin:0 auto 12px; border-radius:14px; background:#eef6f3; display:grid; place-items:center; color:var(--teal); }
  h1 { font-size:19px; margin:0 0 6px; }
  p { margin:0 0 16px; color:#4f626a; font-size:13.5px; line-height:1.9; }
  input { width:100%; text-align:center; font-size:22px; letter-spacing:.3em; border:1px solid #859ca4;
    border-radius:10px; padding:10px 8px; margin-bottom:10px; color:var(--ink); }
  input:focus-visible { outline:2px solid #ad6b0b; outline-offset:2px; }
  button { width:100%; min-height:46px; border:0; border-radius:10px; background:var(--teal); color:#fff; font:inherit; font-weight:700; cursor:pointer; }
  button:disabled { opacity:.6; cursor:default; }
  #gateMsg { min-height:20px; font-size:12.5px; margin-top:8px; }
  #gateMsg.err { color:#b3261e; }
  #gateMsg.ok { color:var(--teal); }
  .foot { margin-top:14px; font-size:11px; color:#7b8a91; }
</style>
</head>
<body>
<main class="card" id="gateCard">
  <div class="mark" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/></svg></div>
  <h1>سامانه گزارش نظارت روزانه</h1>
  <p>این صفحه محافظت‌شده است. برای مشاهده گزارش، رمز دسترسی خود را وارد کنید.</p>
  <form id="gateForm" novalidate>
    <input id="gateCode" type="password" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="••••••" aria-label="رمز دسترسی">
    <button id="gateSubmit" type="submit">ورود</button>
  </form>
  <div id="gateMsg" aria-live="polite"></div>
  <div class="foot">دسترسی محدود — 128Y</div>
</main>
<script src="${gateFile}" defer></script>
</body>
</html>
`;

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, appFile), appBundle);
writeFileSync(path.join(outDir, gateFile), gateJs);
writeFileSync(path.join(outDir, "index.html"), gatePage);

/* مستقیم با node اجرا می‌شود (اسپاون npx.cmd در ویندوز بدون shell ممنوع است) */
execFileSync(process.execPath, [require.resolve("javascript-obfuscator/bin/javascript-obfuscator"), appFile, gateFile, "--output", ".",
  "--compact", "true",
  "--control-flow-flattening", "true",
  "--control-flow-flattening-threshold", "0.7",
  "--identifier-names-generator", "hexadecimal",
  "--numbers-to-expressions", "true",
  "--self-defending", "true",
  "--split-strings", "true",
  "--split-strings-chunk-length", "8",
  "--string-array", "true",
  "--string-array-encoding", "rc4",
  "--string-array-rotate", "true",
  "--string-array-shuffle", "true",
  "--string-array-threshold", "1",
  "--unicode-escape-sequence", "true",
], { cwd: outDir, stdio: "inherit" });

/* manifest برای به‌روزرسانی خودکار پوسته دسکتاپ: نام فایل‌های هش‌دار همین نسخه */
const manifest = { generatedAt: new Date().toISOString(), files: { gate: gateFile, app: appFile } };
writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log("BUILT:", outDir);
