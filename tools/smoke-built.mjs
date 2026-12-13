/* آزمون دودِ باندل ساخته‌شده: app.js مبهم‌شده در jsdom اجرا می‌شود تا مطمئن شویم
   مبهم‌سازی رابط گزارش را نشکسته است. Usage: node tools/smoke-built.mjs [outDir] */
import { readdirSync, readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dir = process.argv[2] || "dist";
const appFile = readdirSync(dir).find(f => f.startsWith("app."));
if (!appFile) { console.error("FAIL: built app bundle not found in", dir); process.exit(1); }
const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://report.local/",
  runScripts: "dangerously",
});
const el = dom.window.document.createElement("script");
el.textContent = readFileSync(`${dir}/${appFile}`, "utf8");
dom.window.document.body.appendChild(el);

const doc = dom.window.document;
const checks = [
  [!!doc.querySelector("#wizard"), "wizard markup built"],
  [!!doc.querySelector("#reportView"), "report view markup built"],
  [!!doc.querySelector("#paymentFields"), "payment fields markup built"],
  [doc.querySelector("style") !== null, "app styles injected"],
  [doc.title.includes("تطبیق برنچ و CRM"), "document title set"],
  [typeof dom.window.App === "object", "App exposed"],
];
let ok = true;
for (const [passed, name] of checks) {
  if (!passed) { console.error("FAIL:", name); ok = false; }
}
if (!ok) process.exit(1);
console.log("BUILT APP SMOKE TEST PASSED");

function path0(dir) { return dir; }
