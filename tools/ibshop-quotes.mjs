/* خواندن نرخ و ناو صندوق‌ها از سایت ای بی شاپ (ibshop.ir) و نوشتن در fund-quotes.json.
   همان برچسب‌ها و همان قالب فایل همراه برنامه (تابع calcParseIb در index.html) این‌جا هم خوانده می‌شود.
   Usage: node tools/ibshop-quotes.mjs [outFile]   (پیش‌فرض: fund-quotes.json) */
import { readFileSync, writeFileSync } from "node:fs";

const FUNDS = [
  { id: "ganjineh", url: "https://ibshop.ir/funds/fixed-income/details/10919" },
  { id: "tadavom", url: "https://ibshop.ir/funds/etf/details/11367" },
  { id: "edbi", url: "https://ibshop.ir/funds/fixed-income/details/11405" },
  { id: "padash", url: "https://ibshop.ir/funds/fixed-income/details/11521" }
];
const OUT = process.argv[2] || "fund-quotes.json";
const toAscii = s => String(s ?? "").replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632));
/* از «سود موثر سالانه» سایت، نرخ سالانهٔ اسمی همان روزشمار ۳۶۵ روزه ساخته می‌شود */
const nominal = eff => 365 * (Math.pow(1 + Number(eff) / 100, 1 / 365) - 1) * 100;

function parse(fund, html) {
  const text = toAscii(String(html || "")).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/[\u200c\u200d]/g, " ").replace(/\s+/g, " ");
  const after = (label, pattern) => {
    const i = text.indexOf(label);
    if (i < 0) return null;
    const tail = text.slice(i + label.length, i + label.length + 90);
    const m = tail.match(pattern || /[0-9][0-9,]*(?:\.[0-9]+)?/);
    return m ? Number(m[0].replace(/,/g, "")) : null;
  };
  const eff = after("سود موثر سالانه", /-?[0-9]+(?:\.[0-9]+)?/);
  if (eff === null || !(eff > 0)) return null;
  return {
    id: fund.id,
    annualRate: Math.round(nominal(eff) * 10000) / 10000,
    effectiveRate: eff,
    navIssue: after("قیمت صدور هر واحد"),
    navRedeem: after("قیمت ابطال هر واحد"),
    totalAssets: after("کل خالص ارزش دارایی"),
    unitsCount: after("تعداد واحدهای سرمایه گذاری نزد سرمایه گذاران"),
    source: "ibshop",
    fetchedAt: new Date().toISOString()
  };
}

let existing = [];
try { existing = JSON.parse(readFileSync(OUT, "utf8")) || []; } catch { existing = []; }
const byId = new Map((Array.isArray(existing) ? existing : []).map(x => [x && x.id, x]));
let ok = 0;
for (const fund of FUNDS) {
  try {
    const res = await fetch(fund.url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; branch-crm/1.0)" } });
    if (!res.ok) { console.log(fund.id, "HTTP", res.status); continue; }
    const quote = parse(fund, await res.text());
    if (!quote) { console.log(fund.id, "— سود موثر سالانه در صفحه پیدا نشد"); continue; }
    byId.set(fund.id, Object.assign({}, byId.get(fund.id) || {}, quote));
    ok++;
    console.log(fund.id, "ok — سود موثر", quote.effectiveRate, "— ناو", quote.navIssue);
  } catch (e) { console.log(fund.id, "failed:", e && e.message ? e.message : e); }
}
const ordered = FUNDS.map(f => byId.get(f.id)).filter(Boolean);
if (ok) writeFileSync(OUT, JSON.stringify(ordered, null, 2) + "\n");
console.log(ok ? "saved " + ordered.length + " funds" : "no fund fetched; file left unchanged");
