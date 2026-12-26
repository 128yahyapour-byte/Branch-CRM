/* ساخت نسخه منتشرشده از index.html:
   ۱) markup گزارش و کد آن استخراج می‌شود و به‌صورت باندل (app.js) در می‌آید
   ۲) صفحه قفل رمز (index.html + gate.js) ساخته می‌شود
   ۳) هر دو فایل JS با javascript-obfuscator مبهم‌سازی می‌شوند
   Usage: node tools/build-site.mjs [outDir]   (پیش‌فرض: dist) */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

const outDir = process.argv[2] || "dist";
const hashOf = s => createHash("sha256").update(s).digest("hex").slice(0, 10);

/* پیاده‌سازی PBKDF2-HMAC-SHA256 در جاوااسکریپت خالص؛ منبع همین تابع به gate.js تزریق می‌شود
   تا صفحهٔ قفل روی بسترهای نامطمئن (http://IP شبکهٔ شعبه) که crypto.subtle ندارند هم کار کند */
function pbkdf2Sha256Factory() {
  const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  function sha256(data) {
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const l = data.length;
    const padded = new Uint8Array((((l + 9) >> 6) + 1) << 6);
    padded.set(data); padded[l] = 0x80;
    const dv = new DataView(padded.buffer);
    dv.setUint32(padded.length - 8, Math.floor(l * 8 / 4294967296));
    dv.setUint32(padded.length - 4, (l * 8) >>> 0);
    const w = new Int32Array(64);
    for (let off = 0; off < padded.length; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
      for (let i = 16; i < 64; i++) {
        const x = w[i - 15], y = w[i - 2];
        const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[i] + w[i]) | 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    const out = new Uint8Array(32), o = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) o.setUint32(i * 4, H[i] >>> 0);
    return out;
  }
  const cat = (a, b) => { const o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
  function hmac(key, msg) {
    let k = key.length > 64 ? sha256(key) : key;
    const ip = new Uint8Array(64), op = new Uint8Array(64);
    ip.fill(0x36); op.fill(0x5c);
    for (let i = 0; i < 64; i++) { ip[i] ^= k[i] || 0; op[i] ^= k[i] || 0; }
    return sha256(cat(op, sha256(cat(ip, msg))));
  }
  return function pbkdf2(pw, salt, iter, dkLen) {
    const blocks = Math.ceil(dkLen / 32);
    const out = new Uint8Array(blocks * 32);
    for (let b = 1; b <= blocks; b++) {
      const be = new Uint8Array(4);
      new DataView(be.buffer).setUint32(0, b);
      let u = hmac(pw, cat(salt, be));
      const acc = u.slice();
      for (let i = 1; i < iter; i++) { u = hmac(pw, u); for (let j = 0; j < 32; j++) acc[j] ^= u[j]; }
      out.set(acc, (b - 1) * 32);
    }
    return out.slice(0, dkLen);
  };
}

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
  /* در بسترهای نامطمئن (مثل http://IP روی شبکهٔ شعبه) WebCrypto در دسترس نیست؛
     همان PBKDF2 با پیاده‌سازی جاوااسکریپتی محاسبه می‌شود */
  const subtle = (window.crypto && window.crypto.subtle) || null;
  const pbkdf2 = ${pbkdf2Sha256Factory};
  let attempts = 0, lockUntil = 0, busy = false;
  const equal = (a, b) => {
    let d = a.length ^ b.length;
    for (let i = 0; i < a.length && i < b.length; i++) d |= a[i] ^ b[i];
    return d === 0;
  };
  const derive = async code => {
    const pw = new TextEncoder().encode(code), salt = bytes(SALT);
    if (subtle) {
      const key = await subtle.importKey("raw", pw, "PBKDF2", false, ["deriveBits"]);
      return new Uint8Array(await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITER }, key, 256));
    }
    await new Promise(r => setTimeout(r, 30)); /* پیام «در حال بررسی…» پیش از محاسبهٔ سنگین نمایش داده شود */
    return pbkdf2(pw, salt, ITER, 32);
  };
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
      setMsg("بررسی رمز ممکن نشد؛ دوباره تلاش کنید.");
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
/* دادهٔ عمومی صندوق‌ها همراه سایت منتشر می‌شود تا ماشین حساب صندوق‌ها در نسخهٔ قفل‌شده هم داده داشته باشد */
copyFileSync("fund-quotes.json", path.join(outDir, "fund-quotes.json"));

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
