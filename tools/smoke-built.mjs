/* آزمون دودِ باندل‌های ساخته‌شده: app.js مبهم‌شده در jsdom اجرا می‌شود تا مطمئن شویم
   مبهم‌سازی و مسیر دسکتاپ (بدون لمس) رابط گزارش را نشکسته است. Usage: node tools/smoke-built.mjs [outDir] */
import { readdirSync, readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dir = process.argv[2] || "dist";
const appFile = readdirSync(dir).find(f => f.startsWith("app."));
const gateFile = readdirSync(dir).find(f => f.startsWith("gate."));
if (!appFile || !gateFile) { console.error("FAIL: built bundles not found in", dir); process.exit(1); }
const checks = [];

/* باندل برنامه در jsdom (maxTouchPoints=0، یعنی مسیر دسکتاپ) */
const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://report.local/",
  runScripts: "dangerously",
});
const el = dom.window.document.createElement("script");
el.textContent = readFileSync(`${dir}/${appFile}`, "utf8");
dom.window.document.body.appendChild(el);

const doc = dom.window.document;
checks.push(
  [!!doc.querySelector("#wizard"), "wizard markup built"],
  [!!doc.querySelector("#reportView"), "report view markup built"],
  [!!doc.querySelector("#paymentFields"), "payment fields markup built"],
  [doc.querySelector("style") !== null, "app styles injected"],
  [doc.querySelector("style").textContent.includes(".card{width:auto"), "gate page styles reset on report load"],
  [doc.title.includes("تطبیق برنچ و CRM"), "document title set"],
  [typeof dom.window.App === "object", "App exposed"],
);

/* صفحهٔ ورودی بدون قفل رمز: باید باندل برنامه را مستقیم صدا بزند */
const indexHtml = readFileSync(`${dir}/index.html`, "utf8");
checks.push(
  [indexHtml.includes(appFile), "index page loads the app bundle directly"],
  [!indexHtml.includes("gateCode") && !indexHtml.includes("gateForm"), "index page has no password gate"],
  [readFileSync(`${dir}/${gateFile}`, "utf8").length > 0, "gate stub is published for installed desktop shells"],
);

let ok = true;
for (const [passed, name] of checks) {
  if (!passed) { console.error("FAIL:", name); ok = false; }
}
if (!ok) process.exit(1);
console.log("BUILT APP SMOKE TEST PASSED");