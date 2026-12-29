/* ساخت نسخه منتشرشده از index.html:
   ۱) markup گزارش و کد آن استخراج می‌شود و به‌صورت باندل (app.js) در می‌آید
   ۲) صفحهٔ ورودی (index.html) باندل را بدون قفل رمز باز می‌کند؛ رمز فقط در بخش تنظیمات خود برنامه است
   ۳) هر دو فایل JS با javascript-obfuscator مبهم‌سازی می‌شوند
   Usage: node tools/build-site.mjs [outDir]   (پیش‌فرض: dist) */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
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
/* بازنشانی سبک‌های پایه: بدون این، قالب صفحهٔ میزبان روی گزارش می‌ماند */
document.body.innerHTML="<style>"+${JSON.stringify(
  "body{display:block;place-items:initial;padding:0;min-height:0;background:#eef2f4;}" +
  ".card{width:auto;text-align:start;}" +
  "input,select,textarea{letter-spacing:normal;}"
)}+"</style><style>"+${JSON.stringify(styles)}+"</style>"+${JSON.stringify(markup)};\n${code}\n})();\n`;

/* نام فایل‌ها بر پایه هش محتوا: کش مرورگر نسخه تازه را می‌گیرد و نام فایل، منطق را لو نمی‌دهد */
const appFile = "app." + hashOf(appBundle) + ".js";

/* صفحهٔ ورودی: بدون قفل رمز؛ باندل برنامه را مستقیم باز می‌کند.
   رمز دسترسی فقط در بخش تنظیمات خود برنامه (index.html) پرسیده می‌شود.
   نشان برنامه (favicon و apple-touch-icon) و قلم وزیرمتن هم کنار صفحه منتشر می‌شوند. */
const ICONS = ["favicon.png", "apple-touch-icon.png", "vazirmatn.woff2"];
const fontFile = existsSync("vazirmatn.woff2") ? "vazirmatn.woff2" : "";
const fontPreload = fontFile
  ? `<link rel="preload" href="${fontFile}" as="font" type="font/woff2" crossorigin>\n`
  : "";
const iconLinks = [
  existsSync("favicon.png") ? '<link rel="icon" type="image/png" href="favicon.png">' : "",
  existsSync("apple-touch-icon.png") ? '<link rel="apple-touch-icon" href="apple-touch-icon.png">' : ""
].filter(Boolean).join("\n");
const iconFiles = {};
if (existsSync("favicon.png")) iconFiles.icon = "favicon.png";
if (existsSync("apple-touch-icon.png")) iconFiles.touchIcon = "apple-touch-icon.png";
if (fontFile) iconFiles.font = fontFile;
const indexPage = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="Cache-Control" content="no-store">
<meta name="theme-color" content="#0b4a3e">
<title>سامانه گزارش نظارت روزانه</title>
${fontPreload}${iconLinks ? iconLinks + "\n" : ""}</head>
<body>
<script src="${appFile}" defer></script>
</body>
</html>
`;

/* پوسته‌های دسکتاپ نصب‌شده فایل gate را هم از manifest می‌گیرند؛ این فایل فقط جایگزین خالی است */
const gateJs = `"use strict";(()=>{})();\n`;
const gateFile = "gate." + hashOf(gateJs) + ".js";

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, appFile), appBundle);
writeFileSync(path.join(outDir, gateFile), gateJs);
writeFileSync(path.join(outDir, "index.html"), indexPage);
for (const icon of ICONS) if (existsSync(icon)) copyFileSync(icon, path.join(outDir, icon));

/* دادهٔ اولیهٔ طرح‌های آی بی کراد: فقط خروجی سایت (دادهٔ عمومی فرصت‌های سرمایه‌گذاری) کنار صفحه منتشر می‌شود.
   اکسل داخلی دادهٔ سرمایه‌گذاران (شخصی) را ندارد و در نصاب پوسته می‌رود؛ هرگز روی سایت عمومی منتشر نشود. */
const dataFiles = {};
if (existsSync("ibcrowd-site.xlsx")) {
  copyFileSync("ibcrowd-site.xlsx", path.join(outDir, "ibcrowd-site.xlsx"));
  dataFiles.site = "ibcrowd-site.xlsx";
}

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
const manifest = { generatedAt: new Date().toISOString(), files: { gate: gateFile, app: appFile, ...iconFiles, ...dataFiles } };
writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log("BUILT:", outDir);
