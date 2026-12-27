/* تولید مناسبت‌ها و تعطیلات رسمی ایران برای تقویم دسکتاپ از داده‌های time.ir (holidayapi.ir)
   خروجی: desktop/occasions.js  —  Usage: node tools/fetch-occasions.mjs */
import { mkdirSync, writeFileSync } from "node:fs";

const YEARS = [1403, 1404, 1405, 1406, 1407];
const BASE = "https://holidayapi.ir/jalali/";
const CONCURRENCY = Number(process.env.CONCURRENCY || 16);
const WEEKDAYS = new Set(["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنج‌شنبه", "جمعه"]);

function keepEvent(e) {
  const d = String(e && e.description || "").trim();
  if (!d || d.startsWith("[")) return false;
  if (WEEKDAYS.has(d)) return false;
  const add = String(e && e.additional_description || "");
  if (/[A-Za-z]/.test(add)) return false;
  if (/^(زادروز|درگذشت)/.test(d)) return false;
  if (e.is_holiday || e.is_religious) return true;
  return /روز|عید|جشن|شهادت|ولادت|رحلت|میلاد|مبعث|قیام|پیروزی|انقلاب|نوروز|بزرگداشت|سالروز|آغاز|تاسوعا|عاشورا|اربعین|فطر|قربان|غدیر/.test(d);
}

async function fetchDay(jy, jm, jd) {
  const url = BASE + jy + "/" + String(jm).padStart(2, "0") + "/" + String(jd).padStart(2, "0");
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { accept: "application/json" } });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } catch (err) {
      if (attempt === 2) { console.warn("skip", url, err.message); return null; }
      await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  return null;
}

async function main() {
  const jobs = [];
  for (const jy of YEARS) for (let m = 1; m <= 12; m++) for (let d = 1; d <= 31; d++) jobs.push({ jy, m, d });
  const result = {};
  let idx = 0, ok = 0;
  const worker = async () => {
    while (idx < jobs.length) {
      const job = jobs[idx++];
      const data = await fetchDay(job.jy, job.m, job.d);
      if (!data) continue;
      ok++;
      const events = (Array.isArray(data.events) ? data.events : []).filter(keepEvent)
        .map(e => [String(e.description).trim(), e.is_holiday ? 1 : 0]);
      if (!events.length) continue;
      const y = String(job.jy);
      result[y] = result[y] || {};
      result[y][job.m + "-" + job.d] = events;
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  const sorted = {};
  for (const y of Object.keys(result).sort()) {
    const days = {};
    const keys = Object.keys(result[y]).sort((a, b) => {
      const [am, ad] = a.split("-").map(Number);
      const [bm, bd] = b.split("-").map(Number);
      return am - bm || ad - bd;
    });
    for (const k of keys) days[k] = result[y][k];
    sorted[y] = days;
  }
  const js = "/* مناسبت‌ها و تعطیلات رسمی ایران — برگرفته از داده‌های تقویم رسمی time.ir (holidayapi.ir) */\n" +
    "window.OFFICIAL_EVENTS = " + JSON.stringify(sorted) + ";\n";
  mkdirSync("desktop", { recursive: true });
  writeFileSync("desktop/occasions.js", js);
  console.log("WROTE desktop/occasions.js", js.length, "chars,", ok, "days fetched");
}

main().catch(err => { console.error(err); process.exit(1); });
