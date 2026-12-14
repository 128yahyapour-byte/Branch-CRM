/* آزمون دودِ باندل‌های ساخته‌شده: app.js و gate.js مبهم‌شده در jsdom اجرا می‌شوند تا مطمئن شویم
   مبهم‌سازی و مسیر دسکتاپ (بدون لمس) رابط گزارش را نشکسته است. Usage: node tools/smoke-built.mjs [outDir] */
import { readdirSync, readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dir = process.argv[2] || "dist";
const appFile = readdirSync(dir).find(f => f.startsWith("app."));
const gateFile = readdirSync(dir).find(f => f.startsWith("gate."));
if (!appFile || !gateFile) { console.error("FAIL: built bundles not found in", dir); process.exit(1); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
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

/* صفحه قفل در jsdom: باید فرم را فعال کند و به submit واکنش نشان دهد */
const gdom = new JSDOM('<!doctype html><html><body><main class="card" id="gateCard"><form id="gateForm" novalidate><input id="gateCode"><button id="gateSubmit" type="submit">ورود</button></form><div id="gateMsg" aria-live="polite"></div></main></body></html>', {
  url: "https://report.local/",
  runScripts: "dangerously",
});
const gel = gdom.window.document.createElement("script");
gel.textContent = readFileSync(`${dir}/${gateFile}`, "utf8");
gdom.window.document.body.appendChild(gel);
const gdoc = gdom.window.document;
gdoc.getElementById("gateForm").dispatchEvent(new gdom.window.Event("submit", { cancelable: true, bubbles: true }));
await sleep(100);
checks.push(
  [!gdoc.querySelector("#gateCard").textContent.includes("فقط روی کامپیوتر"), "gate desktop path keeps the form"],
  [gdoc.getElementById("gateMsg").textContent.length > 0, "gate reacts to submit"],
);

let ok = true;
for (const [passed, name] of checks) {
  if (!passed) { console.error("FAIL:", name); ok = false; }
}
if (!ok) process.exit(1);
console.log("BUILT APP SMOKE TEST PASSED");