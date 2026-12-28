/* ساخت بانک دانش آموزش (LEARN_KB) از فایل docx جزوهٔ امور شعب — بدون وابستگی بیرونی.
   Usage:
     node tools/learn-kb.mjs --docx "kb/جزوه.docx" --out kb-out
     node tools/learn-kb.mjs --fetch --out kb-out      (اول kb/*.docx محلی، وگرنه مخزن خصوصی با KB_SOURCE_TOKEN)
   خروجی‌ها در پوشهٔ --out:
     learn-kb.generated.js  ← بلوک آمادهٔ جای‌گذاری در index.html (میان دو نشانهٔ LEARN_KB:START/END)
     learn-kb.json          ← همان داده به شکل خالص، برای مقایسه و بازبینی
     learn-kb.report.md     ← تعداد آیتم هر دسته و هشدارها (خلاصهٔ اجرا) */
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

/* ۱۴ دستهٔ آموزش؛ نام و آیکن باید با LEARN_KB داخل index.html یکی باشد تا خروجی ورک‌فلو
   بدون تغییر در بقیهٔ برنامه جای‌گذاری شود. کلیدواژه‌ها برای تفکیک متن جزوه‌اند. */
export const CATEGORIES = [
  { cat: "مفاهیم پایه صندوق", icon: "list", keywords: ["واحد سرمایه‌گذاری", "یونیت", "ارکان", "مجمع", "متولی", "حسابرس", "ضامن نقدشوندگی", "اساسنامه", "امیدنامه", "ناو", "صدور ابطالی", "etf", "مدیر صندوق", "مدیر ثبت"] },
  { cat: "صندوق‌ها و مشخصات هر کدام", icon: "vault", keywords: ["گنجینه", "اندوخته", "ثروت آفرین", "گوهر", "پاداش اعتماد", "تابش", "تداوم اطمینان", "نقرفام", "آرمان آتیه", "درآمد ثابت", "مختلط", "سهامی", "بازده", "ترکیب دارایی"] },
  { cat: "مدارک و مراجعان", icon: "user", keywords: ["مدارک", "کارت ملی", "شناسنامه", "ولی", "قیم", "وکیل", "حکم رشد", "اتباع", "مراجعه"] },
  { cat: "ثبت‌نام و احراز هویت", icon: "userplus", keywords: ["ثبت نام", "ثبت‌نام", "احراز هویت", "حساب کاربری", "شماره همراه", "سجام", "کد بورسی", "پروفایل"] },
  { cat: "صدور", icon: "new", keywords: ["صدور", "خرید واحد", "واریز", "فیش", "پوز", "کارت‌خوان", "سقف", "حساب مبدأ"] },
  { cat: "ابطال", icon: "check", keywords: ["ابطال", "فروش واحد", "تسویه", "لغو ابطال"] },
  { cat: "تغییر حساب و شماره همراه", icon: "pencil", keywords: ["تغییر شماره حساب", "تغییر حساب", "تغییر شماره همراه", "شماره همراه جدید", "اتصال صندوق", "استعلام حساب", "بستن حساب"] },
  { cat: "سود و تقسیم سود", icon: "chart", keywords: ["تقسیم سود", "سود روزشمار", "صدور از محل سود", "عودت سود", "سود توقف", "سود"] },
  { cat: "گواهی دارایی و تمکن مالی", icon: "pdf", keywords: ["گواهی", "تمکن", "دارایی"] },
  { cat: "وثیقه و موارد حقوقی", icon: "alert", keywords: ["وثیقه", "توقیف", "مسدودی", "دادگاه", "قوه قضاییه", "حکم"] },
  { cat: "آی بی کراد، مینی‌پی و OTP", icon: "card", keywords: ["کراد", "مینی پی", "مینی‌پی", "otp", "کد یکبار مصرف", "کد یک‌بارمصرف", "تامین مالی جمعی", "تأمین مالی جمعی"] },
  { cat: "پولشویی", icon: "bug", keywords: ["پولشویی", "عملیات مشکوک", "ارباب رجوع", "شناسایی مشتری"] },
  { cat: "شعبه‌ها و تماس (بروزرسانی از ibshop.ir)", icon: "home", keywords: ["شعبه", "سوپرمارکت مالی", "تلفن", "پشتیبانی", "آدرس", "دفتر مرکزی"] },
  { cat: "نرم‌افزار گزارش این سیستم", icon: "sliders", keywords: ["صحرا", "برنچ", "تیکت", "گزارش", "پنل", "سامانه", "نرم افزار"] }
];

/* ---------- خواندن docx (ZIP + word/document.xml) بدون کتابخانه ---------- */
function zipEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65536); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("ساختار ZIP فایل docx خوانده نشد.");
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let n = 0; n < count; n++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const csize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commLen = buf.readUInt16LE(off + 32);
    const lho = buf.readUInt32LE(off + 42);
    const name = buf.subarray(off + 46, off + 46 + nameLen).toString("utf8");
    entries.set(name, { method, csize, lho });
    off += 46 + nameLen + extraLen + commLen;
  }
  return entries;
}
function entryData(buf, entry) {
  if (!entry) throw new Error("بخش word/document.xml در فایل docx نیست.");
  const nameLen = buf.readUInt16LE(entry.lho + 26);
  const extraLen = buf.readUInt16LE(entry.lho + 28);
  const start = entry.lho + 30 + nameLen + extraLen;
  const raw = buf.subarray(start, start + entry.csize);
  if (entry.method === 0) return raw;
  if (entry.method === 8) return inflateRawSync(raw);
  throw new Error("روش فشرده‌سازی پشتیبانی‌نشده در docx: " + entry.method);
}
const decodeEntities = s => String(s)
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&amp;/g, "&");
export function docxText(buf) {
  const entries = zipEntries(buf);
  const xml = entryData(buf, entries.get("word/document.xml")).toString("utf8");
  const text = xml
    .replace(/<w:tab[^>]*\/>/g, "\t")
    .replace(/<w:(br|cr)[^>]*\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<w:p[^>]*\/>/g, "\n")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(text);
}

/* ---------- تقسیم متن به بلوک‌های «پرسش + پاسخ» و تفکیک ۱۴ دسته ---------- */
const DIRECTION_MARKS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const clean = s => String(s ?? "").replace(DIRECTION_MARKS, "").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").trim();
const isJunk = s => !s || s.length < 3 || /^[\d\u06f0-\u06f9\s.,،\-_/]+$/.test(s) || s.includes("جزوه آموزشی امورشعب");
const collapse = s => String(s).replace(/\s+/g, " ").trim();
const clip = (s, n = 380) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, "") + "…");
const countOf = (hay, needle) => (needle ? hay.split(needle).length - 1 : 0);
const CHAR_MAX = 70, WORD_MAX = 9;
const isShort = s => s.length <= CHAR_MAX && s.split(" ").filter(Boolean).length <= WORD_MAX && !/[؛،]$/.test(s);

export function splitLines(text) {
  return String(text ?? "").split(/\n+/).map(clean).filter(s => !isJunk(s));
}
export function toBlocks(lines) {
  const blocks = [];
  for (const line of lines) {
    const last = blocks[blocks.length - 1];
    if (!last) { blocks.push({ q: isShort(line) ? line : "", body: isShort(line) ? [] : [line] }); continue; }
    if (!isShort(line)) { last.body.push(line); continue; }
    /* سطر کوتاه پیاپی (فهرست زیر یک عنوان) متن همان عنوان می‌شود، نه پرسش تازه */
    if (!last.body.length) { last.body.push(line); continue; }
    blocks.push({ q: line, body: [] });
  }
  return blocks;
}
function scoreBlock(block, category) {
  const head = block.q || "";
  const body = block.body.join(" ");
  let score = 0;
  for (const key of category.keywords) {
    if (head.includes(key)) score += 4 + key.length;
    const hits = countOf(body, key);
    if (hits) score += Math.min(hits, 3);
  }
  return score;
}
const asQuestion = heading => {
  const q = clean(heading);
  if (!q) return "";
  if (/[؟?]$/.test(q)) return q;
  return /[.!:؛]$/.test(q) ? q.replace(/[.!:؛]+$/, "") + "؟" : q + "؟";
};

/* متن جزوه → [{cat, icon, items: [[پرسش, پاسخ], ...]}] با همان ترتیب ۱۴ دسته */
export function buildKb(rawText) {
  const blocks = toBlocks(splitLines(rawText));
  const buckets = CATEGORIES.map(() => []);
  const seen = CATEGORIES.map(() => new Set());
  let lastCat = 0;
  for (const block of blocks) {
    const scored = CATEGORIES.map((c, i) => ({ i, s: scoreBlock(block, c) })).sort((a, b) => b.s - a.s || a.i - b.i);
    const best = scored[0];
    /* بلوک بی‌نشانه به دستهٔ قبلی می‌چسبد تا متن روان جزوه تکه‌تکه نشود */
    const catIndex = best.s > 0 ? best.i : lastCat;
    lastCat = catIndex;
    const body = collapse(block.body.join(" "));
    const q = asQuestion(block.q);
    if (!body || !q || seen[catIndex].has(q)) continue;
    seen[catIndex].add(q);
    buckets[catIndex].push([q, clip(body)]);
  }
  return CATEGORIES.map((c, i) => ({ cat: c.cat, icon: c.icon, items: buckets[i] }));
}

/* ---------- خروجی‌ها ---------- */
const js = value => JSON.stringify(value);
export function toJavaScript(kb) {
  const body = kb.map(c => {
    const items = c.items.length
      ? "\n" + c.items.map(([q, a]) => "    [" + js(q) + ", " + js(a) + "]").join(",\n") + "\n  "
      : "";
    return "  { cat: " + js(c.cat) + ", icon: " + js(c.icon) + ", items: [" + items + "]}";
  }).join(",\n");
  return "/* >>> LEARN_KB:START — این بلوک را با آرتیفکت ورک‌فلوی refresh-learn-kb جایگزین کنید */\n" +
    "const LEARN_KB = [\n" + body + "\n];\n" +
    "/* <<< LEARN_KB:END */\n";
}
export function toReport(kb, meta = {}) {
  const total = kb.reduce((n, c) => n + c.items.length, 0);
  const empty = kb.filter(c => !c.items.length).map(c => c.cat);
  const rows = kb.map(c => "| " + c.cat + " | " + c.items.length + " |").join("\n");
  return [
    "# تازه‌سازی بانک دانش آموزش",
    "",
    meta.source ? "- فایل جزوه: `" + meta.source + "`" : "- فایل جزوه: نامشخص",
    "- تاریخ ساخت: " + new Date().toISOString(),
    "- دسته‌ها: " + kb.length + " · آیتم‌ها: " + total,
    "",
    "| دسته | تعداد آیتم |",
    "| --- | --- |",
    rows,
    "",
    empty.length
      ? "> دسته‌های بی‌آیتم: " + empty.join("، ") + "\n> کلیدواژه‌های همین دسته‌ها را در `tools/learn-kb.mjs` کامل کنید و ورک‌فلو را دوباره اجرا کنید."
      : "> همهٔ ۱۴ دسته آیتم دارند.",
    "",
    "فایل `learn-kb.generated.js` را میان دو نشانهٔ `LEARN_KB:START` و `LEARN_KB:END` در `index.html` جایگزین کنید."
  ].join("\n") + "\n";
}

/* ---------- اجرای خط فرمان ---------- */
const globToRegExp = glob => new RegExp("^" + String(glob).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i");

function localBooklet() {
  const glob = process.env.DOCX_GLOB || "جزوه*.docx";
  const re = globToRegExp(glob);
  for (const dir of ["kb", "."]) {
    let names = [];
    try {
      names = readdirSync(dir).filter(n => n.toLowerCase().endsWith(".docx"));
    } catch {
      continue;
    }
    const hit = names.filter(n => re.test(n)).sort((a, b) => b.localeCompare(a, "fa"))[0];
    if (hit) return path.join(dir, hit);
  }
  return "";
}
/* فایل جزوه از مخزن خصوصی: فهرست ریشه با API گیت‌هاب، سپس دانلود خام همان مسیر */
async function remoteBooklet(outDir) {
  const repo = process.env.SOURCE_REPO || "128yahyapour-byte/excel-analysis";
  const ref = process.env.SOURCE_REF || "main";
  const glob = process.env.DOCX_GLOB || "جزوه*.docx";
  const token = process.env.KB_SOURCE_TOKEN || "";
  if (!token) {
    throw new Error("فایل docx در پوشهٔ kb/ نبود و KB_SOURCE_TOKEN هم تنظیم نشده است. جزوه را در kb/ بگذارید یا در تنظیمات مخزن، secret به نام KB_SOURCE_TOKEN با دسترسی خواندن Contents بسازید.");
  }
  const headers = { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "learn-kb" };
  const listUrl = "https://api.github.com/repos/" + repo + "/contents/?ref=" + encodeURIComponent(ref);
  const listed = await fetch(listUrl, { headers });
  if (!listed.ok) throw new Error("فهرست مخزن " + repo + " خوانده نشد (" + listed.status + "). دسترسی secret را بررسی کنید.");
  const re = globToRegExp(glob);
  const files = (await listed.json()).filter(f => f && f.type === "file" && re.test(f.name));
  if (!files.length) throw new Error("فایلی با الگوی «" + glob + "» در " + repo + "@" + ref + " پیدا نشد.");
  files.sort((a, b) => String(b.name).localeCompare(String(a.name), "fa"));
  const pick = files[0];
  const rawUrl = "https://api.github.com/repos/" + repo + "/contents/" + pick.path.split("/").map(encodeURIComponent).join("/") + "?ref=" + encodeURIComponent(ref);
  const raw = await fetch(rawUrl, { headers: Object.assign({}, headers, { Accept: "application/vnd.github.raw" }) });
  if (!raw.ok) throw new Error("دانلود «" + pick.name + "» ممکن نشد (" + raw.status + ").");
  mkdirSync(outDir, { recursive: true });
  const target = path.join(outDir, "booklet.docx");
  writeFileSync(target, Buffer.from(await raw.arrayBuffer()));
  console.log("جزوه از مخزن گرفته شد:", repo + "/" + pick.path);
  return target;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, fallback = "") => {
    const i = args.indexOf("--" + name);
    return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
  };
  const outDir = opt("out", "kb-out");
  let docxPath = opt("docx", "");
  if (!docxPath) docxPath = localBooklet();
  if (!docxPath && args.includes("--fetch")) docxPath = await remoteBooklet(outDir);
  if (!docxPath) throw new Error("فایل docx جزوه پیدا نشد؛ آن را در پوشهٔ kb/ بگذارید یا با --fetch از مخزن خصوصی بگیرید.");

  const kb = buildKb(docxText(readFileSync(docxPath)));
  const source = path.basename(docxPath);
  const generated = toJavaScript(kb);
  /* خودآزمون: خروجی باید جاوااسکریپت معتبر با ۱۴ دسته باشد */
  const parsed = new Function(generated + "\nreturn LEARN_KB;")();
  if (!Array.isArray(parsed) || parsed.length !== CATEGORIES.length) {
    throw new Error("خروجی ساخته‌شده معتبر نیست: تعداد دسته‌ها " + (Array.isArray(parsed) ? parsed.length : "?") + " است.");
  }
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "learn-kb.generated.js"), generated, "utf8");
  writeFileSync(path.join(outDir, "learn-kb.json"), JSON.stringify(kb, null, 2) + "\n", "utf8");
  const report = toReport(kb, { source });
  writeFileSync(path.join(outDir, "learn-kb.report.md"), report, "utf8");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report, "utf8");

  const total = kb.reduce((n, c) => n + c.items.length, 0);
  console.log("BUILT:", outDir, "| جزوه:", source, "| دسته‌ها:", kb.length, "| آیتم‌ها:", total);
  for (const c of kb) console.log("  -", c.cat + ":", c.items.length);
  const empty = kb.filter(c => !c.items.length);
  if (empty.length) console.warn("WARN: دستهٔ بی‌آیتم:", empty.map(c => c.cat).join("، "));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => {
    console.error("FAIL:", e && e.message ? e.message : e);
    process.exit(1);
  });
}
