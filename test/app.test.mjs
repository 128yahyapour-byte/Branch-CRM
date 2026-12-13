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
  "9001,صدور,1,\"فولاد, گنجینه\",1500000000,\"تست الف\",'0871234567',1405/09/19 10:00:00,'5729981562',مشهد,اینترنتی",
  "9003,صدور,2,اندوخته فولاد,2000000000,\"تست ب\",'0912222333',1405/09/19 10:10:00,'5729981562',مشهد,فیش بانکی",
  "9002,ابطال,1,فولاد گنجینه,50000000,\"تست الف\",'0871234567',1405/09/19 10:20:00,'5729981562',مشهد,فیش کارت‌خوان",
  ",,,,,,,,",
  "جمع,,,,,,,,",
  "\"quoted, comma\",x,1,فولاد گنجینه,1,\"تست الف\",'0871234567',1405/09/19 10:30:00,'5729981562',مشهد,اینترنتی"
].join("\r\n");
const rows = App.parseCSVText(csv);
eq(rows.length, 7, "csv row count");
eq(rows[1][3], "فولاد, گنجینه", "quoted comma field");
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
  "8001,صدور,1,فولاد گنجینه,1000000000,\"تست الف\",'0871234567',1405/09/19 11:00:00",
  "8002,ابطال,2,اندوخته فولاد,300000000,\"تست ب\",'0912222333',1405/09/19 11:10:00"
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
  ["CAS-1", "تست الف", "0871234567", "کارشناس ۱", "فولاد", "صدور / خرید", "ثبت صدور", "فعال", "مشهد", "1405/09/19 10:05:00 ق.ظ", 1500000000],
  ["CAS-2", "تست الف", "0871234567", "کارشناس ۱", "فولاد", "ابطال / فروش", "ثبت ابطال", "حل شده", "مشهد", "1405/09/19 10:25:00 ق.ظ", 50000000],
  ["CAS-3", "تست ب", "0912222333", "کارشناس ۲", "اندوخته", "صدور / خرید", "ثبت صدور", "حل شده", "مشهد", "1405/09/19 10:12:00 ق.ظ", 2000000000],
  ["CAS-4", "تست الف", "0871234567", "کارشناس ۱", "فولاد", " درصد سود", "", "حل شده", "مشهد", "1405/09/19 10:26:00 ق.ظ", ""]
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
eq(a.fundPerf.length, 2, "fund count (فولاد, گنجینه و فولاد گنجینه یک صندوق؛ اندوخته جدا)");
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
    ["CAS-9", "تست الف", "0871234567", "کارشناس ۱", "فولاد", "صدور / خرید", "ثبت صدور", "فعال", "مشهد", "1405/09/19 10:05:00 ق.ظ", 1500000000],
    ["CAS-8", "تست الف", "0871234567", "کارشناس ۱", "فولاد", "صدور / خرید", "ثبت صدور", "فعال", "مشهد", "1405/09/19 10:06:00 ق.ظ", 1500000000],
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
eq(ex.length, 10, "export sheet count");
eq(ex[0].rows[0][0], "تاریخ گزارش", "export summary first cell");

/* نرم‌گیری: کد ملی با/بدون صفر ابتدا، نام با نیم‌فاصله/فاصله، صندوق با کلمه «صندوق» */
eq(App.reconcile([{ no: "1", dir: "صدور", fund: "صندوق گنجینه", amount: 5, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "", reg: "", branch: "", name: "x" }],
  [{ id: "T1", isReg: true, dir: "صدور", nid: "0871234567", fund: "گنجینه", amount: 5, day: "1405/09/19", time: "10:00:00", owner: "", status: "", cust: "", created: "" }]).pairs.length, 1, "nid leading zero + fund short name match");
eq(App.reconcile([], [{ id: "T1", isReg: true, dir: "صدور", nid: "1", fund: "گنجینه", amount: 0, day: "", time: "", owner: "علی  احمدی", status: "", cust: "", created: "" },
  { id: "T2", isReg: true, dir: "صدور", nid: "2", fund: "گنجینه", amount: 0, day: "", time: "", owner: "علی\u200cاحمدی", status: "", cust: "", created: "" }]).expertCrm.length, 1, "owner names with ZWNJ/space merge");

/* مسیر کامل نمایش: run() نباید خطا بدهد (نام‌های تعریف‌نشده در render) */
App.state.reqs = reqs; App.state.tkts = tkts;
App.run();
const loadMsg = window.document.getElementById("loadMsg").textContent;
eq(loadMsg.includes("خطا"), false, "full render path raises no error: " + loadMsg.slice(0, 120));
eq(window.document.getElementById("report").innerHTML.length > 0, true, "report rendered");
eq(window.document.getElementById("secnav").classList.contains("hidden"), false, "section nav shown when both files loaded");
eq(window.document.querySelectorAll("#chartFunds .fund-row").length, 2, "fund chart renders one responsive row per fund");
eq(window.document.querySelectorAll("#chartExperts .expert-row").length, 2, "expert chart rows render for every CRM owner");
eq(window.document.querySelector("#chartExperts .expert-name").textContent, "کارشناس ۱", "expert chart keeps full readable name");
eq(window.document.querySelector("#sFunds th.num") !== null, true, "numeric table headers are left-aligned");

/* zero-valued POS/bank entries are omitted; mixed-fund entry totals auto-fill zero */
App.state.reqs = [
  { fund: "پوزدار", pay: "کارت‌خوان", amount: 100 },
  { fund: "بانکی", pay: "فیش بانکی", amount: 200 },
  { fund: "بدون پرداخت", pay: "نقدی", amount: 300 }
];
App.buildStep2();
const zeroFundIndex = App.state.fundList.indexOf("بدون پرداخت");
eq(window.document.getElementById("pos_" + zeroFundIndex), null, "zero POS is not asked");
eq(window.document.getElementById("bank_" + zeroFundIndex), null, "zero bank receipt is not asked");
window.confirmStep2(true);
eq(App.state.posInputs.find(x => x.fund === "بدون پرداخت").entered, 0, "zero POS is recorded automatically");
eq(App.state.bankInputs.find(x => x.fund === "بدون پرداخت").entered, 0, "zero bank amount is recorded automatically");
App.state.reqs = [{ fund: "همه صفر", pay: "نقدی", amount: 10 }];
App.buildStep2();
eq(window.document.querySelectorAll("#step2 input.mny").length, 0, "all-zero upload asks for no amounts");
eq(window.document.getElementById("final").classList.contains("hidden"), false, "all-zero upload completes report automatically");

/* keep a copy for the python/openpyxl validation step */
writeFileSync("test-out.xlsx", Buffer.from(xlsxAb));
console.log(failed === 0 ? "ALL TESTS PASSED" : failed + " FAILURES");
process.exit(failed === 0 ? 0 : 1);

