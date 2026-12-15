import { readFileSync, writeFileSync } from "fs";
import { JSDOM } from "jsdom";

const html = readFileSync("index.html", "utf8");
const dom = new JSDOM(html, { url: "https://example.com/", runScripts: "outside-only" });
const { window } = dom;
window.HTMLElement.prototype.scrollIntoView = function () {};
window.DecompressionStream = DecompressionStream;
window.CompressionStream = CompressionStream;
window.Response = Response;
window.Blob = Blob;
window.TextEncoder = TextEncoder;
window.TextDecoder = TextDecoder;
const scripts = [...window.document.querySelectorAll("script:not([src])")];
if (!scripts.length) { console.error("FAIL: no inline script found"); process.exit(1); }
for (const s of scripts) window.eval(s.textContent);
const App = window.App;
if (!App) { console.error("FAIL: window.App not exposed"); process.exit(1); }

let failed = 0;
function eq(a, b, msg) {
  if (JSON.stringify(a) !== JSON.stringify(b)) { console.error("FAIL:", msg, "| got:", JSON.stringify(a), "| want:", JSON.stringify(b)); failed++; }
}

/* ---------- 1) CSV parser: quotes, commas, blank rows, junk rows, BOM, shuffled ---------- */
const csv = "\uFEFF" + [
  "شماره درخواست,نوع درخواست,کد صندوق,نام صندوق,مبلغ,نام,\"کد ملی\",تاریخ ایجاد,\"کد ملی ثبت کننده\",نام شعبه,نوع پرداخت",
  "9001,صدور,1,گنجینه زرین شهر,1500000000,\"تست, الف\",'0871234567',1405/09/19 10:00:00,'5729981562',مشهد,اینترنتی",
  "9003,صدور,2,اندوخته آرمانی,2000000000,\"تست ب\",'0912222333',1405/09/19 10:10:00,'5729981562',مشهد,فیش بانکی",
  "9002,ابطال,1,گنجینه زرین شهر,50000000,\"تست الف\",'0871234567',1405/09/19 10:20:00,'5729981562',مشهد,فیش کارت‌خوان",
  ",,,,,,,,",
  "جمع,,,,,,,,",
  "\"quoted, comma\",x,1,گنجینه زرین شهر,1,\"تست الف\",'0871234567',1405/09/19 10:30:00,'5729981562',مشهد,اینترنتی"
].join("\r\n");
const rows = App.parseCSVText(csv);
eq(rows.length, 7, "csv row count");
eq(rows[1][5], "تست, الف", "quoted comma field");
eq(rows[1][6], "'0871234567'", "quoted nid raw");
eq(rows[6][0], "quoted, comma", "escaped quote in first cell");

const reqs = App.parseRequestsRows(rows);
eq(reqs.length, 3, "requests parsed (junk/blank rows skipped)");
eq(reqs[0].no, "9001", "order preserved for data rows");
eq(reqs.find(r => r.no === "9002").dir, "ابطال", "direction detection");
eq(reqs.find(r => r.no === "9001").nid, "0871234567", "nid digits");
eq(reqs.find(r => r.no === "9001").pay.includes("اینترنتی"), true, "pay type");
eq(reqs.find(r => r.no === "9001").reg, "5729981562", "registrant");
eq(reqs.find(r => r.no === "9001").branch, "مشهد", "branch");

/* CSV بدون ستون‌های فرعی (نام شعبه، نوع پرداخت، کد ملی ثبت کننده) → بدون خطا */
const csvMinimal = "\uFEFF" + [
  "شماره درخواست,نوع درخواست,کد صندوق,نام صندوق,مبلغ,نام,کد ملی,تاریخ ایجاد",
  "8001,صدور,1,گنجینه زرین شهر,1000000000,\"تست الف\",'0871234567',1405/09/19 11:00:00",
  "8002,ابطال,2,اندوخته آرمانی,300000000,\"تست ب\",'0912222333',1405/09/19 11:10:00"
].join("\r\n");
const reqsMin = App.parseRequestsRows(App.parseCSVText(csvMinimal));
eq(reqsMin.length, 2, "minimal CSV parses without optional columns");
eq(reqsMin[0].branch, "", "missing branch → empty");
eq(reqsMin[0].pay, "", "missing pay → empty");
eq(reqsMin[0].reg, "", "missing registrant → empty");
eq(reqsMin[1].dir, "ابطال", "direction still works");

/* shuffled same data → same reconcile result (فقط ردیف‌های داده جابه‌جا می‌شوند، سرستون اول می‌ماند) */
const csvLines = csv.split("\r\n");
const dataLines = csvLines.slice(1).filter(l => l.trim() !== "");
const shuffled = App.parseCSVText([csvLines[0], ...dataLines.slice().reverse()].join("\r\n"));
const reqsShuffled = App.parseRequestsRows(shuffled);
eq(reqsShuffled.length, 3, "shuffled parse count");

/* ---------- 2) XLSX round-trip: write with own writer, read back with own reader ---------- */
const tktHeader = ["شناسه مورد", "مشتری", "کد ملی (مشتری) (شخص)", "مالک", "صندوق", "سطح دو", "سطح سه", "وضعیت", "سایت", "تاریخ ایجاد", "مبلغ"];
const tktRows = [
  tktHeader,
  ["CAS-1", "تست الف", "0871234567", "کارشناس ۱", "گنجینه", "صدور / خرید", "ثبت صدور", "فعال", "مشهد", "1405/09/19 10:05:00 ق.ظ", 1500000000],
  ["CAS-2", "تست الف", "0871234567", "کارشناس ۱", "گنجینه", "ابطال / فروش", "ثبت ابطال", "حل شده", "مشهد", "1405/09/19 10:25:00 ق.ظ", 50000000],
  ["CAS-3", "تست ب", "0912222333", "کارشناس ۲", "اندوخته", "صدور / خرید", "ثبت صدور", "حل شده", "مشهد", "1405/09/19 10:12:00 ق.ظ", 2000000000],
  ["CAS-4", "تست الف", "0871234567", "کارشناس ۱", "گنجینه", " درصد سود", "", "حل شده", "مشهد", "1405/09/19 10:26:00 ق.ظ", ""]
];
const xlsxAb = App.writeXlsx([
  { name: "گزارش نظارت تیکت", rows: tktRows },
  { name: "hiddenSheet", rows: [["x", 2]] }
]);
const wb = await App.parseXLSXBuffer(xlsxAb);
eq(wb.sheets.length, 2, "xlsx sheet count");
eq(wb.sheets[0].name, "گزارش نظارت تیکت", "sheet name persian");
eq(wb.sheets[0].rows[1][0], "CAS-1", "xlsx cell text");
eq(wb.sheets[0].rows[1][10], 1500000000, "xlsx numeric cell");
eq(wb.sheets[1].name, "hiddenSheet", "second sheet");

const tkts = App.parseTicketsWb(wb);
eq(tkts.length, 4, "tickets parsed");
eq(tkts[0].dir, "صدور", "ticket direction from level 2");
eq(tkts[0].isReg, true, "registration flag");
eq(tkts[3].isReg, false, "guidance ticket not registration");
eq(tkts[0].amount, 1500000000, "ticket amount");

/* ---------- 3) reconcile: order independence ---------- */
const a = App.reconcile(reqs, tkts);
const b = App.reconcile(reqsShuffled, tkts);
eq(a.totals, b.totals, "reconcile identical after row shuffle");
eq(a.totals.buyN, 2, "total buy count");
eq(a.totals.buyA, 3500000000, "total buy amount");
eq(a.totals.sellN, 1, "total sell count");
eq(a.totals.sellA, 50000000, "total sell amount");
eq(a.totals.net, 3450000000, "net");
eq(a.pairs.length, 3, "pairs");
eq(a.reqAlone.length, 0, "no orphan requests");
eq(a.tktAlone.length, 0, "no orphan tickets");
eq(a.tktDup.length, 0, "no duplicate tickets");
eq(a.fundPerf.length, 2, "fund count (گنجینه زرین شهر و اندوخته جدا)");
eq(a.expertBranch.length, 1, "one branch registrant");
eq(a.expertBranch[0].key, "5729981562", "registrant id key");
eq(a.expertBranch[0].name, "حسین یحیی پور", "registrant resolved to name from directory");
eq(a.expertBranch[0].n, 3, "registrant request count");
eq(a.expertCrm.length, 2, "two CRM owners");
eq(a.expertCrm[0].total, 3, "owner1 tickets");
eq(a.expertCrm[1].total, 1, "owner2 tickets");
eq(a.expertCompare.length, 3, "compare rows: two CRM-only + one branch-only");
eq(a.expertCompare.find(o => o.name === "حسین یحیی پور").br !== null, true, "merged row has branch side");
eq(a.expertCompare.find(o => o.name === "حسین یحیی پور").crm === null, true, "CRM owner names differ in synthetic data");

/* duplicate-ticket rule: 2 registration tickets, 1 request → 1 pair + 1 dup */
const tktsDup = App.parseTicketsWb(await App.parseXLSXBuffer(App.writeXlsx([{
  name: "s", rows: [tktHeader,
    ["CAS-9", "تست الف", "0871234567", "کارشناس ۱", "گنجینه", "صدور / خرید", "ثبت صدور", "فعال", "مشهد", "1405/09/19 10:05:00 ق.ظ", 1500000000],
    ["CAS-8", "تست الف", "0871234567", "کارشناس ۱", "گنجینه", "صدور / خرید", "ثبت صدور", "فعال", "مشهد", "1405/09/19 10:06:00 ق.ظ", 1500000000],
    ["CAS-7", "تست ب", "0912222333", "کارشناس ۲", "اندوخته", "صدور / خرید", "ثبت صدور", "حل شده", "مشهد", "1405/09/19 10:12:00 ق.ظ", 2000000000]
  ]
}])));
const r2 = App.reconcile(reqs.filter(r => r.no !== "9002"), tktsDup);
eq(r2.pairs.length, 2, "dup scenario pairs");
eq(r2.tktDup.length, 1, "dup scenario duplicate flagged");

/* export sheets build */
App.state.reqs = reqs; App.state.tkts = tkts; App.state.disc = a;
App.state.days = ["1405/09/19"]; App.state.sites = ["مشهد"]; App.state.branches = ["مشهد"];
App.state.manual = []; App.state.fundPerf = a.fundPerf; App.state.totals = a.totals;
App.state.expertBranch = a.expertBranch; App.state.expertCrm = a.expertCrm; App.state.expertCompare = a.expertCompare;
const ex = App.buildExportSheets();
eq(ex.length, 13, "export sheet count");
eq(ex[0].rows[0][0], "تاریخ گزارش", "export summary first cell");

/* کارنامه تیکت: شمارش وضعیت/کانال/موضوع/SLA */
const bd = App.ticketBreakdown([
  { status: "حل شده", origin: "شعب", lvl1: "ثبت نام", sla: "موفقیت آمیز بوده است" },
  { status: "حل شده", origin: "شعب", lvl1: "صدور", sla: "" },
  { status: "لغو شده", origin: "تلفن", lvl1: "", sla: "" }
]);
eq(bd.status[0][0], "حل شده", "breakdown status key");
eq(bd.status[0][1], 2, "breakdown status count");
eq(bd.channel.find(x => x[0] === "تلفن")[1], 1, "breakdown channel count");
eq(bd.sla.find(x => x[0] === "موفقیت آمیز بوده است")[1], 1, "breakdown sla count");
eq(bd.total, 3, "breakdown total");

/* شمارش ثبت‌نام و صدور از محل سود از تیکت‌های CRM */
const regWb = App.writeXlsx([{ name: "s", rows: [["(تغییر ندهید) مورد", "سطح یک", "سطح دو", "سطح سه", "صندوق", "وضعیت", "کد ملی (مشتری) (شخص)", "مالک", "تاریخ ایجاد", "مشتری"],
  ["R1", "ثبت نام", "ثبت نام حقیقی", "", "", "حل شده", "1111111111", "x", "1405/09/19 09:00:00 ق.ظ", "الف"],
  ["R2", "ثبت نام", "ثبت نام حقیقی", "", "", "حل شده", "2222222222", "x", "1405/09/19 09:05:00 ق.ظ", "ب"],
  ["R3", "ثبت نام", "ثبت نام حقوقی", "", "", "حل شده", "3333333333", "x", "1405/09/19 09:10:00 ق.ظ", "ج"],
  ["R4", "صندوق", "صدور از محل سود", "", "گنجینه", "حل شده", "4444444444", "x", "1405/09/19 09:15:00 ق.ظ", "د"],
  ["R5", "صندوق", "صدور / خرید", "صدور از محل سود", "تداوم", "حل شده", "5555555555", "x", "1405/09/19 09:20:00 ق.ظ", "ه"],
  ["R6", "راهنمایی", "سود", "صدور از محل سود", "", "حل شده", "6666666666", "x", "1405/09/19 09:25:00 ق.ظ", "و"]
]}]);
App.state.tkts = App.parseTicketsWb(await App.parseXLSXBuffer(regWb));
eq(JSON.stringify(App.regBasisCounts()), JSON.stringify({ real: 2, legal: 1, profit: 2 }), "registration/profit basis counts from real ticket shapes");

/* نرم‌گیری: کد ملی با/بدون صفر ابتدا، نام با نیم‌فاصله/فاصله، صندوق با کلمه «صندوق» */
eq(App.reconcile([{ no: "1", dir: "صدور", fund: "صندوق گنجینه", amount: 5, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "", reg: "", branch: "", name: "x" }],
  [{ id: "T1", isReg: true, dir: "صدور", nid: "0871234567", fund: "گنجینه", amount: 5, day: "1405/09/19", time: "10:00:00", owner: "", status: "", cust: "", created: "" }]).pairs.length, 1, "nid leading zero + fund short name match");

/* فهرست صندوق‌ها: نام‌های کوتاه و متفاوت برنچ/CRM به یک صندوق رسمی می‌رسند */
const dirA = App.reconcile(
  [{ no: "1", dir: "صدور", fund: "اندوخته توسعه صادرات آرمانی", amount: 5, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "", reg: "", branch: "", name: "x" }],
  [{ id: "T1", isReg: true, dir: "صدور", nid: "0871234567", fund: "اندوخته آرمانی", amount: 5, day: "1405/09/19", time: "10:00:00", owner: "", status: "", cust: "", created: "" }]);
eq(dirA.pairs.length, 1, "official and short fund names match");
eq(dirA.fundPerf[0].fund, "اندوخته توسعه صادرات آرمانی", "canonical fund name displayed");
const dirB = App.reconcile(
  [{ no: "1", dir: "صدور", fund: "پاداش اعتماد تمدن", amount: 5, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "", reg: "", branch: "", name: "x" }],
  [{ id: "T1", isReg: true, dir: "صدور", nid: "0871234567", fund: "پاداش", amount: 5, day: "1405/09/19", time: "10:00:00", owner: "", status: "", cust: "", created: "" }]);
eq(dirB.pairs.length, 1, "short fund name matches official name");
eq(dirB.fundPerf.length, 1, "two spellings stay one fund");
eq(App.fundOK("ثروت آفرین تمدن", "ثروت"), true, "ثروت is an alias of ثروت آفرین تمدن");
eq(App.fundOK("گوهر نفیس تمدن", "گوهر"), true, "گوهر is an alias of گوهر نفیس تمدن");
eq(App.fundOK("طلای تابش", "تابش"), true, "تابش is an alias of طلای تابش");
eq(App.fundOK("طلای تابش", "طلا تابان تمدن"), true, "طلا تابان تمدن is the old name of طلای تابش");
eq(App.fundOK("گنجینه زرین شهر", "نقرفام"), false, "unrelated fund names never match");
const dirC = App.reconcile(
  [{ no: "1", dir: "صدور", fund: "دلتا", amount: 5, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "", reg: "", branch: "", name: "x" }],
  [{ id: "T1", isReg: true, dir: "صدور", nid: "0871234567", fund: "آتیمس", amount: 5, day: "1405/09/19", time: "10:00:00", owner: "", status: "", cust: "", created: "" }]);
eq(dirC.fundPerf[0].fund, "دلتا", "distinct fund keeps its own row");
eq(dirC.fundPerf[0].tBuy, 0, "a different fund's CRM ticket is not merged into it");

/* قاعده: برای هر مشتری در هر صندوق، تنها یک تیکت صدور و یک تیکت ابطال مجاز است */
const dirD = App.reconcile(
  [{ no: "1", dir: "صدور", fund: "گنجینه زرین شهر", amount: 5, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "", reg: "", branch: "", name: "x" },
   { no: "2", dir: "صدور", fund: "گنجینه زرین شهر", amount: 7, nid: "871234567", day: "1405/09/19", time: "11:00:00", created: "", pay: "", reg: "", branch: "", name: "x" }],
  [{ id: "T1", isReg: true, dir: "صدور", nid: "0871234567", fund: "گنجینه", amount: 5, day: "1405/09/19", time: "10:05:00", owner: "", status: "", cust: "", created: "" },
   { id: "T2", isReg: true, dir: "صدور", nid: "0871234567", fund: "گنجینه زرین شهر", amount: 7, day: "1405/09/19", time: "11:05:00", owner: "", status: "", cust: "", created: "" }]);
eq(dirD.tktDup.length, 1, "second ticket for same customer+fund+direction is flagged");
eq(dirD.pairs.length, 2, "all requests of one visit pair with the single ticket");
eq(dirD.reqAlone.length, 0, "a covered request is not flagged");
const dirF = App.reconcile(
  [{ no: "1", dir: "صدور", fund: "گنجینه زرین شهر", amount: 5, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "اینترنتی", reg: "", branch: "", name: "x" }],
  []);
eq(dirF.reqAlone.length, 0, "online issuance is never flagged without a ticket");
const dirG = App.reconcile(
  [{ no: "1", dir: "صدور", fund: "گنجینه زرین شهر", amount: 5, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "فیش کارت‌ خوان", reg: "", branch: "", name: "x" }],
  []);
eq(dirG.reqAlone.length, 1, "POS issuance without a ticket is flagged");
const dirH = App.reconcile(
  [{ no: "1", dir: "ابطال", fund: "گنجینه زرین شهر", amount: 5, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "", reg: "", branch: "", name: "x" }],
  []);
eq(dirH.reqAlone.length, 1, "redemption request without a ticket is flagged like صدور");
const dirJ = App.reconcile(
  [{ no: "1", dir: "صدور", fund: "گنجینه زرین شهر", amount: 50000000, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "فیش کارت‌ خوان", reg: "", branch: "", name: "x" },
   { no: "2", dir: "صدور", fund: "گنجینه زرین شهر", amount: 55000000, nid: "871234567", day: "1405/09/19", time: "10:01:00", created: "", pay: "فیش کارت‌ خوان", reg: "", branch: "", name: "x" }],
  [{ id: "T1", isReg: true, dir: "صدور", nid: "0871234567", fund: "گنجینه", amount: 105000000, day: "1405/09/19", time: "10:05:00", owner: "", status: "", cust: "", created: "" }]);
eq(dirJ.amtDiff.length, 0, "grouped requests sum to the single ticket amount");
const dirK = App.reconcile(
  [{ no: "1", dir: "صدور", fund: "گنجینه زرین شهر", amount: 50000000, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "فیش کارت‌ خوان", reg: "", branch: "", name: "x" },
   { no: "2", dir: "صدور", fund: "گنجینه زرین شهر", amount: 55000000, nid: "871234567", day: "1405/09/19", time: "10:01:00", created: "", pay: "فیش کارت‌ خوان", reg: "", branch: "", name: "x" }],
  [{ id: "T1", isReg: true, dir: "صدور", nid: "0871234567", fund: "گنجینه", amount: 100000000, day: "1405/09/19", time: "10:05:00", owner: "", status: "", cust: "", created: "" }]);
eq(dirK.amtDiff.length, 1, "group amount mismatch flagged once per visit");
eq(dirK.amtDiff[0].reqs.length, 2, "the flagged entry carries all visit requests");
const dirL = App.reconcile(
  [{ no: "1", dir: "ابطال", fund: "گنجینه زرین شهر", amount: 50000000, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "", reg: "", branch: "", name: "x" }],
  [{ id: "T1", isReg: true, dir: "ابطال", nid: "0871234567", fund: "گنجینه", amount: 40000000, day: "1405/09/19", time: "10:05:00", owner: "", status: "", cust: "", created: "" }]);
eq(dirL.amtDiff.length, 1, "redemption amount mismatch flagged like صدور");
const dirM = App.reconcile(
  [{ no: "1", dir: "ابطال", fund: "گنجینه زرین شهر", amount: 50000000, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "", reg: "", branch: "", name: "x" }],
  [{ id: "T1", isReg: false, dir: "ابطال", nid: "0871234567", fund: "", amount: 50000000, day: "1405/09/19", time: "10:05:00", owner: "", status: "", cust: "", created: "" }]);
eq(dirM.pairs.length, 1, "ticket with unrecorded fund pairs with the same customer's single request");
eq(dirM.reqAlone.length + dirM.tktAlone.length, 0, "no false mismatches for the unrecorded-fund ticket");
const dirN = App.reconcile([],
  [{ id: "T1", isReg: true, dir: "صدور", lvl1: "راهنمایی", lvl2: "صدور / خرید", lvl3: "ثبت صدور", fund: "گنجینه", amount: 5, nid: "871234567", day: "1405/09/19", time: "10:05:00", owner: "", status: "حل شده", cust: "", created: "" },
   { id: "T2", isReg: true, dir: "صدور", lvl1: "صندوق", lvl2: "صدور / خرید", lvl3: "ثبت صدور", fund: "گنجینه", amount: 5, nid: "0912222333", day: "1405/09/19", time: "10:06:00", owner: "", status: "حل شده", cust: "", created: "" }]);
eq(dirN.tktAlone.length, 1, "guidance-category tickets never enter mismatch reconciliation");
eq(dirN.tktAlone[0].id, "T2", "only the non-guidance ticket is reconciled");
const dirE = App.reconcile(
  [{ no: "1", dir: "صدور", fund: "گنجینه زرین شهر", amount: 5, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "", reg: "", branch: "", name: "x" }],
  [{ id: "T1", isReg: true, dir: "صدور", nid: "0871234567", fund: "گنجینه", amount: 5, day: "1405/09/19", time: "10:05:00", owner: "", status: "", cust: "", created: "" },
   { id: "T2", isReg: true, dir: "ابطال", nid: "0871234567", fund: "گنجینه", amount: 3, day: "1405/09/19", time: "11:05:00", owner: "", status: "", cust: "", created: "" },
   { id: "T3", isReg: true, dir: "صدور", nid: "0912222333", fund: "گنجینه", amount: 9, day: "1405/09/19", time: "12:05:00", owner: "", status: "", cust: "", created: "" }]);
eq(dirE.tktDup.length, 0, "one ticket per direction per fund is fine; another customer is separate");
eq(dirE.tktAlone.length, 2, "tickets without any request are flagged for both directions");
const dirI = App.reconcile([],
  [{ id: "T1", isReg: true, dir: "ابطال", nid: "0871234567", fund: "گنجینه", amount: 3, day: "1405/09/19", time: "11:05:00", owner: "", status: "", cust: "", created: "" }]);
eq(dirI.tktAlone.length, 1, "redemption ticket without a request is flagged like صدور");

/* فایل واقعی CRM: شناسه در «(تغییر ندهید) مورد»، بدون ستون سایت/مبلغ؛ فیلتر با تاریخ + منشا «شعب» */
const realHeader = ["(تغییر ندهید) مورد", "عنوان مورد", "سطح دو", "سطح سه", "صندوق", "وضعیت", "منشا", "ایجاد شده توسط", "کد ملی (مشتری) (شخص)", "مالک", "تاریخ ایجاد", "مشتری"];
const realWb = App.writeXlsx([{ name: "همه تیکت ها", rows: [realHeader,
  ["GUID-1", "مراجعه تست الف به کارشناس ۱", "صدور / خرید", "ثبت صدور", "گنجینه", "حل شده", "شعب", "حسین یحیی پور", "0871234567", "حسین یحیی پور", "1405/09/19 10:05:00 ق.ظ", "تست الف"],
  ["GUID-2", "تماس تست الف", "صدور / خرید", "ثبت صدور", "گنجینه", "حل شده", "تلفن", "حسین یحیی پور", "0871234567", "حسین یحیی پور", "1405/09/19 10:06:00 ق.ظ", "تست الف"],
  ["GUID-3", "مراجعه تست الف به کارشناس ۱", "ابطال / فروش", "ثبت  ابطال", "گنجینه", "لغو شده", "شعب", "حسین یحیی پور", "0871234567", "حسین یحیی پور", "1405/09/19 10:07:00 ق.ظ", "تست الف"],
  ["GUID-4", "مراجعه تست ب به کارشناس ۲", "صدور / خرید", "ثبت صدور", "گنجینه", "حل شده", "شعب", "کارشناس دیگر شعبه", "0555555555", "کارشناس دیگر شعبه", "1405/09/19 10:08:00 ق.ظ", "تست ب"],
  ["GUID-5", "مراجعه تست الف به کارشناس ۱", "لغو ابطال", "ثبت", "گنجینه", "حل شده", "شعب", "حسین یحیی پور", "0871234567", "حسین یحیی پور", "1405/09/19 10:09:00 ق.ظ", "تست الف"]
]}]);
const realTkts = App.parseTicketsWb(await App.parseXLSXBuffer(realWb));
eq(realTkts.length, 5, "real CRM export parses without شناسه مورد/سایت/مبلغ columns");
eq(realTkts[0].id, "GUID-1", "ticket id comes from (تغییر ندهید) مورد");
const realScoped = App.scopedTickets(realTkts, { key: "", day: "1405/09/19" });
eq(realScoped.length, 4, "real file scopes by date + منشا شعب; phone channel excluded");
const realBranch = App.filterBranchTickets(realScoped, [{ no: "1", dir: "صدور", fund: "گنجینه زرین شهر", amount: 5, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "", reg: "5729981562", branch: "", name: "x" }]);
eq(realBranch.length, 3, "tickets by other branches' experts are dropped when the CRM file has no branch column");
const realRec = App.reconcile([{ no: "1", dir: "صدور", fund: "گنجینه زرین شهر", amount: 5, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "", reg: "5729981562", branch: "", name: "x" }], realBranch);
eq(realRec.pairs.length, 1, "real ticket pairs with branch request");
eq(realRec.tktCanceled.length, 2, "canceled and لغو tickets are reported separately, not paired");
eq(App.reconcile([], [{ id: "T1", isReg: true, dir: "صدور", nid: "1", fund: "گنجینه", amount: 0, day: "", time: "", owner: "علی  احمدی", status: "", cust: "", created: "" },
  { id: "T2", isReg: true, dir: "صدور", nid: "2", fund: "گنجینه", amount: 0, day: "", time: "", owner: "علی\u200cاحمدی", status: "", cust: "", created: "" }]).expertCrm.length, 1, "owner names with ZWNJ/space merge");

/* ---------- 4) wizard UI: no report until all six steps pass ---------- */
const $ = id => window.document.getElementById(id);
const submit = id => $(id).dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
const bytes = text => new TextEncoder().encode(text).buffer;
const upload = async (id, name, content) => {
  const input = $(id);
  Object.defineProperty(input, "files", { configurable: true, value: [{ name, arrayBuffer: async () => content }] });
  await input.onchange({ currentTarget: input });
};
const workbook = rows => App.writeXlsx([{ name: "گزارش نظارت", rows }]);
const phase = n => {
  eq(App.state.step, n, "current step");
  eq($("reportView").classList.contains("hidden"), n !== 6, "report is available only at step six");
  eq(window.document.querySelectorAll(".wizard-panel:not(.hidden)").length, n === 6 ? 0 : 1, "only one active panel");
};
phase(1);
await upload("reqFile", "branch.csv", bytes(csv));
phase(1);
$("recipientId").value = "123";
submit("recipientForm");
eq($("recipientMsg").classList.contains("error"), true, "incomplete code rejected");
$("recipientId").value = "0000000000";
submit("recipientForm");
eq($("recipientMsg").textContent.includes("پیدا نشد"), true, "unknown code rejected");
$("recipientId").value = "۰۰۸۰۸۳۳۰۷۱";
submit("recipientForm");
eq($("recipientName").textContent.includes("وحید احمد بیگی"), true, "Persian digits and leading zero resolve expert");
phase(1);
$("editRecipient").click();
eq($("recipientConfirm").classList.contains("hidden"), true, "correction dismisses confirmation");
submit("recipientForm");
$("confirmRecipient").click();
phase(2);
await upload("reqFile", "wrong.xlsx", xlsxAb);
eq($("reqMsg").textContent.includes("این فایل CRM است"), true, "misplaced CRM recognized by headers");
eq($("reqFileName").textContent, "فایلی انتخاب نشده", "failed branch upload clears selected filename");
phase(2);
await upload("reqFile", "missing-site.csv", bytes(csvMinimal));
eq($("reqMsg").textContent.includes("نام شعبه"), true, "branch scope cannot be guessed without site");
phase(2);
const draftCsv = csvLines.slice(0, 4).join("\n") + "\n" + [
  "9010,صدور,3,صندوق نقدی,1500,آزمایشی,1111111111,۱۴۰۵/۹/۱۹ 11:00:00,,مشهد,نقدی",
  "9011,صدور,1,تهران,900,آزمایشی,1111111111,1405/09/20 11:00:00,,تهران,پوز",
  "9012,صدور,1,صندوق دیگر,800,آزمایشی,1111111111,1405/09/21 11:00:00,,مشهد,پوز"
].join("\n");
await upload("reqFile", "branch.csv", bytes(draftCsv));
phase(3);
eq($("reqFileName").textContent, "branch.csv", "selected branch filename is displayed");
submit("scopeForm");
phase(3);
eq($("branchOverview").textContent.includes("تهران"), true, "branch file overview includes other branches");
$("branchChoice").value = "مشهد";
$("branchChoice").dispatchEvent(new window.Event("change"));
eq([...$("dayChoice").options].map(o => o.value), ["", "1405/09/21", "1405/09/19"], "date choices only include available dates for current branch");
$("dayChoice").value = "1405/09/19";
submit("scopeForm");
phase(4);
eq(App.state.reqs.length, 4, "branch filtered to exact branch and date");
const cashIdx = App.state.funds.findIndex(f => f.name === "صندوق نقدی");
const firstPayment = window.document.querySelector("#paymentFields input");
eq(App.state.funds.find(f => f.name.includes("گنجینه")).bank, 0, "internet issuance is not reconciled");
eq(window.document.querySelectorAll("#paymentFields input").length, 1, "only POS and fish (bank/virtual) issuance prompted; redemption and internet excluded");
eq($("payment_pos_" + cashIdx), null, "zero POS not initially asked");
const ganjIdx = App.state.funds.findIndex(f => f.name.includes("گنجینه"));
const andIdx = App.state.funds.findIndex(f => f.name.includes("اندوخته"));
const fundOpts = [...$("fundChoice").options].filter(o => o.value !== "").map(o => Number(o.value));
eq(fundOpts.includes(cashIdx) && fundOpts.includes(ganjIdx) && !fundOpts.includes(andIdx), true, "correction dropdown lists every fund without a card yet");
const noCardCount = App.state.funds.filter(f => !(f.pos || f.bank)).length;
eq(fundOpts.length, noCardCount, "dropdown covers all funds including the official directory ones");
$("fundChoice").value = String(cashIdx);
$("fundChoice").dispatchEvent(new window.Event("change"));
$("addFund").click();
const deltaIdx = App.state.funds.findIndex(f => f.name === "دلتا");
$("fundChoice").value = String(deltaIdx);
$("fundChoice").dispatchEvent(new window.Event("change"));
$("fundTypeChoice").value = "pos";
$("addFund").click();
eq($("payment_pos_" + deltaIdx) !== null, true, "correction card respects chosen issuance type");
eq($("payment_bank_" + deltaIdx) === null, true, "unselected issuance type is not asked");
$("payment_pos_" + cashIdx).value = "۱۲٬۳۴۵";
firstPayment.value = "-125";
submit("paymentForm");
phase(4);
eq($("paymentMsg").classList.contains("error"), true, "invalid amounts not silently transformed");
firstPayment.value = "";
submit("paymentForm");
phase(5);
eq(App.state.manual.find(r => r.label === "پوز صندوق نقدی").entered, 12345, "zero-payment fund override is recorded");
eq(App.state.manual.find(r => r.label === "فیش بانکی و مجازی صندوق نقدی").entered, 0, "untouched zero amount stays zero");
await upload("tktFile", "branch.csv", bytes(draftCsv));
eq($("tktMsg").textContent.includes("این فایل برنچ است"), true, "misplaced Branch recognized");
eq($("tktFileName").textContent, "فایلی انتخاب نشده", "failed CRM upload clears selected filename");
phase(5);
await upload("tktFile", "junk.xlsx", bytes("not a report"));
eq($("tktMsg").textContent.includes("ساختار"), true, "unrecognized file rejected");
phase(5);
const changeScope = (row, site, day) => row.map((cell, i) => i === 8 ? site : i === 9 ? day : cell);
const wrongTickets = [tktHeader, changeScope(tktRows[1], "تهران", "1405/09/19"), changeScope(tktRows[2], "مشهد", "1405/09/20")];
await upload("tktFile", "mismatch.xlsx", workbook(wrongTickets));
eq($("tktMsg").textContent.includes("همپوشانی ندارند"), true, "separate branch/date matches do not pass");
eq(App.state.tkts.length, 0, "mismatched tickets are not kept");
phase(5);
const validTickets = [tktHeader, ...tktRows.slice(1), ...wrongTickets.slice(1)];
await upload("tktFile", "crm.xlsx", workbook(validTickets));
phase(5);
eq($("regForm").classList.contains("hidden"), false, "registration counts are asked after CRM upload");
$("regReal").value = "1";
$("regProfit").value = "0";
submit("regForm");
phase(6);
eq($("tktFileName").textContent, "crm.xlsx", "selected CRM filename is displayed");
eq($("sReg").textContent.includes("مغایرت دارد"), true, "registration count mismatch reported");
eq($("sReg").textContent.includes("وارد نشده"), true, "blank registration count not marked as matched");
eq($("sTkts").textContent.includes("حل شده"), true, "ticket breakdown section rendered");

/* ویرایش مبالغ پس از ساخت گزارش: بازگشت با پیش‌پر و ساخت دوباره گزارش */
window.document.querySelector("#editAmountsBtn").click();
phase(4);
eq($("payment_pos_" + cashIdx).value, "12,345", "edit returns with previous amounts prefilled");
eq($("regReal").value, "1", "edit returns with registration counts prefilled");
const groupInput = $("payment_pos_" + cashIdx);
groupInput.value = "1250000";
groupInput.dispatchEvent(new window.Event("input", { bubbles: true }));
eq(groupInput.value, "1,250,000", "amount inputs group by thousands while typing");
groupInput.value = "12,345";
submit("paymentForm");
phase(5);
submit("regForm");
phase(6);
eq($("reportView").classList.contains("hidden"), false, "report re-renders after editing amounts");
eq(App.state.tkts.length, 4, "only exact CRM branch/date rows reach report");
eq($("scope").textContent.includes("وحید احمد بیگی"), true, "final report identifies confirmed recipient");
eq($("manualReport").textContent.includes("مغایرت دارد"), true, "manual exception reported");
eq($("manualReport").textContent.includes("وارد نشده"), true, "unknown amounts not marked as matched");
eq(window.document.querySelector("#sFunds").tagName, "DETAILS", "report sections are collapsible");
eq(window.document.querySelector("#sFunds").open, false, "report sections collapsed by default");
eq(window.document.querySelector("#sDisc").classList.contains("bad"), true, "mismatch section marked red");
eq(window.document.querySelector("#sFunds").classList.contains("ok"), true, "matching section marked green");
eq(window.document.querySelector("#sFunds th.num") !== null, true, "numeric table headers are left-aligned");
eq(App.buildExportSheets()[0].rows.find(r => r[0] === "گزارش‌گیرنده")[1], App.state.recipient, "recipient exported by name");
eq(window.document.querySelector("#pdfBtn") instanceof window.HTMLButtonElement, true, "PDF export button is in the report view");
eq(window.document.querySelector("#archiveListBtn").classList.contains("hidden"), true, "archive UI hidden without desktop bridge");
eq(window.document.querySelector("#hub").classList.contains("hidden"), true, "hub shown only in desktop shell");
eq(window.document.querySelector("#homeBtn").classList.contains("hidden"), true, "home button only in desktop shell");
eq(window.document.querySelector("#archiveOverlay").classList.contains("hidden"), true, "archive overlay starts hidden");
window.document.querySelector('[data-back="5"]').click();
phase(5);
eq($("report").textContent, "", "going back clears stale report");
eq($("tktFileName").textContent, "فایلی انتخاب نشده", "leaving the CRM step clears its filename");
window.document.querySelector('[data-back="4"]').click();
phase(4);
eq(Number($("payment_pos_" + cashIdx).value.replace(/[۰-۹]/g, c => c.charCodeAt(0) - 1776).replace(/[,٬]/g, "")), 12345, "return to payments preserves input");
window.document.querySelector('[data-back="3"]').click();
$("dayChoice").value = "1405/09/21";
submit("scopeForm");
phase(4);
eq(App.state.manual.length, 0, "changing date clears previous payment inputs");
eq($("paymentExtra").textContent, "", "changing date clears added funds");
window.document.querySelector('[data-back="3"]').click();
window.document.querySelector('[data-back="2"]').click();
eq($("reqFileName").textContent, "فایلی انتخاب نشده", "replacing the branch file clears its filename");
await upload("reqFile", "zero.csv", bytes(csvLines[0] + "\n9015,صدور,1,صندوق نقدی,20,آزمایشی,1111111111,1405/09/19 10:00:00,,مشهد,نقدی"));
submit("scopeForm");
phase(4);
eq(window.document.querySelectorAll("#paymentFields input").length, 0, "all-zero case shows no amount inputs unless requested");
submit("paymentForm");
phase(5);
eq(App.state.manual.every(r => r.entered === 0), true, "all-zero case records zero without producing report");
const csvTickets = [tktHeader, changeScope(tktRows[1], "شعبه مشهد", "۱۴۰۵/۹/۱۹")].map(r => r.join(",")).join("\n");
await upload("tktFile", "crm.csv", bytes(csvTickets));
phase(5);
eq($("regForm").classList.contains("hidden"), false, "reg form re-asked for the new CRM file");
submit("regForm");
phase(6);
eq(App.state.tkts.length, 1, "CRM CSV supports Persian dates and a branch prefix");

/* keep a copy for the python/openpyxl validation step */
writeFileSync("test-out.xlsx", Buffer.from(xlsxAb));
console.log(failed === 0 ? "ALL TESTS PASSED" : failed + " FAILURES");
process.exit(failed === 0 ? 0 : 1);

