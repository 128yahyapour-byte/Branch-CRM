import { readFileSync, writeFileSync } from "fs";
import { JSDOM } from "jsdom";
import * as learnTool from "../tools/learn-kb.mjs";

const html = readFileSync("index.html", "utf8");
const dom = new JSDOM(html, { url: "https://example.com/", runScripts: "outside-only" });
const { window } = dom;
window.HTMLElement.prototype.scrollIntoView = function () {};
window.scrollTo = function () {};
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
eq(a.expertBranch[0].uniq, 2, "unique customers of the branch registrant");
eq(a.expertCrm.length, 2, "two CRM owners");
eq(a.expertCrm[0].total, 3, "owner1 tickets");
eq(a.expertCrm[0].uniq, 1, "unique customers of the CRM owner with three tickets");
eq(a.expertCrm[1].total, 1, "owner2 tickets");
eq(a.expertCrm[1].uniq, 1, "unique customers of the other CRM owner");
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

/* شمارش مشتری یکتا برای هر کارشناس: کد ملی تکراری یک بار شمرده می‌شود */
const uniqReq = (no, nid) => ({ no, dir: "صدور", fund: "گنجینه زرین شهر", amount: 100, nid, reg: "5729981562",
  day: "1405/09/19", time: "10:00:00", pay: "پوز", name: "مشتری", branch: "مشهد" });
const uniqTkt = (id, nid) => ({ id, isReg: true, dir: "صدور", nid, fund: "گنجینه", amount: 100, day: "", time: "",
  owner: "علی احمدی", status: "", cust: "", created: "" });
const rUniq = App.reconcile([uniqReq("1", "0010000001"), uniqReq("2", "0010000001"), uniqReq("3", "0020000002")], []);
eq(rUniq.expertBranch[0].uniq, 2, "a repeated customer counts once for the branch expert");
eq(rUniq.expertBranch[0].n, 3, "request count still counts every request");
const rUniqCrm = App.reconcile([], [uniqTkt("T1", "0010000001"), uniqTkt("T2", "0010000001"), uniqTkt("T3", "0020000002")]);
eq(rUniqCrm.expertCrm[0].uniq, 2, "a repeated customer counts once for the CRM expert");
eq(rUniqCrm.expertCrm[0].total, 3, "ticket count still counts every ticket");

/* export sheets build */
App.state.reqs = reqs; App.state.tkts = tkts; App.state.disc = a;
App.state.days = ["1405/09/19"]; App.state.sites = ["مشهد"]; App.state.branches = ["مشهد"];
App.state.manual = []; App.state.fundPerf = a.fundPerf; App.state.totals = a.totals;
App.state.expertBranch = a.expertBranch; App.state.expertCrm = a.expertCrm; App.state.expertCompare = a.expertCompare;
const ex = App.buildExportSheets();
eq(ex.length, new Set(ex.map(s => s.name)).size, "export sheet names are unique");
eq(ex.some(s => s.name === "چک‌لیست پیگیری"), true, "checklist sheet is exported");
eq(ex[0].rows[0][0], "تاریخ گزارش", "export summary first cell");

/* چک‌لیست پیگیری: هر مغایرت روز یک سطر پیگیری برای کارشناس مسئول آن */
App.state.selected = { branch: "مشهد", day: "1405/09/19", key: "مشهد" };
App.state.recipient = "حسین یحیی پور";
App.state.reqs = [
  { no: "7001", dir: "صدور", fund: "گنجینه زرین شهر", amount: 50000000, nid: "0871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "فیش کارت خوان", reg: "5729981562", branch: "", name: "تست الف" },
  { no: "7002", dir: "صدور", fund: "اندوخته آرمانی", amount: 30000000, nid: "0999999999", day: "1405/09/19", time: "10:10:00", created: "", pay: "پوز", reg: "5729981562", branch: "", name: "تست ج" }
];
App.state.tkts = [
  { id: "CAS-1", isReg: true, dir: "صدور", nid: "0871234567", fund: "گنجینه", amount: 40000000, day: "1405/09/19", time: "10:05:00", owner: "حسین یحیی پور", status: "حل شده", cust: "تست الف", created: "" },
  { id: "CAS-2", isReg: true, dir: "صدور", nid: "0871234567", fund: "گنجینه", amount: 40000000, day: "1405/09/19", time: "10:06:00", owner: "حسین یحیی پور", status: "فعال", cust: "تست الف", created: "" },
  { id: "CAS-9", isReg: true, dir: "ابطال", nid: "0912222333", fund: "گنجینه", amount: 70000000, day: "1405/09/19", time: "10:30:00", owner: "سعید مصدق", status: "فعال", cust: "تست ب", created: "" }
];
App.state.disc = App.reconcile(App.state.reqs, App.state.tkts);
const chkGroups = App.checklistGroups();
eq(chkGroups.length, 2, "checklist is grouped by expert");
eq(chkGroups.find(g => g.name === "حسین یحیی پور").rows.length, 3, "all kinds of one expert land in his list");
eq(chkGroups.find(g => g.name === "حسین یحیی پور").rows[0].kind, "درخواست بدون تیکت", "request-without-ticket listed first");
eq(chkGroups.find(g => g.name === "سعید مصدق").rows[0].ref, "CAS-9", "ticket id carried into the checklist row");
eq(chkGroups.find(g => g.name === "سعید مصدق").rows[0].amount, 70000000, "amount carried into the checklist row");
const chkSheet = App.buildExportSheets().find(s => s.name === "چک‌لیست پیگیری");
eq(chkSheet.rows.some(r => r[0] === "حسین یحیی پور" && r[2] === "تست الف"), true, "expert rows appear in the checklist sheet");
eq(chkSheet.rows.some(r => r[0] === "گزارش‌گیرنده" && r[1] === "حسین یحیی پور"), true, "sheet head carries the report taker");
eq(chkSheet.rows[chkSheet.rows.findIndex(r => r[0] === "کارشناس")].includes("کد ملی"), true, "checklist sheet carries the national ID column");
const chkNids = chkGroups.find(g => g.name === "حسین یحیی پور").rows.map(r => r.nid);
eq(chkNids.length === 3 && chkNids.every(n => /^\d+$/.test(n)), true, "checklist rows carry the customer national IDs");
eq(chkSheet.rows.some(r => r[0] === "حسین یحیی پور" && r[3] === chkNids[0]), true, "customer national ID is carried into the checklist sheet");
eq(chkSheet.rows[chkSheet.rows.findIndex(r => r[0] === "کارشناس")].slice(8), ["پیگیری شد", "یادداشت"], "sheet has tick and note columns");
const chkTxt = App.checklistText(chkGroups);
eq(chkTxt.includes("کد ملی: " + chkNids[0]), true, "text checklist carries the customer national ID");
eq(chkTxt.includes("[ ]"), true, "text checklist has a tick box");
eq(chkTxt.includes("یادداشت: "), true, "text checklist has a note line");
eq(chkTxt.includes("شعبه: مشهد") && chkTxt.includes("امضا: "), true, "text checklist head carries branch, date and signature line");

/* صافی و جست‌وجوی مغایرت‌ها: جعبهٔ جست‌وجو و سه فهرست کشویی روی همهٔ جدول‌ها، بدون اثر در چاپ و اکسل */
const keptFState = {
  disc: App.state.disc, totals: App.state.totals, fundPerf: App.state.fundPerf,
  expertBranch: App.state.expertBranch, expertCrm: App.state.expertCrm, expertCompare: App.state.expertCompare
};
App.state.disc = {
  reqAlone: [
    { reg: "5729981562", fund: "گنجینه", no: "8001", nid: "0871234567", cust: "تست الف", dir: "صدور", amount: 1000, pay: "پوز" },
    { reg: "5729981562", fund: "اندوخته", no: "8002", nid: "0999999999", cust: "تست ج", dir: "صدور", amount: 2000, pay: "فیش" }
  ],
  tktAlone: [
    { owner: "سعید مصدق", fund: "دلتا", id: "CAS-90", nid: "0912222333", cust: "تست ب", dir: "صدور", amount: 3000 }
  ],
  tktDup: [], tktCanceled: [], amtDiff: [], pairs: []
};
App.state.totals = { buyN: 0, buyA: 0, sellN: 0, sellA: 0, net: 0, tBuy: 0, tSell: 0 };
App.state.fundPerf = []; App.state.expertBranch = []; App.state.expertCrm = []; App.state.expertCompare = [];
App.render();
const dEl = id => window.document.getElementById(id);
eq(!!dEl("discQ"), true, "search box sits in the discrepancies header");
eq(!!dEl("discExpert") && !!dEl("discFund") && !!dEl("discType"), true, "three dropdowns (expert, fund, type) filter the tables");
eq(dEl("discCount").textContent, "نمایش ۳ از ۳ مورد", "counter reads shown of all rows");
eq(dEl("discNote").textContent.includes("خروجی چاپی و شیت‌های اکسل کامل می‌مانند"), true, "note under the tables says print and Excel stay complete");
eq(dEl("discClear").disabled, true, "clear button is off without a filter");
eq(window.document.querySelectorAll("#sDisc details.disc tbody tr").length, 3, "three discrepancy rows are rendered");
dEl("discQ").value = "تستالف";
dEl("discQ").dispatchEvent(new window.Event("input", { bubbles: true }));
const discShown = [...window.document.querySelectorAll("#sDisc details.disc tbody tr")].filter(tr => !tr.classList.contains("filt-off"));
eq(discShown.length, 1, "partial search ignores the space in the customer name");
eq(discShown[0].dataset.cust, "تست الف", "the matching customer row stays visible");
eq(dEl("discCount").textContent, "نمایش ۱ از ۳ مورد", "counter follows the filter");
eq(dEl("discClear").disabled, false, "clear button turns on with a filter");
eq(dEl("discNone").classList.contains("hidden"), true, "empty message stays hidden while a row remains");
dEl("discType").value = "tkt";
dEl("discType").dispatchEvent(new window.Event("change", { bubbles: true }));
eq(dEl("discCount").textContent, "نمایش ۰ از ۳ مورد", "type dropdown combines with the search");
eq(dEl("discNone").classList.contains("hidden"), false, "empty message appears when nothing remains");
eq(window.document.querySelectorAll("#sDisc details.disc").length, 5, "all discrepancy tables stay in the page for print and Excel");
eq(window.document.querySelectorAll("#sDisc details.disc tbody tr").length, 3, "hidden rows remain for print and Excel");
dEl("discClear").click();
eq(dEl("discCount").textContent, "نمایش ۳ از ۳ مورد", "clearing the filter shows everything again");
eq(dEl("discQ").value === "" && dEl("discType").value === "", true, "clearing resets the search box and dropdowns");
eq(dEl("discNone").classList.contains("hidden"), true, "empty message hides after clearing");
eq(dEl("discClear").disabled, true, "clear button turns off again");
dEl("discExpert").value = "سعیدمصدق";
dEl("discExpert").dispatchEvent(new window.Event("change", { bubbles: true }));
eq(dEl("discCount").textContent, "نمایش ۱ از ۳ مورد", "expert dropdown keeps only that expert's rows");
eq(window.document.querySelectorAll("#sDisc details.disc[data-kind='tkt'] tbody tr:not(.filt-off)").length, 1, "ticket-only table keeps the expert's row");
eq(window.document.querySelectorAll("#sDisc details.disc[data-kind='req'] tbody tr:not(.filt-off)").length, 0, "request-only table has nothing for that expert");
dEl("discClear").click();
dEl("discFund").value = "دلتا";
dEl("discFund").dispatchEvent(new window.Event("change", { bubbles: true }));
eq(dEl("discCount").textContent, "نمایش ۱ از ۳ مورد", "fund dropdown keeps only that fund's rows");
dEl("discClear").click();
/* جست‌وجوی کارشناس در هر بخش مغایرت: فقط برای بخش‌هایی که مورد دارند */
const secQs = [...window.document.querySelectorAll("#sDisc .disc-sec-q")];
eq(secQs.length, 2, "sections with disagreements carry their own expert search box");
eq(secQs.map(i => i.id).sort().join(","), "discSec_req,discSec_tkt", "expert search sits inside every non-empty section");
const tktSecQ = dEl("discSec_tkt");
tktSecQ.value = "سعید";
tktSecQ.dispatchEvent(new window.Event("input", { bubbles: true }));
eq(window.document.querySelectorAll("#sDisc details.disc[data-kind='tkt'] tbody tr:not(.filt-off)").length, 1, "section expert search keeps matching rows");
eq(window.document.querySelectorAll("#sDisc details.disc[data-kind='req'] tbody tr:not(.filt-off)").length, 2, "a section expert search does not filter other sections");
dEl("discClear").click();
/* جست‌وجوی بخش درخواست‌ها فقط همان بخش را صافی می‌کند و پیام خالی خودش را نشان می‌دهد */
const reqSecQ = dEl("discSec_req");
reqSecQ.value = "سعید";
reqSecQ.dispatchEvent(new window.Event("input", { bubbles: true }));
eq(window.document.querySelectorAll("#sDisc details.disc[data-kind='req'] tbody tr:not(.filt-off)").length, 0, "section expert search hides rows of another expert in that section");
eq(window.document.querySelectorAll("#sDisc details.disc[data-kind='tkt'] tbody tr:not(.filt-off)").length, 1, "rows of other sections stay visible with a section search");
eq(window.document.querySelector("#sDisc details.disc[data-kind='req'] .disc-sec-none").classList.contains("hidden"), false, "empty message shows inside the filtered section");
eq(dEl("discCount").textContent, "نمایش ۱ از ۳ مورد", "counter follows the section expert search");
eq(dEl("discClear").disabled, false, "clear button turns on with a section search");
dEl("discClear").click();
eq(dEl("discSec_req").value === "" && dEl("discSec_tkt").value === "", true, "clearing resets the section search boxes");
eq(dEl("discCount").textContent, "نمایش ۳ از ۳ مورد", "clearing the section search shows everything again");
/* کد ملی مشتری با دکمهٔ کپی در جدول‌های مغایرت، و رنگ جدا برای هر کارشناس */
eq(window.document.querySelectorAll("#sDisc tbody [data-copy]").length, 3, "every discrepancy row carries its national ID copy button");
eq(window.document.querySelector('#sDisc tbody [data-copy="0871234567"]') !== null, true, "copy button sits next to the customer national ID");
eq(window.document.querySelector("#sDisc tbody .nid-num").textContent.trim().length > 0, true, "national ID is printed in the row");
let copiedNid = "";
try {
  Object.defineProperty(window.navigator, "clipboard", { value: { writeText: t => { copiedNid = t; return Promise.resolve(); } }, configurable: true });
} catch { /* تخته‌ریز در این محیط قابل تعریف نیست */ }
const copyBtn = window.document.querySelector('#sDisc tbody [data-copy="0871234567"]');
copyBtn.click();
await new Promise(r => setTimeout(r, 0));
eq(copiedNid, "0871234567", "clicking the copy icon puts the national ID on the clipboard");
eq(dEl("exportMsg").textContent.includes("کپی شد: 0871234567"), true, "copying the national ID is confirmed");
eq(copyBtn.classList.contains("done"), true, "the copy button is marked done after copying");
/* دو خط آمادهٔ گزارش در سرصفحه: تاریخ و شعبه، و تعداد مشتری — هر کدام با کلید کپی جداگانه */
const repCopyRows = [...window.document.querySelectorAll("#repCopy .rep-copy-row")];
eq(repCopyRows.length, 2, "report heading shows two ready-made lines");
const repDayLine = repCopyRows[0].querySelector(".rep-copy-text").textContent;
eq(repDayLine.startsWith("گزارش تاریخ روز ") && repDayLine.includes("به تاریخ ۱۴۰۵/۰۹/۱۹ شعبه مشهد"), true, "first line carries report weekday, date and branch");
eq(repCopyRows[1].querySelector(".rep-copy-text").textContent, "تعداد مشتری: ۲", "second line carries the customer count");
const repCopyBtns = [...window.document.querySelectorAll("#repCopy .rep-copy-btn")];
eq(repCopyBtns.length, 2, "each report line has its own copy button");
copiedNid = "";
repCopyBtns[1].click();
await new Promise(r => setTimeout(r, 0));
eq(copiedNid, "تعداد مشتری: ۲", "copy button of the customer count copies only that line");
const expChips = [...window.document.querySelectorAll("#sDisc tbody .exp-chip")];
eq(expChips.length, 3, "expert column shows a colour chip per expert");
eq(new Set(expChips.map(c => [...c.classList].find(x => x.startsWith("exp-t")))).size, 2, "two experts get two different colours");
/* سند پیگیری: ستون کد ملی با کپی، و رنگ جدا برای بخش هر کارشناس */
const tGroups = App.checklistGroups();
eq(tGroups.length, 2, "follow-up checklist groups the day by expert");
eq(tGroups.find(g => g.name === "حسین یحیی پور").rows[0].nid, "0871234567", "checklist row carries the customer national ID");
const cTmp = window.document.createElement("div");
cTmp.innerHTML = App.checklistHtml(tGroups);
eq(cTmp.textContent.includes("کد ملی"), true, "follow-up document has the national ID column");
eq(cTmp.querySelectorAll("tbody .copy-nid").length, 3, "every follow-up row has its national ID copy button");
const cSecs = [...cTmp.querySelectorAll(".chk-expert-sec")];
eq(cSecs.length, 2, "follow-up document has one section per expert");
eq(new Set(cSecs.map(s => [...s.classList].find(x => x.startsWith("exp-t")))).size, 2, "two experts get two different section colours");
/* خروجی PDF گزارش افقی (لندسکیپ) است */
eq(html.includes("@page landscape") && html.includes("body.printing-report { page: landscape; }"), true, "report PDF prints landscape");
/* یادداشت پیگیری روی هر مغایرت: دکمه در هر سطر، ذخیره در localStorage، سند پیگیری، اکسل و بایگانی */
eq(window.document.querySelectorAll("#sDisc tbody [data-note-btn]").length, 3, "every discrepancy row carries a follow-up note button");
const notedRow = () => window.document.querySelector('#sDisc tbody tr[data-cust="تست الف"]');
eq(notedRow() !== null, true, "the customer row is found for the note");
notedRow().querySelector("[data-note-btn]").click();
const noteInput = notedRow().querySelector(".note-input");
eq(!!noteInput, true, "the note button opens a short note box in the row");
noteInput.value = "پیگیری با مشتری انجام شد";
notedRow().querySelector("[data-note-save]").click();
const savedNotes = JSON.parse(window.localStorage.getItem("gozareshgiri-disc-notes") || "{}");
const savedNoteKeys = Object.keys(savedNotes);
eq(savedNoteKeys.length, 1, "the note is stored under gozareshgiri-disc-notes");
eq(savedNoteKeys[0].includes("مشهد") && savedNoteKeys[0].includes("1405/09/19") && savedNoteKeys[0].includes("0871234567") && savedNoteKeys[0].endsWith("|req"), true, "the note key is built from report, branch, date, customer and discrepancy type");
eq(savedNotes[savedNoteKeys[0]], "پیگیری با مشتری انجام شد", "the short note text is kept");
eq(notedRow().classList.contains("note-on"), true, "the row with a note is marked");
eq(notedRow().querySelector(".note-text").textContent, "پیگیری با مشتری انجام شد", "the note shows in the row");
const tGroups2 = App.checklistGroups();
eq(tGroups2.find(g => g.name === "حسین یحیی پور").rows.some(r => r.name === "تست الف" && r.note === "پیگیری با مشتری انجام شد"), true, "the note rides with the checklist row");
const cTmp2 = window.document.createElement("div");
cTmp2.innerHTML = App.checklistHtml(tGroups2);
const chkNoteRows = [...cTmp2.querySelectorAll(".chk-note-row")];
eq(chkNoteRows.length, 1, "the printed checklist shows the note under its row");
eq(chkNoteRows[0].textContent.includes("پیگیری با مشتری انجام شد"), true, "the printed checklist carries the note text");
const noteSheet = App.buildExportSheets().find(s => s.name === "چک‌لیست پیگیری");
eq(noteSheet.rows.some(r => r[0] === "حسین یحیی پور" && r[2] === "تست الف" && r[9] === "پیگیری با مشتری انجام شد"), true, "the checklist sheet carries the note in its own column");
const noteArc = [
  { id: "nA", branch: "مشهد", day: "1405/09/19", recipient: "وحید احمد بیگی", savedAt: "2025-12-21T10:00:00Z", metrics: { issues: 1, buyA: 1000, sellA: 0, net: 1000, uniCrm: 1, uniBranch: 1 } },
  { id: "nB", branch: "مشهد", day: "1405/09/18", recipient: "وحید احمد بیگی", savedAt: "2025-12-20T10:00:00Z", metrics: { issues: 2, buyA: 2000, sellA: 0, net: 2000, uniCrm: 1, uniBranch: 1 } }
];
const noteCmp = App.archiveCompareRows(noteArc[0], noteArc[1], noteArc);
eq(noteCmp.find(r => r.label === "یادداشت‌ها").a.includes("پیگیری با مشتری انجام شد"), true, "archive comparison reads the saved note of the report");
eq(noteCmp.find(r => r.label === "یادداشت‌ها").b, "—", "the other report has no note");
const noteMonth = App.archiveMonthHtml({ label: "آذر ۱۴۰۵", items: noteArc });
eq(noteMonth.includes("پیگیری با مشتری انجام شد"), true, "archive branch view shows the saved notes");
eq(noteMonth.includes("data-del"), false, "archive rows carry no delete button — nothing is ever deleted");
window.document.querySelector("#hubSettings").click();
await new Promise(r => setTimeout(r, 0));
eq(window.document.querySelector("#hubClearArchive"), null, "settings no longer offer clearing the archive");
window.localStorage.removeItem("gozareshgiri-disc-notes");
App.state.disc = keptFState.disc; App.state.totals = keptFState.totals; App.state.fundPerf = keptFState.fundPerf;
App.state.expertBranch = keptFState.expertBranch; App.state.expertCrm = keptFState.expertCrm; App.state.expertCompare = keptFState.expertCompare;
App.state.discFilter = { q: "", expert: "", fund: "", type: "" };
App.state.selected = null;
App.state.recipient = "";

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
/* قالب تازهٔ خروجی CRM: سطح دوِ ثبت‌نام «ثبت نام» است؛ حقیقی/حقوقی با کد ملی (حقوقی بدون کد ملی) تفکیک می‌شود */
const regWb2 = App.writeXlsx([{ name: "s", rows: [["(تغییر ندهید) مورد", "سطح یک", "سطح دو", "سطح سه", "صندوق", "وضعیت", "کد ملی (مشتری) (شخص)", "مالک", "تاریخ ایجاد", "مشتری"],
  ["N1", "ثبت نام و پروفایل", "ثبت نام", "", "", "حل شده", "1111111111", "x", "1405/09/19 09:00:00 ق.ظ", "الف"],
  ["N2", "ثبت نام و پروفایل", "ثبت نام", "", "", "حل شده", "2222222222", "x", "1405/09/19 09:05:00 ق.ظ", "ب"],
  ["N3", "ثبت نام و پروفایل", "ثبت نام", "", "", "حل شده", "3333333333", "x", "1405/09/19 09:10:00 ق.ظ", "ج"],
  ["N4", "ثبت نام و پروفایل", "ثبت نام", "", "", "حل شده", "4444444444", "x", "1405/09/19 09:15:00 ق.ظ", "د"],
  ["N5", "ثبت نام و پروفایل", "ثبت نام", "", "", "حل شده", "5555555555", "x", "1405/09/19 09:20:00 ق.ظ", "ه"],
  ["N6", "ثبت نام و پروفایل", "ثبت نام", "", "", "حل شده", "6666666666", "x", "1405/09/19 09:25:00 ق.ظ", "و"],
  ["N7", "ثبت نام و پروفایل", "ثبت نام", "", "", "حل شده", "", "x", "1405/09/19 09:30:00 ق.ظ", "ز"],
  ["P1", "ثبت نام و پروفایل", "تکمیل پروفایل", "", "", "حل شده", "7777777777", "x", "1405/09/19 09:35:00 ق.ظ", "ح"]
]}]);
App.state.tkts = App.parseTicketsWb(await App.parseXLSXBuffer(regWb2));
eq(JSON.stringify(App.regBasisCounts()), JSON.stringify({ real: 6, legal: 1, profit: 0 }), "new CRM export: ثبت نام level-two counted, legal by empty nid, profile tasks excluded");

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
/* صدور در صندوق دیگر: درخواست برنچ (حتی اینترنتی) و تیکت CRM همان مشتری و همان جهت، ولی صندوق متفاوت —
   هر دو سمت مغایرت می‌شوند و هر سطر به صندوق سمت دیگر ارجاع می‌خورد */
const xf = App.reconcile(
  [{ no: "1", dir: "صدور", fund: "تداوم اطمینان تمدن", amount: 150000000, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "اینترنتی", reg: "", branch: "", name: "x" }],
  [{ id: "T1", isReg: true, dir: "صدور", nid: "0871234567", fund: "گنجینه", amount: 150000000, day: "1405/09/19", time: "10:05:00", owner: "", status: "", cust: "", created: "" }]);
eq(xf.reqAlone.length, 1, "cross-fund request is flagged in the branch list too");
eq(xf.tktAlone.length, 1, "cross-fund ticket stays flagged in the CRM list");
eq(xf.pairs.length, 0, "cross-fund never pairs");
eq(xf.reqAlone[0].__crossFund, "گنجینه", "request references the ticket's fund");
eq(xf.tktAlone[0].__crossFund, "تداوم اطمینان تمدن", "ticket references the request's fund");
const xg = App.reconcile(
  [{ no: "1", dir: "صدور", fund: "گنجینه زرین شهر", amount: 5, nid: "871234567", day: "1405/09/19", time: "10:00:00", created: "", pay: "فیش کارت‌ خوان", reg: "", branch: "", name: "x" }],
  [{ id: "T1", isReg: true, dir: "صدور", nid: "0871234567", fund: "گنجینه", amount: 5, day: "1405/09/19", time: "10:05:00", owner: "", status: "", cust: "", created: "" }]);
eq(xg.pairs.length, 1, "matching funds still pair");
eq(xg.reqAlone.length, 0, "matching funds never trigger the cross-fund rule");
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
eq(window.document.querySelector("#hub").classList.contains("hidden"), false, "the hub is the first screen in browsers too, not only in the desktop shell");
eq(window.document.querySelector("#wizard").classList.contains("hidden"), true, "the report wizard waits behind the hub at start");
eq(window.document.querySelector("#homeBtn").hidden, true, "home button only in desktop shell");
eq(window.document.querySelector("#archiveOverlay"), null, "old archive overlay is gone; the archive is a branch view in the hub");
eq(window.document.querySelector("#arcBranch"), null, "branch archive view is not built outside the desktop shell");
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

/* چک‌لیست پیگیری از دکمهٔ بخش مغایرت‌ها: سند چاپی با جای علامت زدن و سطر یادداشت */
const chkBtn = window.document.querySelector("#checklistBtn");
eq(chkBtn instanceof window.HTMLButtonElement, true, "checklist button is in the discrepancies section");
eq(chkBtn.textContent.trim(), "چک‌لیست پیگیری", "checklist button label");
chkBtn.click();
const chkOverlay = window.document.querySelector("#checklistOverlay");
const chkBody = window.document.querySelector("#checklistBody");
eq(chkOverlay.classList.contains("hidden"), false, "checklist document opens");
eq(chkBody.querySelectorAll("tbody tr").length, 1, "one row per mismatch of the day");
eq(chkBody.querySelectorAll("tbody input[type=checkbox]").length, 1, "every row has its own tick box");
eq(chkBody.querySelectorAll("td.chk-memo").length, 1, "every row has its own note line");
eq(chkBody.textContent.includes("کد ملی"), true, "checklist document shows the national ID column");
eq(chkBody.querySelectorAll("tbody .nid-cell").length, 1, "every checklist row shows the customer national ID cell");
eq(chkBody.textContent.includes("شعبه: مشهد"), true, "document head shows the branch");
eq(chkBody.textContent.includes("گزارش‌گیرنده: " + App.state.recipient), true, "document head shows the report taker");
eq(chkBody.textContent.includes("امضای گزارش‌گیرنده"), true, "document head has a signature line");
eq(chkBody.textContent.includes("کارشناس: کارشناس ۱"), true, "mismatches are listed under their expert");
window.document.querySelector("#checklistClose").click();
eq(chkOverlay.classList.contains("hidden"), true, "checklist document closes");

/* تاریخ شمسی: رفت‌وبرگشت روزها */
eq(App.jAddDays("1405/09/19", 0), "1405/09/19", "same day stays put");
eq(App.jAddDays("1405/09/19", 1), "1405/09/20", "next day");
eq(App.jAddDays("1405/09/19", 30), "1405/10/19", "crosses a 30-day month");
eq(App.jAddDays("1405/09/19", -19), "1405/08/30", "goes back over the month start");
eq(App.jAddDays("1405/01/31", 1), "1405/02/01", "first half month end");
eq(App.jAddDays("1405/06/31", 1), "1405/07/01", "second half month start");
eq(App.jAddDays("1405/01/01", 186), "1405/07/01", "six months are 186 days");
eq(App.jAddDays("", 5), "", "unknown date stays unknown");
let walk = "1405/09/19", roundTripOk = true;
for (let i = 0; i < 400; i++) {
  const next = App.jAddDays(walk, 1);
  if (App.jAddDays(next, -1) !== walk) roundTripOk = false;
  walk = next;
}
eq(roundTripOk, true, "400 consecutive days round-trip");

/* روند ۳۰ روزهٔ شعبه برداشته شده: نه بخشی در گزارش، نه پیوندی در ناوبری و نه شیتی در اکسل */
eq(window.document.querySelectorAll("#sTrend").length, 0, "the 30-day trend section is gone from the report");
eq(window.document.querySelectorAll("#trendBox").length, 0, "the trend chart box is gone");
eq(window.document.querySelectorAll('#secnav a[href="#sTrend"]').length, 0, "no section-nav link to the trend");
eq(window.document.querySelector("#report").textContent.includes("روند ۳۰ روزه"), false, "the report no longer mentions the 30-day trend");
eq(App.buildExportSheets().some(s => s.name === "روند ۳۰ روزه"), false, "the trend sheet is gone from the export");
eq(App.buildExportSheets().some(s => s.name === "جمع‌بندی ماهانه"), true, "the monthly summary sheet is still exported");

/* جمع‌بندی ماهانهٔ شعبه: از گزارش‌های بایگانی‌شدهٔ شعبه‌های همین گزارش (اکسل همان بسته + معیارهای قدیمی) */
const monBare = s => String(s ?? "").replace(/[\s\u200c\u200d\u200e\u200f]/g, "");
const monXlsx = App.writeXlsx([
  { name: "عملکرد صندوق", rows: [
    ["صندوق", "صدور (تعداد)", "مبلغ صدور", "ابطال (تعداد)", "مبلغ ابطال", "خالص", "پوز (کارت‌خوان)", "تیکت صدور", "تیکت ابطال"],
    ["صندوق الف", 5, 500000000, 1, 100000000, 400000000, 0, 0, 0],
    ["صندوق ب", 2, 200000000, 0, 0, 200000000, 0, 0, 0],
    ["جمع کل", 7, 700000000, 1, 100000000, 600000000, 0, 0, 0]
  ]},
  { name: "کارشناسان برنچ", rows: [
    ["کارشناس", "کد ملی", "کل درخواست", "صدور (تعداد)", "مبلغ صدور", "ابطال (تعداد)", "مبلغ ابطال", "خالص"],
    ["کارشناس الف", "1582196575", 3, 5, 500000000, 1, 100000000, 400000000],
    ["کارشناس ب", "1583181415", 1, 2, 200000000, 0, 0, 200000000]
  ]}
]);
const monXlsxB64 = Buffer.from(monXlsx).toString("base64");
const arcMonItems = [
  { id: "m1", branch: "مشهد", day: "1405/09/19", savedAt: "2025-12-21T10:00:00Z", issues: 3, xlsx: monXlsxB64,
    metrics: { issues: 3, buyN: 7, buyA: 700000000, sellN: 1, sellA: 100000000, expert: "کارشناس الف", expertN: 2, fund: "صندوق الف", fundN: 2 } },
  { id: "m2", branch: "مشهد", day: "1405/09/17", savedAt: "2025-12-19T10:00:00Z", issues: 2,
    metrics: { issues: 2, buyN: 1, buyA: 100000000, sellN: 0, sellA: 0, expert: "کارشناس ب", expertN: 1, fund: "صندوق ب", fundN: 1 } },
  { id: "m3", branch: "مشهد", day: "1405/08/29", savedAt: "2025-11-20T10:00:00Z", issues: 4, xlsx: monXlsxB64,
    metrics: { issues: 4, buyN: 7, buyA: 700000000, sellN: 1, sellA: 100000000, expert: "کارشناس الف", expertN: 3, fund: "صندوق الف", fundN: 3 } },
  { id: "m4", branch: "تهران", day: "1405/09/18", savedAt: "2025-12-20T10:00:00Z", issues: 1 }
];
const arcMonMeh = arcMonItems.filter(i => i.branch === "مشهد");
const arcMonthSum = await App.monthSummaryOfBranch("مشهد", arcMonMeh, "1405/09/19");
eq(arcMonthSum.months.length, 2, "one row-group per month of the branch");
eq(arcMonthSum.months[0].label, "آذر ۱۴۰۵", "newest month comes first");
eq(arcMonthSum.months[0].issues, 5, "month mismatches are summed over the archived reports");
eq(arcMonthSum.months[0].missing, 17, "month counts the days without a report up to the report day");
eq(arcMonthSum.months[0].lastDay, "1405/09/19", "month carries its last reported day");
const arcFundRow = name => arcMonthSum.months[0].funds.find(f => f.name === name);
const arcExpertRow = name => arcMonthSum.months[0].experts.find(e => e.name === name);
eq(!!arcFundRow("صندوق الف"), true, "fund rows come from the archived workbook");
eq(arcFundRow("صندوق الف").buyN, 5, "fund issuance count comes from the archived workbook");
eq(arcFundRow("صندوق الف").buyA, 500000000, "fund issuance amount comes from the archived workbook");
eq(arcFundRow("صندوق الف").sellN, 1, "fund redemption count comes from the archived workbook");
eq(arcFundRow("صندوق الف").sellA, 100000000, "fund redemption amount comes from the archived workbook");
eq(arcFundRow("صندوق ب").buyN, 3, "legacy package adds its day totals to the same fund");
eq(arcFundRow("صندوق ب").buyA, 300000000, "legacy package amount adds to the same fund");
eq(arcMonthSum.months[0].funds[0].name, "صندوق الف", "funds are sorted by turnover");
eq(!!arcExpertRow("کارشناس الف"), true, "expert rows come from the archived workbook");
eq(arcExpertRow("کارشناس الف").buyN, 5, "expert issuance count comes from the archived workbook");
eq(arcExpertRow("کارشناس الف").sellA, 100000000, "expert redemption amount comes from the archived workbook");
eq(arcExpertRow("کارشناس ب").buyN, 3, "legacy package adds its day totals to the same expert");
eq(arcExpertRow("کارشناس ب").buyA, 300000000, "legacy package amount adds to the same expert");
eq(arcMonthSum.months[1].label, "آبان ۱۴۰۵", "older month follows");
eq(arcMonthSum.months[1].missing, 29, "older month counts its whole-month days without a report");
eq((await App.monthSummaryOfBranch("تهران", [], "1405/09/19")).months.length, 0, "a branch without archived reports has no month rows");
const arcMonBranches = await App.monthSummaryFromItems(["مشهد", "تهران"], [arcMonItems[0]], "1405/09/19");
eq(arcMonBranches.length, 2, "every branch of the report gets its own group");
eq(arcMonBranches[1].months.length, 0, "a branch without archived reports stays empty");
eq((await App.readMonthSummary()).source, "unavailable", "without the desktop bridge the archive is reported unavailable");

App.state.monthSummary = { stamp: "x", source: "archive", branches: [arcMonthSum, { branch: "تهران", months: [] }] };
const monSheets = App.buildExportSheets();
const monSheet = monSheets.find(s => monBare(s.name) === monBare("جمع‌بندی ماهانه"));
eq(!!monSheet, true, "monthly summary sheet is exported");
eq(monBare(monSheet.rows[0][0]).includes(monBare("جمع‌بندی ماهانه")), true, "monthly sheet carries its title");
eq(monSheet.rows.some(r => r[0] === "شعبه" && r[1] === "مشهد"), true, "monthly sheet names the branch");
eq(monSheet.rows.some(r => r[0] === "ماه" && r[1] === "آذر ۱۴۰۵" && r[2] === "جمع مغایرت" && r[3] === 5), true, "month row carries the mismatches");
eq(monSheet.rows.some(r => r[0] === "ماه" && r[1] === "آذر ۱۴۰۵" && r[4] === "روزهای بدون گزارش" && r[5] === 17), true, "month row carries the days without a report");
eq(monSheet.rows.some(r => r[0] === "ماه" && r[1] === "آذر ۱۴۰۵" && r[6] === "آخرین روز" && r[7] === "1405/09/19"), true, "month row carries the last day");
eq(monSheet.rows.some(r => r[0] === "صندوق الف" && r[1] === 5 && r[2] === 500000000 && r[3] === 1 && r[4] === 100000000), true, "fund row carries the counts and amounts");
eq(monSheet.rows.some(r => r[0] === "کارشناس الف" && r[1] === 5 && r[2] === 500000000 && r[3] === 1 && r[4] === 100000000), true, "expert row carries the counts and amounts");
eq(monSheet.rows.some(r => monBare(r[0]).includes(monBare("بایگانی‌ای برای این شعبه نیست"))), true, "branch without archived reports gets the clear note");
eq(monSheets.some(s => s.name === "خلاصه") && monSheets.some(s => s.name === "کارنامه تیکت"), true, "other sheets stay as they are");
App.state.monthSummary = { stamp: "x", source: "unavailable", branches: [] };
const monOff = App.buildExportSheets().find(s => monBare(s.name) === monBare("جمع‌بندی ماهانه"));
eq(monOff.rows.length, 2, "sheet stays short when the archive is unavailable");
eq(monBare(monOff.rows[1][0]).includes(monBare("بایگانی‌ای برای این شعبه نیست")), true, "unavailable archive carries the clear note");
App.state.monthSummary = null;

/* معیارهای روزانهٔ گزارش از مغایرت‌های همین روز (با بازگرداندن وضعیت پیشین) */
const keptDisc = App.state.disc, keptTotals = App.state.totals;
App.state.disc = {
  reqAlone: [{ reg: "5729981562", fund: "گنجینه" }],
  tktAlone: [{ owner: "سعید مصدق", fund: "دلتا" }],
  tktDup: [{ owner: "سعید مصدق", fund: "دلتا" }],
  amtDiff: [], pairs: []
};
App.state.totals = { buyA: 2500, sellA: 700 };
const todayMetrics = App.trendMetrics();
eq(todayMetrics.issues, 3, "day metrics count every mismatch");
eq(todayMetrics.buyA, 2500, "day metrics carry the issuance sum");
eq(todayMetrics.sellA, 700, "day metrics carry the redemption sum");
eq(todayMetrics.expert, "سعید مصدق", "day metrics pick the expert with most mismatches");
eq(todayMetrics.expertN, 2, "day metrics count that expert");
eq(todayMetrics.fund, "دلتا", "day metrics pick the fund with most mismatches");
App.state.disc = keptDisc; App.state.totals = keptTotals;

/* بخش روند در گزارش دیگر نیست */
eq(window.document.querySelectorAll("#sTrend").length, 0, "trend section is not rendered in the report");
eq(window.document.querySelectorAll('#secnav a[href="#sTrend"]').length, 0, "section nav has no link to the trend");

/* بایگانی شعبه: فهرست ماهانه، ستون‌های گزارش و مقایسهٔ دو روز */
eq(App.archiveMonthLabel("1405/09/19"), "آذر ۱۴۰۵", "archive month label is the Persian month and year");
eq(App.archiveMonthLabel("1405/01/05"), "فروردین ۱۴۰۵", "archive month label for the first month");
eq(App.archiveMonthLabel(""), "بدون تاریخ", "archive month label without a date");
const arcItems = [
  { id: "a2", branch: "مشهد", day: "1405/09/19", recipient: "وحید احمد بیگی", savedAt: "2025-12-21T10:00:00Z",
    metrics: { issues: 5, reqAlone: 3, tktAlone: 1, tktDup: 0, amtDiff: 1, buyA: 500000000, sellA: 100000000, net: 400000000, uniCrm: 12, uniBranch: 14 } },
  { id: "a1", branch: "مشهد", day: "1405/09/18", recipient: "وحید احمد بیگی", savedAt: "2025-12-20T10:00:00Z",
    metrics: { issues: 8, reqAlone: 4, tktAlone: 2, tktDup: 1, amtDiff: 1, buyA: 400000000, sellA: 250000000, net: 150000000, uniCrm: 9, uniBranch: 11 } },
  { id: "a3", branch: "مشهد", day: "1405/10/02", recipient: "سعید مصدق", savedAt: "2025-12-22T10:00:00Z",
    metrics: { issues: 0, reqAlone: 0, tktAlone: 0, tktDup: 0, amtDiff: 0, buyA: 1200000000, sellA: 0, net: 1200000000, uniCrm: 20, uniBranch: 22 } },
  { id: "b1", branch: "تهران", day: "1405/09/19", recipient: "کارشناس تهران", savedAt: "2025-12-21T09:00:00Z", metrics: null }
];
const arcMonths = App.archiveMonths(arcItems, App.branchKey("مشهد"));
eq(arcMonths.length, 2, "reports are grouped by month for the chosen branch");
eq(arcMonths[0].label, "دی ۱۴۰۵", "newest month comes first");
eq(arcMonths[1].items.map(i => i.id), ["a2", "a1"], "days inside a month are newest first");
eq(App.archiveMonths(arcItems, App.branchKey("تهران")).length, 1, "another branch keeps its own months");
eq(App.archivePrevItem(arcItems.find(i => i.id === "a2"), arcItems).id, "a1", "previous day is the closest earlier report of the branch");
eq(App.archivePrevItem(arcItems.find(i => i.id === "a1"), arcItems), null, "the oldest report has no previous day");
/* ساعت گزارش‌گیری، کادر مجزای هر روز و شمارش گزارش‌های امروز */
const timeArc = [
  { id: "t1", branch: "مشهد", day: "1405/09/19", recipient: "الف", savedAt: "2025-12-21T10:00:00Z", metrics: { issues: 1, buyA: 10, sellA: 0, net: 10 } },
  { id: "t2", branch: "مشهد", day: "1405/09/19", recipient: "ب", savedAt: "2025-12-21T11:30:00Z", metrics: { issues: 2, buyA: 20, sellA: 0, net: 20 } },
  { id: "t3", branch: "مشهد", day: "1405/09/18", recipient: "ج", savedAt: "2025-12-20T09:00:00Z", metrics: { issues: 3, buyA: 30, sellA: 0, net: 30 } }
];
const timeMonth = App.archiveMonthHtml({ label: "آذر ۱۴۰۵", items: timeArc });
eq((timeMonth.match(/class="arc-day(?=[ "])/g) || []).length, 2, "each report day gets its own card in past reports");
eq(timeMonth.includes("۲ بار گزارش‌گیری برای این روز"), true, "a day card counts how many reports were prepared for that day");
const expectedSavedTime = App.archiveSavedTime(timeArc[0]);
eq(expectedSavedTime.length > 0 && timeMonth.includes(expectedSavedTime), true, "report time is shown in the past reports list");
const todayArchiveKey = App.todayJalaliKey();
const nowIso = new Date().toISOString();
const todayArc = [
  { id: "d1", branch: "مشهد", day: todayArchiveKey, recipient: "الف", savedAt: nowIso, metrics: { issues: 0 } },
  { id: "d2", branch: "مشهد", day: todayArchiveKey, recipient: "ب", savedAt: nowIso, metrics: { issues: 0 } }
];
const todayInfo = App.archiveTodayInfo(todayArc, "مشهد");
eq(todayInfo.count, 2, "system counts reports prepared today");
eq(todayInfo.repeatedCount, 2, "repeated reports of the same day are detected today");
eq(todayInfo.repeatedDay, todayArchiveKey, "repeated report day is today's report date");
eq(App.archiveTodayInfo(todayArc, "تهران").count, 0, "today's report count is per branch");

const arcCmp = App.archiveCompareRows(arcItems.find(i => i.id === "a2"), arcItems.find(i => i.id === "a3"), arcItems);
const arcRow = label => arcCmp.find(r => r.label === label);
eq(arcCmp.length, 11, "comparison rows cover mismatches, turnover, customers, changes and notes");
eq(arcRow("تعداد مغایرت").a, "۵", "mismatch count of the first report");
eq(arcRow("تعداد مغایرت").b, "۰", "mismatch count of the second report");
eq(arcRow("جمع صدور").a, App.money(500000000), "issuance total of the first report");
eq(arcRow("جمع ابطال").b, App.money(0), "redemption total of the second report");
eq(arcRow("گردش خالص (صدور − ابطال)").a, App.money(400000000), "net turnover of the first report");
eq(arcRow("مشتریان یکتا در CRM").a, "۱۲", "unique CRM customers of the first report");
eq(arcRow("مشتریان یکتا در برنچ").b, "۲۲", "unique branch customers of the second report");
eq(arcRow("ترکیب مغایرت‌ها").a.includes("درخواست بدون تیکت ۳"), true, "mismatch mix is spelled out");
const arcIssueChange = arcRow("تغییر مغایرت نسبت به روز قبل").a;
eq(arcIssueChange.includes("۳"), true, "mismatch change shows the three-mismatch drop");
eq(/^[−-]/.test(arcIssueChange), true, "a drop carries a minus sign");
eq(arcIssueChange.includes("۱۴۰۵/۰۹/۱۸"), true, "change names the previous day");
eq(arcRow("تغییر جمع صدور نسبت به روز قبل").a.includes("+"), true, "issuance change is signed");
eq(arcRow("تغییر جمع صدور نسبت به روز قبل").a.includes("۲۵٪"), true, "issuance change carries a percentage");
const arcOldest = App.archiveCompareRows(arcItems.find(i => i.id === "a1"), arcItems.find(i => i.id === "a2"), arcItems);
eq(arcOldest.find(r => r.label === "تغییر مغایرت نسبت به روز قبل").a, "—", "the oldest report of a branch has no change to compare");
const arcNoMetric = App.archiveCompareRows(arcItems.find(i => i.id === "b1"), arcItems.find(i => i.id === "a2"), arcItems);
eq(arcNoMetric.find(r => r.label === "جمع صدور").a, "—", "a package without numbers shows no turnover");
/* بستهٔ قدیمی‌تر که فقط تعداد مغایرت را دارد: همان ستون ساخته می‌شود، بقیه «نامعلوم» */
const arcLegacy = { id: "old", branch: "مشهد", day: "1405/08/11", recipient: "کارشناس قدیمی", issues: 3 };
eq(App.archiveIssueCount(arcLegacy), 3, "mismatch count is read from the package itself");
eq(App.archiveIssueCount(arcItems.find(i => i.id === "a2")), 5, "mismatch count comes from the stored metrics");
eq(App.archiveIssueCount({}), null, "a package without any count stays unknown");
const arcLegacyCmp = App.archiveCompareRows(arcLegacy, arcItems.find(i => i.id === "a2"), arcItems.concat([arcLegacy]));
eq(arcLegacyCmp.find(r => r.label === "تعداد مغایرت").a, "۳", "legacy package still reports its mismatch count");
eq(arcLegacyCmp.find(r => r.label === "جمع صدور").a, "—", "legacy package has no turnover to show");
eq(arcLegacyCmp.find(r => r.label === "مشتریان یکتا در CRM").b, "۱۲", "newer package still shows its unique customers");

/* اعداد بایگانی از گزارش باز: مغایرت‌ها، گردش، مشتریان یکتا و تفکیک مغایرت‌ها */
const keptArcDisc = App.state.disc, keptArcTotals = App.state.totals, keptArcTkts = App.state.tkts, keptArcReqs = App.state.reqs;
App.state.disc = { reqAlone: [{}, {}], tktAlone: [{}], tktDup: [], amtDiff: [{}], pairs: [{}] };
App.state.totals = { buyN: 3, buyA: 900000000, sellN: 1, sellA: 200000000, net: 700000000 };
App.state.tkts = [{ nid: "0871234567" }, { nid: "0871234567" }, { nid: "0912222333" }];
App.state.reqs = [{ nid: "0871234567" }, { nid: "0555555555" }];
const arcSnap = App.archiveMetricsSnapshot();
eq(arcSnap.issues, 4, "snapshot counts every mismatch");
eq(arcSnap.reqAlone + arcSnap.tktAlone + arcSnap.amtDiff, 4, "snapshot keeps the mismatch mix");
eq(arcSnap.buyA, 900000000, "snapshot keeps the issuance total for the archive list");
eq(arcSnap.uniCrm, 2, "snapshot counts unique CRM customers");
eq(arcSnap.uniBranch, 2, "snapshot counts unique branch customers");
App.state.disc = keptArcDisc; App.state.totals = keptArcTotals; App.state.tkts = keptArcTkts; App.state.reqs = keptArcReqs;

/* مقایسهٔ گزارش باز با آخرین روز بایگانی: دکمهٔ سرصفحه، بخش تاشو و جدول همان‌سبک بایگانی */
const arcPrevBtn = window.document.querySelector("#arcPrevBtn");
eq(arcPrevBtn instanceof window.HTMLButtonElement, true, "compare-with-archive button is in the report header");
eq(arcPrevBtn.disabled, true, "the button stays disabled without the desktop archive bridge");
eq(window.document.querySelectorAll("#reportToolbar #arcPrevBtn").length, 1, "the button sits in the report toolbar");
eq(window.document.querySelector("#sArcPrev").tagName, "DETAILS", "compare-with-archive part is collapsible under the header");
eq(window.document.querySelector("#sArcPrev").open, false, "the collapsible part starts closed");
eq(window.document.querySelector("#arcPrevBox").textContent.includes("مقایسه با آخرین روز بایگانی"), true, "the part invites the button before any compare");
eq(App.arcPrevLatest(arcItems, "مشهد", "1405/09/19").id, "a1", "latest older archived report of the branch is picked");
eq(App.arcPrevLatest(arcItems, "مشهد", "1405/10/02").id, "a2", "newest day before the report is picked even across months");
eq(App.arcPrevLatest(arcItems, "مشهد", "1405/09/18"), null, "a day without an older archived report stays empty");
eq(App.arcPrevLatest(arcItems, "تهران", "1405/09/19"), null, "another branch does not lend its archived reports");
eq(App.arcPrevLatest([], "مشهد", "1405/09/19"), null, "an empty archive gives no archived report");
const arcPrevLive = { branch: "مشهد", day: "1405/10/02", recipient: "حسین یحیی پور", issues: 0,
  metrics: { issues: 0, reqAlone: 0, tktAlone: 0, tktDup: 0, amtDiff: 0, buyA: 600000000, sellA: 0, net: 600000000, uniCrm: 15, uniBranch: 16 } };
const arcPrevCmp = App.arcPrevHtml(arcPrevLive, arcItems.find(i => i.id === "a2"), arcItems.concat([arcPrevLive]));
eq(arcPrevCmp.includes("<table") && arcPrevCmp.includes("تعداد مغایرت"), true, "compare table is built in the archive comparison style");
eq(monBare(arcPrevCmp).includes(monBare("ترکیب مغایرت‌ها")) && monBare(arcPrevCmp).includes(monBare("گردش خالص (صدور − ابطال)")), true, "compare table carries the same archive rows");
eq(arcPrevCmp.includes("مشتریان یکتا در CRM") && arcPrevCmp.includes("مشتریان یکتا در برنچ"), true, "compare table carries the unique customer rows");
eq(arcPrevCmp.includes("تغییر جمع صدور نسبت به روز قبل") && arcPrevCmp.includes("۲۰٪"), true, "compare table carries the change against the previous day");
eq(arcPrevCmp.includes("روز قبل ۱۴۰۵/۰۹/۱۹"), true, "change line names the previous archived day of the branch");
const arcPrevLegacyCmp = App.arcPrevHtml(arcPrevLive, arcLegacy, arcItems.concat([arcPrevLive, arcLegacy]));
eq(monBare(arcPrevLegacyCmp).includes(monBare("عددهای همین گزارش در بسته ذخیره نشده است")), true, "legacy archived report carries the clear note");

const keptPrevSel = App.state.selected, keptPrevRecipient = App.state.recipient;
App.state.selected = { branch: "مشهد", day: "1405/10/02", key: "مشهد" };
App.state.recipient = "حسین یحیی پور";
await App.refreshArcPrev(async () => arcItems);
const arcPrevBox = window.document.querySelector("#arcPrevBox");
eq(arcPrevBox.innerHTML.includes("<table"), true, "the collapsible part shows the compare table from the archive");
eq(window.document.querySelector("#sArcPrev").open, true, "the collapsible part opens with the comparison");
eq(arcItems.length, 4, "the archive data stays as it was");
App.state.selected = { branch: "مشهد", day: "1405/09/18", key: "مشهد" };
await App.refreshArcPrev(async () => arcItems);
eq(monBare(arcPrevBox.textContent).includes(monBare("گزارش بایگانی")), true, "no older archived report gives a clear message");
App.state.selected = { branch: "مشهد", day: "1405/10/02", key: "مشهد" };
await App.refreshArcPrev(async () => { throw new Error("خرابی"); });
eq(arcPrevBox.textContent.includes("خواندن آرشیو ممکن نشد"), true, "a failing archive read is reported clearly");
await App.refreshArcPrev();
eq(arcPrevBox.textContent.includes("آرشیو در این نشست در دسترس نیست"), true, "without the desktop bridge the part says the archive is unavailable");
App.state.selected = keptPrevSel; App.state.recipient = keptPrevRecipient;

/* ستون «مشتری یکتا» در جدول‌های کارشناسان برنچ و CRM و در شیت‌های اکسل همان‌ها */
const keptExpState = { expertBranch: App.state.expertBranch, expertCrm: App.state.expertCrm, expertCompare: App.state.expertCompare };
App.state.expertBranch = rUniq.expertBranch;
App.state.expertCrm = rUniqCrm.expertCrm;
App.state.expertCompare = [];
App.render();
eq(window.document.querySelector("#sExpBr thead").textContent.includes("مشتری یکتا"), true, "branch experts header names the unique customer column");
eq(window.document.querySelector("#sExpCrm thead").textContent.includes("مشتری یکتا"), true, "CRM experts header names the unique customer column");
const brCells = [...window.document.querySelectorAll("#sExpBr tbody tr")[0].children].map(td => td.textContent.trim());
eq(brCells[3], "۲", "branch experts row shows the unique customer count");
const crmCells = [...window.document.querySelectorAll("#sExpCrm tbody tr")[0].children].map(td => td.textContent.trim());
eq(crmCells[2], "۲", "CRM experts row shows the unique customer count");
const uniqSheet = name => App.buildExportSheets().find(s => monBare(s.name) === monBare(name));
eq(uniqSheet("کارشناسان برنچ").rows[0].includes("مشتری یکتا"), true, "branch experts sheet carries the unique customer column");
eq(uniqSheet("کارشناسان برنچ").rows[1].includes(2), true, "branch experts sheet carries the expert's unique count");
eq(uniqSheet("کارشناسان CRM").rows[0].includes("مشتری یکتا"), true, "CRM experts sheet carries the unique customer column");
eq(uniqSheet("کارشناسان CRM").rows[1].includes(2), true, "CRM experts sheet carries the expert's unique count");
App.state.expertBranch = keptExpState.expertBranch;
App.state.expertCrm = keptExpState.expertCrm;
App.state.expertCompare = keptExpState.expertCompare;
App.render();

/* مشتریان در انتظار طرح: اعتبارسنجی، انتقال به طرح در حال جمع‌آوری و هشدار مازاد ظرفیت */
const waitRec = (id, name, nid, amount) => ({ id, name, nid, mobile: "09123456789", amount, target: "تولیدی", note: "" });
const waitList0 = [];
eq(App.crowdWaitValidate(waitRec("w1", "", "12345", 0), waitList0).length >= 3, true, "incomplete waiting record is rejected");
eq(App.crowdWaitValidate(waitRec("w1", "مشتری", "0123456789", 100), waitList0).length, 0, "valid waiting record passes (nid leading zero ok)");
waitList0.push(waitRec("w1", "مشتری اول", "0123456789", 100));
eq(App.crowdWaitValidate(waitRec("w2", "مشتری دوم", "0123456789", 100), waitList0).length, 1, "duplicate national ID (with or without the leading zero) is rejected");
const crowdPlans = [
  { id: "p1", name: "طرح پتروشیمی آبان", status: "در حال جمع‌آوری", capacity: 500000000, raised: 300000000, investors: [] },
  { id: "p2", name: "طرح تکمیل‌شده", status: "تکمیل‌شده", capacity: 100, raised: 100, investors: [] },
  { id: "p3", name: "طرح تولیدی", status: "در حال جمع‌آوری", required: 400000000, raised: 100000000, investors: [] }
];
const waitTargets = App.crowdPlanTargets(crowdPlans);
eq(waitTargets.length, 2, "only collecting plans are transfer targets");
const t1 = waitTargets.find(t => t.id === "p1");
eq(App.crowdRemaining(t1), 200000000, "remaining capacity is capacity minus raised");
const t3 = waitTargets.find(t => t.id === "p3");
eq(App.crowdRemaining(t3), 300000000, "without capacity the required amount plays the remaining role");
const surplusBefore = 250000000 > App.crowdRemaining(t1);
eq(surplusBefore, true, "an amount above the remaining capacity triggers the surplus message");
const over = App.crowdTransferApply(crowdPlans, "p1", waitRec("w9", "مشتری مازاد", "0911111111", 250000000), "1405/10/06");
eq(over.ok, true, "surplus transfer still goes through, with the surplus shown in the panel");
eq(over.remaining, 0, "remaining capacity clamps at zero after the surplus transfer");
const transferredPlan = crowdPlans.find(p => p.id === "p1");
eq(transferredPlan.raised, 550000000, "the customer amount is added to the plan raise");
eq(transferredPlan.investors.length, 1, "the customer joins the plan investors list");
eq(transferredPlan.investors[0].nid, "0911111111", "investor carries the national ID");
eq(transferredPlan.investors[0].date, "1405/10/06", "investor carries the transfer date");
const moved = App.crowdTransferApply(crowdPlans, "p3", waitRec("w3", "مشتری سوم", "0922222222", 50000000), "1405/10/06");
eq(moved.ok && moved.planName === "طرح تولیدی", true, "transfer to the second collecting plan works");
const notFound = App.crowdTransferApply(crowdPlans, "p2", waitRec("w4", "مشتری چهارم", "0933333333", 1000), "");
eq(notFound.ok, false, "a completed plan is not a transfer target");

/* فرم مشتریان در انتظار: کد ملی ← درج خودکار از سوابق، مبدأ پول و حساب بانکی، تاریخ خودکار،
   و بروزرسانی رکورد موجود در لیست انتظار با پیام */
eq(App.ibFundBankSplit("پول آزاد").fund, "پول آزاد", "«پول آزاد» is kept as its own money source");
eq(App.ibFundBankSplit("پول آزاد").bank, "", "«پول آزاد» has no bank account of its own");
eq(App.ibFundBankSplit("ملی").bank, "بانک ملی", "a single bank name is the payout account");
eq(App.ibWaitFundRaw({ fund: "پول آزاد", bank: "بانک ملی" }), "پول آزاد - بانک ملی", "money source and bank account are combined for the investor");
eq(App.ibWaitFundBank({ fund: "گنجینه - شهر" }).bank, "بانک شهر", "a combined legacy cell splits into fund and bank");
const waitKeys = ["gozareshgiri-ibcrowd-plans", "gozareshgiri-ibcrowd-waiting", "gozareshgiri-ibcrowd-investors", "gozareshgiri-ibcrowd-seeded", "gozareshgiri-ibcrowd-seed-ver"];
const waitBackup = Object.fromEntries(waitKeys.map(k => [k, window.localStorage.getItem(k)]));
window.localStorage.setItem("gozareshgiri-ibcrowd-plans", JSON.stringify([{ id: "c1", name: "طرح یک", status: "در حال جمع‌آوری", investors: [] }]));
window.localStorage.setItem("gozareshgiri-ibcrowd-investors", JSON.stringify([
  { name: "مشتری سابقه‌دار", nid: "0012345678", mobile: "09121112233", amount: 200000000, date: "1404/01/02", fund: "گنجینه - ملت", plan: "طرح یک", planId: "c1" }
]));
window.localStorage.setItem("gozareshgiri-ibcrowd-waiting", JSON.stringify([
  { id: "w-old", name: "مشتری منتظر", nid: "0055555555", mobile: "09120000001", amount: 300000000, fund: "تداوم", bank: "بانک شهر", target: "تولیدی", date: "1404/05/01", status: "waiting", note: "" }
]));
window.localStorage.setItem("gozareshgiri-ibcrowd-seeded", "1");
window.localStorage.setItem("gozareshgiri-ibcrowd-seed-ver", "2");
const waitLook = App.ibWaitLookup("0012345678");
eq(waitLook.name, "مشتری سابقه‌دار", "lookup by national ID finds the customer in the app history");
eq(waitLook.mobile, "09121112233", "lookup gives the mobile number from history");
eq(waitLook.fund, "صندوق گنجینه زرین شهر", "lookup gives the money source fund from history");
eq(waitLook.bank, "بانک ملت", "lookup gives the bank account from history");
eq(waitLook.waiting, null, "a customer not in the waiting list has no waiting record");
const waitLook2 = App.ibWaitLookup("0055555555");
eq(waitLook2.name, "مشتری منتظر", "lookup finds a customer already in the waiting list");
eq(waitLook2.waiting && waitLook2.waiting.id, "w-old", "lookup returns the waiting record of the same national ID");
eq(App.ibWaitLookup("0000000000"), null, "an unknown national ID returns nothing");
/* شماره همراه جدا و هوشمند، و مبلغ به حروف */
eq(App.ibFormatMobile("09358424402"), "0935-842-4402", "a mobile number is shown in 4-3-4 groups with dashes");
eq(App.ibFormatMobile("9358424402"), "0935-842-4402", "a 10-digit mobile gets its zero and is grouped");
eq(App.ibFormatMobile("+989358424402"), "0935-842-4402", "a +98 mobile is normalised and grouped");
eq(App.ibMobileStatus("0935 842 4402").ok, true, "a spaced valid mobile passes the smart check");
eq(App.ibMobileStatus("0935-842-4402").ok, true, "a dash-separated valid mobile passes the smart check");
eq(App.ibMobileStatus("9358424402").ok, true, "a mobile without the leading zero passes the smart check");
eq(App.ibMobileStatus("+98 935 842 4402").ok, true, "a +98 mobile passes the smart check");
eq(App.ibMobileStatus("0935842440").ok, false, "a mobile with 10 digits is caught as wrong");
eq(App.ibMobileStatus("0935842440").message.includes("۱۱ رقم"), true, "the wrong-length message says 11 digits are needed");
eq(App.ibMobileStatus("08958424402").ok, false, "a mobile not starting with 09 is caught as wrong");
eq(App.ibMobileStatus("09558424402").ok, false, "an unknown mobile prefix is caught as wrong");
eq(App.ibMobileStatus("09000000000").ok, false, "an all-repeated mobile number is caught as wrong");
eq(App.crowdWaitValidate(waitRec("w8", "مشتری شماره بد", "0123456789", 100), []).length, 0, "a valid waiting record passes crowdWaitValidate");
eq(App.crowdWaitValidate(Object.assign(waitRec("w8", "مشتری شماره بد", "0123456789", 100), { mobile: "08951234567" }), []).length, 1, "a wrong mobile is rejected by waiting validation");
eq(App.ibAmountWords(500), "پانصد میلیون تومان", "500 million toman is written out in words");
eq(App.ibAmountWords(1.5), "یک میلیون و پانصد هزار تومان", "a fractional million amount is written out in words");
eq(App.ibAmountWords(1250), "یک میلیارد و دویست و پنجاه میلیون تومان", "a billion-scale amount is written out in words");
eq(App.ibAmountWords(""), "", "an empty amount has no words");
$("hubWait").click();
eq(!$("waitDate"), true, "the entry date is not asked from the customer anymore");
eq(!$("waitTarget"), true, "the category or target plan field is removed from the form");
eq(!!$("waitFund") && !!$("waitBank") && !!$("waitNid") && !!$("waitNote"), true, "the form keeps the money source, bank account, national ID and note");
eq(!!$("waitMobileMsg") && !!$("waitAmountWords"), true, "the form has the mobile hint and the amount words line");
eq($("waitNote").tagName, "TEXTAREA", "the note field is a larger textarea at the end of the form");
eq(!!$("waitNote").closest(".plan-wide"), true, "the note field spans the full width of the form");
eq(html.includes(".scope-fields .control, .scope-fields textarea.control { width: 100%; }"), true, "all form fields are the same width");
eq(html.includes("main { max-width: none; width: 100%;"), true, "the information window fills the screen width");
eq(html.includes("#hub .hub-card { max-width: none; width: 100%; min-height: calc(100vh - 150px);"), true, "the hub card fills the screen");
eq(readFileSync("desktop/main.js", "utf8").includes("win.maximize()"), true, "the desktop app opens full screen from the start");
/* اندازهٔ خودکار ستون‌های همهٔ جدول‌ها: هر ستون به اندازهٔ نیاز، متن بدون شکستن حروف، و resize با تغییر پنجره */
eq(typeof App.fitTableColumns === "function" && typeof App.scheduleTableFit === "function" && typeof App.initTableFitter === "function", true, "the table auto-fit helpers are exposed");
eq(html.includes(".wrap table.tfit-measure { width: max-content !important; table-layout: auto !important; }"), true, "tables are measured at their natural width");
eq(html.includes(".wrap table.tfit-done .tfit-keep { white-space: nowrap !important; }") && html.includes(".wrap table.tfit-done .tfit-wrap { white-space: normal !important; }"), true, "short columns stay one line and long-text columns may wrap at words");
eq(html.includes('window.addEventListener("resize", () => scheduleTableFit(null));') && html.includes('document.addEventListener("fullscreenchange", () => scheduleTableFit(null));'), true, "tables resize again when the window or fullscreen changes");
eq((() => { try { const t = window.document.querySelector("#planList table") || window.document.createElement("table"); App.fitTableColumns(t); return true; } catch { return false; } })(), true, "fitting a table never throws");
eq((() => { try { window.dispatchEvent(new window.Event("resize")); return true; } catch { return false; } })(), true, "a window resize schedules the tables again");
/* فضای اضافهٔ حالت فول‌اسکرین بین ستون‌ها تقسیم می‌شود و هیچ ستونی از نیازش کوچک‌تر نمی‌ماند */
const fitWide = App.fitColumnWidths([100, 200, 100], 800, [false, true, false]);
eq(fitWide.fits, true, "when the table fits the container the extra space is distributed");
eq(Math.round(fitWide.widths.reduce((a, b) => a + b, 0)), 800, "the distributed widths fill the whole container width");
eq(fitWide.widths.every((w, i) => w > [100, 200, 100][i]), true, "every column grows with its share of the extra width");
eq(fitWide.keep.every(Boolean), true, "fitted columns keep their text on one line");
const fitNarrow = App.fitColumnWidths([100, 300, 100], 350, [false, true, false]);
eq(fitNarrow.fits, false, "when the container is narrower than the natural table the layout shrinks");
eq(fitNarrow.widths[0] === 100 && fitNarrow.widths[2] === 100, true, "short columns keep their natural width");
eq(fitNarrow.keep[1], false, "only the long-text column is allowed to wrap and shrink");
eq(fitNarrow.keep[0] && fitNarrow.keep[2], true, "short columns are never squeezed");
$("waitAmount").value = "500";
$("waitAmount").dispatchEvent(new window.Event("input"));
eq($("waitAmountWords").textContent.includes("پانصد میلیون تومان"), true, "typing an amount shows its words underneath at once");
$("waitMobile").value = "09358424402";
$("waitMobile").dispatchEvent(new window.Event("input"));
eq($("waitMobile").value, "0935-842-4402", "typing a mobile separates it as 0935-842-4402");
$("waitMobile").value = "08958424402";
$("waitMobile").dispatchEvent(new window.Event("input"));
eq($("waitMobileMsg").textContent.includes("با ۰۹ شروع شود"), true, "a wrongly typed mobile shows a smart hint under the field");
eq($("waitMobileMsg").classList.contains("bad"), true, "the wrong-mobile hint is shown in red");
$("waitMobile").value = "";
$("waitMobile").dispatchEvent(new window.Event("input"));
$("waitAmount").value = "";
$("waitAmount").dispatchEvent(new window.Event("input"));
const waitFundOpts = [...$("waitFund").options].map(o => o.textContent);
eq(waitFundOpts.includes("پول آزاد"), true, "the money source dropdown has «پول آزاد»");
eq(waitFundOpts.includes("صندوق گنجینه زرین شهر") && waitFundOpts.includes("صندوق تداوم اطمینان تمدن"), true, "the money source dropdown lists the fund names");
$("waitNid").value = "0012345678";
$("waitNid").dispatchEvent(new window.Event("input"));
eq($("waitName").value, "مشتری سابقه‌دار", "typing a known national ID fills the name at once");
eq($("waitMobile").value, "0912-111-2233", "typing a known national ID fills the mobile at once in separated form");
eq($("waitFund").value, "صندوق گنجینه زرین شهر", "typing a known national ID fills the money source fund");
eq($("waitBank").value, "بانک ملت", "typing a known national ID fills the bank account");
$("waitNid").value = "0055555555";
$("waitNid").dispatchEvent(new window.Event("input"));
eq($("waitName").value, "مشتری منتظر", "a customer already waiting is loaded with the stored name");
eq($("waitAmount").value, "30", "the stored waiting amount comes back in million toman");
eq($("waitFund").value, "صندوق تداوم اطمینان تمدن", "the stored money source fund is selected");
eq($("waitBank").value, "بانک شهر", "the stored bank account is filled");
eq($("waitFormMsg").textContent.includes("در لیست انتظار ثبت شده بود"), true, "the notice says the customer was already in the waiting list");
eq($("waitFormMsg").textContent.includes("۱۴۰۴/۰۵/۰۱"), true, "the notice shows the date the customer was registered");
$("waitAmount").value = "45";
$("waitAmount").dispatchEvent(new window.Event("input"));
eq($("waitFormMsg").textContent.includes("در لیست انتظار ثبت شده بود"), true, "the notice stays while new information is typed");
$("waitSave").click();
const waitAfter = JSON.parse(window.localStorage.getItem("gozareshgiri-ibcrowd-waiting") || "[]");
eq(waitAfter.length, 1, "updating a waiting customer does not add a duplicate");
eq(waitAfter[0].amount, 450000000, "the new amount replaces the old waiting amount");
eq(waitAfter[0].fund, "صندوق تداوم اطمینان تمدن", "the money source fund is saved with the record");
eq(waitAfter[0].bank, "بانک شهر", "the bank account is saved with the record");
eq(waitAfter[0].date, "1404/05/01", "the original entry date is kept when the record is updated");
eq($("waitFormMsg").textContent.includes("بروز شد"), true, "the message says the waiting record was updated with the new information");
eq($("waitList").textContent.includes("مبدأ پول") && $("waitList").textContent.includes("حساب بانکی"), true, "the waiting table shows the money source and bank account columns");
eq($("waitList").textContent.includes("دسته یا طرح موردنظر"), false, "the waiting table no longer has the category or target plan column");
eq($("waitList").textContent.includes("تاریخ ثبت"), true, "the waiting table still shows the automatic entry date");
eq($("waitList").textContent.includes("صندوق تداوم اطمینان تمدن") && $("waitList").textContent.includes("بانک شهر"), true, "the row shows the full fund name and the bank account");
const waitMobileCell = window.document.querySelector("#waitList .mobile-num");
eq(!!waitMobileCell && waitMobileCell.getAttribute("dir") === "ltr" && waitMobileCell.textContent === "0912-000-0001", true, "the waiting mobile is isolated left-to-right so it never shows reversed");
$("waitNid").value = "0099999999";
$("waitNid").dispatchEvent(new window.Event("input"));
$("waitName").value = "مشتری تازه";
$("waitMobile").value = "09120000002";
$("waitAmount").value = "10";
$("waitFund").value = "پول آزاد";
$("waitBank").value = "بانک ملی";
$("waitSave").click();
const waitNew = JSON.parse(window.localStorage.getItem("gozareshgiri-ibcrowd-waiting") || "[]").find(r => r.nid === "0099999999");
eq(!!waitNew, true, "a new waiting customer is saved");
eq(waitNew && waitNew.date, App.todayJalaliKey(), "the new record gets today's date automatically");
eq(waitNew && waitNew.target, "", "the new record has no target plan since the customer is not asked for it");
eq(waitNew && waitNew.fund, "پول آزاد", "the new record keeps the selected money source");
eq(waitNew && waitNew.bank, "بانک ملی", "the new record keeps the bank account");
for (const k of waitKeys) {
  if (waitBackup[k] == null) window.localStorage.removeItem(k);
  else window.localStorage.setItem(k, waitBackup[k]);
}


/* آموزش: ستارهٔ علاقه‌مندی‌ها، دستهٔ «علاقه‌مندی‌ها» و چیپ‌های «پرپرسش‌ترین» */
window.document.querySelector("#hubLearn").click();
const learnCats = window.document.querySelector("#learnCats");
const learnSearch = window.document.querySelector("#learnSearch");
eq(learnCats.firstElementChild.textContent.trim().startsWith("علاقه‌مندی‌ها"), true, "favourites category sits above all categories");
eq(window.document.querySelectorAll("#learnBody details.learn-item [data-fav]").length > 1, true, "every learn item carries a star");
learnSearch.value = "سقف";
learnSearch.dispatchEvent(new window.Event("input"));
const hitItem = window.document.querySelector("#learnBody details.learn-item");
const openedQ = hitItem.getAttribute("data-q");
hitItem.querySelector("summary").click();
eq(JSON.parse(window.localStorage.getItem("gozareshgiri-learn-hits") || "{}")[openedQ], 1, "an item opened from search is counted");
eq(window.document.querySelector("#learnChips button[data-q]").getAttribute("data-q"), openedQ, "most-opened item heads the «پرپرسش‌ترین» chips");
const starBtn = hitItem.querySelector("[data-fav]");
const favQ = starBtn.getAttribute("data-fav");
starBtn.click();
eq(JSON.parse(window.localStorage.getItem("gozareshgiri-learn-favs")), [favQ], "starred item is stored under gozareshgiri-learn-favs");
eq(hitItem.querySelector("[data-fav]").classList.contains("on"), true, "the star is filled after starring");
eq(learnCats.firstElementChild.textContent.trim(), "علاقه‌مندی‌ها (۱)", "favourites count follows the stars");
learnSearch.value = "";
learnSearch.dispatchEvent(new window.Event("input"));
learnCats.firstElementChild.click();
const favItems = [...window.document.querySelectorAll("#learnBody details.learn-item")];
eq(favItems.length, 1, "favourites category lists only starred items");
eq(favItems[0].getAttribute("data-q"), favQ, "the starred item is the one listed");

/* تازه‌سازی بانک دانش: راهنمای گام‌به‌گام در آموزش + هم‌خوانی ابزار ورک‌فلو با ۱۴ دستهٔ برنامه */
eq(!!window.document.querySelector("#kbRefresh"), true, "the knowledge-base refresh guide is in the learn section");
eq(window.document.querySelector("#kbRefresh").textContent.includes("LEARN_KB:START"), true, "the guide names the block markers to replace");
eq(window.document.querySelector("#kbRefresh").textContent.includes("refresh-learn-kb"), true, "the guide names the workflow to run");
eq(App.LEARN_KB.length, 14, "the app ships 14 knowledge categories");
eq(learnTool.CATEGORIES.map(c => c.cat), App.LEARN_KB.map(c => c.cat), "workflow categories match the app order and names");
eq(learnTool.CATEGORIES.length, 14, "the generator knows 14 categories");
/* تفکیک متن جزوه: هر بلوک به دستهٔ کلیدواژه‌دار خودش می‌رود و پرسش‌ها ساخته می‌شوند */
const kbSample = learnTool.buildKb([
  "مجمع صندوق",
  "بالاترین رکن صندوق است و ارکان اصلی صندوق مثل متولی و حسابرس را انتخاب می‌کند.",
  "تغییر شماره همراه",
  "مشتری شماره همراه تازه را با کد پیامکی و پس از احراز هویت ثبت می‌کند.",
  "فرم عملیات مشکوک به پولشویی",
  "برای موارد تردید در صحت اطلاعات ارباب رجوع فرم عملیات مشکوک تکمیل می‌شود."
].join("\n"));
eq(kbSample.length, 14, "generated bank keeps all 14 categories");
const kbCat = name => kbSample.find(c => c.cat === name).items;
eq(kbCat("مفاهیم پایه صندوق").some(([q]) => q === "مجمع صندوق؟"), true, "fund-structure paragraph lands in the base concepts category");
eq(kbCat("تغییر حساب و شماره همراه").some(([q]) => q === "تغییر شماره همراه؟"), true, "phone-change paragraph lands in its own category");
eq(kbCat("پولشویی").some(([q, a]) => q === "فرم عملیات مشکوک به پولشویی؟" && a.includes("ارباب رجوع")), true, "anti-money-laundering paragraph carries its answer");
const kbJs = learnTool.toJavaScript(kbSample);
eq(kbJs.includes("/* >>> LEARN_KB:START") && kbJs.includes("/* <<< LEARN_KB:END */"), true, "artifact is wrapped in the replacement markers");
eq(new Function(kbJs + "\nreturn LEARN_KB;")().length, 14, "artifact is valid JavaScript with 14 categories");

/* پیوند آموزش و گزارش: آیتم جزوه ← بخش گزارش و برعکس (فقط با گزارش باز) */
const arcBare = s => String(s ?? "").replace(/[\s\u200c\u200d\u200e\u200f]/g, "");
eq(App.learnReportTarget("قاعده مغایرت‌گیری چیست؟").id, "sDisc", "discrepancy rule item points to the discrepancy section");
eq(App.learnReportTarget("مشتری چند صدور/ابطال بدون تیکت داشت؟").id, "sDisc", "per-customer mismatch item points to the discrepancy section");
eq(App.learnReportTarget("سقف هر روش پرداخت برای هر صندوق؟").id, "sFunds", "issuance limit item points to the funds section");
eq(App.learnReportTarget("سقف ابطال؟").id, "sFunds", "redemption limit item points to the funds section");
eq(App.learnReportTarget("مدارک پایه برای ارائه خدمات؟"), null, "a procedure item is not linked to the report");
eq(App.learnReportTarget("کارشناسان شعبه در گزارش"), { id: "sExpCmp", label: "عملکرد کارشناسان" }, "expert items point to the experts comparison section");
eq(arcBare(App.REPORT_SECTION_GUIDES.sDisc).includes(arcBare("قاعده مغایرت‌گیری")), true, "discrepancy section guide points back to the booklet");

/* همهٔ آیتم‌ها را نشان بده و پیوندها را با گزارش باز بررسی کن */
const arcAllCats = [...window.document.querySelectorAll("#learnCats button[data-cat]")].find(b => b.dataset.cat === "");
arcAllCats.click();
$("learnSearch").value = "";
$("learnSearch").dispatchEvent(new window.Event("input", { bubbles: true }));
const arcLearnItem = needle => [...window.document.querySelectorAll("#learnBody details.learn-item")]
  .find(d => arcBare(d.getAttribute("data-q")).includes(arcBare(needle)));
const mismItem = arcLearnItem("قاعده مغایرت‌گیری");
eq(!!mismItem, true, "booklet item is listed while a report is open");
eq(mismItem.querySelectorAll("[data-goto]").length, 1, "one report link on a data-related item");
eq(mismItem.querySelector("[data-goto]").getAttribute("data-goto"), "sDisc", "the link targets the discrepancy section");
eq(arcLearnItem("مدارک پایه برای ارائه خدمات").querySelectorAll("[data-goto]").length, 0, "no report link on an unrelated item");
mismItem.querySelector("[data-goto]").click();
eq(window.document.querySelector("#hub").classList.contains("hidden"), true, "the report link closes the training section");
eq($("reportView").classList.contains("hidden"), false, "the report view comes back into view");
eq(window.document.querySelector("#sDisc").open, true, "the discrepancy section opens");
/* برعکس: از سرصفحهٔ بخش مغایرت‌ها به آیتم جزوه */
const discGuide = window.document.querySelector('#sDisc [data-guide="sDisc"]');
eq(!!discGuide, true, "discrepancy section header carries the booklet guide link");
discGuide.click();
eq($("reportView").classList.contains("hidden"), true, "the guide link leaves the report");
eq(window.document.querySelector("#hub").classList.contains("hidden"), false, "the guide link opens the hub");
const guidedItem = window.document.querySelector("#learnBody details.learn-item.learn-target");
eq(!!guidedItem, true, "the related booklet item is highlighted");
eq(arcBare(guidedItem.getAttribute("data-q")).includes(arcBare("قاعده مغایرت‌گیری")), true, "the highlighted item is the guide of that section");
eq(guidedItem.open, true, "the guided item is open");
/* بدون گزارش باز هیچ پیوندی ساخته نمی‌شود */
const openStep = App.state.step;
App.state.step = 5;
window.document.querySelector("#hubLearn").click();
eq(window.document.querySelectorAll("#learnBody [data-goto]").length, 0, "no report link while no report is open");
eq(window.document.querySelector("#learnBackReport"), null, "no back-to-report button while no report is open");
App.state.step = openStep;

/* ماشین حساب صندوق‌ها: همان فهرست صندوق‌ها و فرمول سود پروژهٔ Branch ibshop */
const cpA = App.calcProfit(100000000, 180, 30, true);
eq(cpA.profit, cpA.finalValue - cpA.principal, "fund calculator profit is final value minus principal");
eq(Math.round(cpA.dailyProfit), Math.round(100000000 * 0.3 / 365), "fund calculator daily profit uses the 365-day basis");
const cpB = App.calcProfit(100000000, 180, 30, false);
eq(cpB.finalValue < cpA.finalValue, true, "simple interest stays below compound interest");
eq(Math.round(cpB.finalValue), Math.round(100000000 * (1 + 0.3 * 180 / 365)), "simple interest follows principal × (1 + rate × days / 365)");
eq(App.CALC_FUNDS.map(f => f.id), ["ganjineh", "tadavom", "edbi", "padash"], "fund calculator lists the ibshop funds");
/* رمز تنظیمات: PBKDF2-HMAC-SHA256 جاوااسکریپتی با بردارهای معلوم سنجیده می‌شود (روی http شبکهٔ شعبه WebCrypto نیست) */
const lockEncoder = new window.TextEncoder();
const lockHex = bytes => [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
eq(lockHex(App.settingsPbkdf2(lockEncoder.encode("password"), lockEncoder.encode("salt"), 1, 32)),
  "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b", "pure-JS PBKDF2-SHA256 matches the known test vector (1 round)");
eq(lockHex(App.settingsPbkdf2(lockEncoder.encode("password"), lockEncoder.encode("salt"), 4096, 32)),
  "c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a", "pure-JS PBKDF2-SHA256 matches the known test vector (4096 rounds)");
/* نرخ سود صندوق‌ها از رایانهٔ اصلی شبکه (لینک شبکه) هم خوانده می‌شود */
window.localStorage.removeItem("gozareshgiri-fund-rates");
window.fetch = async () => ({ ok: true, json: async () => ({ rates: { ganjineh: 30, tadavom: 38.9 } }) });
eq(await App.refreshFundRates(), true, "fund rates arrive over the LAN link");
eq(JSON.parse(window.localStorage.getItem("gozareshgiri-fund-rates")).ganjineh, 30, "rates from the main computer are stored on this computer");
eq(await App.refreshFundRates(), false, "unchanged remote rates do not rewrite local storage");
delete window.fetch;
window.localStorage.removeItem("gozareshgiri-fund-rates");
/* نرخ سود را تنظیمات می‌پرسد؛ بدون دریافت اینترنتی — و تنظیمات بدون رمز باز می‌شود */
window.localStorage.removeItem("gozareshgiri-fund-rates");
window.document.querySelector("#hubSettings").click();
await new Promise(r => setTimeout(r, 0));
eq(window.document.querySelectorAll('#hubView input[id^="rate_"]').length, 5, "settings ask for the annual rate of every fund and iB Crowd");
eq(window.document.querySelector("#rate_ganjineh").value, "29", "settings start from the built-in default rate of each fund");
eq(window.document.querySelector("#rate_crowd").value, "34", "settings start from the built-in default rate of iB Crowd");
window.document.querySelector("#rate_ganjineh").value = "30";
window.document.querySelector("#rate_tadavom").value = "38.9";
window.document.querySelector("#rate_crowd").value = "36";
window.document.querySelector("#saveFundRates").click();
const storedRates = JSON.parse(window.localStorage.getItem("gozareshgiri-fund-rates") || "{}");
eq(storedRates.ganjineh, 30, "fund rate is stored from the settings form");
eq(storedRates.tadavom, 38.9, "second fund rate is stored too");
eq(storedRates.crowd, 36, "iB Crowd rate is stored from the settings form");
eq(window.document.querySelector("#fundRatesMsg").textContent.includes("ذخیره شد"), true, "saving the rates is confirmed");
/* صفحهٔ ماشین حساب: محیط ساده — فقط مبلغ، و جدول سود همهٔ صندوق‌ها با نرخ‌های واردشده */
window.document.querySelector("#hubCalc").click();
eq(window.document.querySelectorAll("#hubView input").length, 1, "fund calculator asks only for the amount");
eq(window.document.querySelectorAll("#hubView select").length, 0, "fund calculator keeps no other controls");
eq(window.document.querySelector("#calcAmount").value, "100,000,000", "the calculator opens prefilled with one billion rial (100 million toman)");
eq(window.document.querySelector("#calcWords").textContent, "یکصد میلیون تومان", "the default amount is named in words under the input");
const calcAmountField = window.document.querySelector("#calcAmount");
calcAmountField.value = "100000000";
calcAmountField.dispatchEvent(new window.Event("input"));
eq(calcAmountField.value, "100,000,000", "amount input groups digits by three while typing");
eq(window.document.querySelector("#calcWords").textContent, "یکصد میلیون تومان", "amount is written in words under the input");
eq(App.faWords(2500000), "دو میلیون و پانصد هزار", "number to words helper reads millions and thousands");
const calcTableEl = window.document.querySelector("#calcTable table");
eq(!!calcTableEl, true, "entering the amount fills the profit table at once");
const calcHead = [...calcTableEl.querySelectorAll("thead th")].map(th => th.textContent.trim());
eq(calcHead, ["صندوق", "سود روزانه", "سود ماهانه", "مجموع سود در یک سال", "سود موثر", "مبلغ سود موثر"], "profit table columns");
const calcRows = [...calcTableEl.querySelectorAll("tbody tr")];
eq(calcRows.length, 5, "one row per fund plus the bank deposit");
eq(calcRows.map(tr => tr.className), ["cf-ganjineh", "cf-tadavom", "cf-edbi", "cf-padash", "cf-bank"], "each fund row carries its own colour class");
eq(calcTableEl.querySelectorAll("tbody td.best").length > 0, true, "the highest value of every column is highlighted");
eq(window.document.querySelector("#calcTable").textContent.includes("بیشترین سود هر ستون"), true, "a short legend explains the colours");
const calcDaily = App.calcProfit(100000000, 1, 30, true).profit;
const calcYearly = App.calcProfit(100000000, 365, 30, true).profit;
const calcCells = [...calcRows[0].querySelectorAll("td")].map(td => td.textContent);
eq(calcCells[0].includes("گنجینه زرین شهر"), true, "first row is the first fund");
eq(calcCells[1], App.calcMoney(calcDaily * 10), "daily profit of the fund uses the rate entered in settings");
eq(calcCells[2], App.calcMoney(calcDaily * 30 * 10), "monthly profit is thirty days of the daily profit");
eq(calcCells[3], App.calcMoney(calcYearly * 10), "one-year profit compounds daily at the entered rate");
eq(calcCells[4], (Math.round(((calcYearly / 100000000) * 100) * 100) / 100).toLocaleString("fa-IR") + "٪", "effective annual rate in its own column");
eq(calcCells[5], App.calcMoney(calcYearly * 10), "effective annual profit amount sits beside the effective rate");
/* جدول جداگانهٔ ای بی کراد: سود یک ماه، سه ماه و یک سال */
const crowdTable = window.document.querySelector("#crowdCalc table");
eq(!!crowdTable, true, "iB Crowd has its own calculation table");
const crowdHead = [...crowdTable.querySelectorAll("thead th")].map(th => th.textContent.trim());
eq(crowdHead, ["طرح", "سود یک ماه", "سود سه ماه", "سود یک سال"], "iB Crowd table has one month, three months and one year profit");
const crowdCells = [...crowdTable.querySelectorAll("tbody td")].map(td => td.textContent);
eq(crowdCells[0].includes("ای بی کراد"), true, "crowd table names iB Crowd");
eq(crowdCells[1], App.calcMoney(App.calcProfit(100000000, 30, 36, false).profit * 10), "crowd one-month profit uses the rate changed in settings");
eq(crowdCells[2], App.calcMoney(App.calcProfit(100000000, 30, 36, false).profit * 3 * 10), "crowd three-month profit is one-month profit times three");
eq(crowdCells[3], App.calcMoney(App.calcProfit(100000000, 365, 36, false).profit * 10), "crowd one-year profit follows the same rate");
const calcTadavomCells = [...calcRows[1].querySelectorAll("td")].map(td => td.textContent);
eq(calcTadavomCells[0].includes("تداوم اطمینان تمدن"), true, "second row is the second fund");
eq(calcTadavomCells[1], App.calcMoney(App.calcProfit(100000000, 1, 38.9, true).profit * 10), "second fund profit follows its own entered rate");
eq([...window.document.querySelectorAll("#calcTable tbody tr")[2].querySelectorAll("td")][1].textContent, App.calcMoney(App.calcProfit(100000000, 1, 29.1, true).profit * 10), "third fund profit follows the rate saved from settings");
const calcBankCells = [...calcRows[4].querySelectorAll("td")].map(td => td.textContent);
eq(calcBankCells[0].includes("سپردهٔ بانکی"), true, "bank deposit row closes the list of funds");
eq(calcBankCells[1], App.calcMoney(App.calcProfit(100000000, 1, 20, true).profit * 10), "bank deposit daily profit uses its own rate");
/* کلیدهای مدت نگهداری کنار کادر مبلغ: با هر انتخاب، ستون سود دوره در جدول عوض می‌شود */
const calcPeriodBtns = [...window.document.querySelectorAll("#calcPeriodChips button[data-calc-days]")];
eq(calcPeriodBtns.map(b => b.textContent.trim()), ["۱ ماه", "۳ ماه", "۶ ماه", "۱ سال"], "holding period keys sit next to the amount");
window.document.querySelector('#calcPeriodChips button[data-calc-days="90"]').click();
const calcHead90 = [...window.document.querySelector("#calcTable table").querySelectorAll("thead th")].map(th => th.textContent.trim());
eq(calcHead90[3], "سود ۳ ماه", "choosing a period changes the profit column of the table");
const calcRow90 = [...window.document.querySelectorAll("#calcTable table tbody tr")[0].querySelectorAll("td")].map(td => td.textContent);
eq(calcRow90[3], App.calcMoney(App.calcProfit(100000000, 90, 30, true).profit * 10), "the table profits follow the selected period");
eq(window.document.querySelectorAll("#calcTable table tbody tr").length, 5, "the bank deposit row stays after the period changes");
window.document.querySelector('#calcPeriodChips button[data-calc-days="365"]').click();
calcAmountField.value = "";
calcAmountField.dispatchEvent(new window.Event("input"));
eq(window.document.querySelector("#calcTable").textContent.includes("مبلغ را وارد کنید"), true, "clearing the amount brings the hint back");
eq(!!window.document.querySelector("#calcSettings"), true, "calculator links to the rate settings");
/* بدون هیچ تنظیمی هم کار می‌کند: نرخ‌های پیش‌فرض همراه برنامه است */
window.localStorage.removeItem("gozareshgiri-fund-rates");
window.document.querySelector("#hubCalc").click();
const calcAmountFresh = window.document.querySelector("#calcAmount");
calcAmountFresh.value = "100000000";
calcAmountFresh.dispatchEvent(new window.Event("input"));
const defaultRows = [...window.document.querySelectorAll("#calcTable tbody tr")];
eq(defaultRows.length, 5, "every fund row is filled from the built-in rates with no settings at all");
eq([...defaultRows[0].querySelectorAll("td")].map(td => td.textContent)[1], App.calcMoney(App.calcProfit(100000000, 1, 29, true).profit * 10), "ganjineh uses its built-in default rate (29%)");

/* تغییر رمز مشتری: همان دو صفحهٔ آی‌بی‌شاپ داخل برنامه، با درخواست واقعی به سرویس‌های خودش */
eq(App.resetPasswordOf("5729981562"), "Aa5729981562@", "reset password follows the agreed pattern");
eq(App.resetPasswordOf("۵۷۲۹۹۸۱۵۶۲"), "Aa5729981562@", "persian digits of the national id work too");
eq(App.resetPasswordOf("12345"), "", "an incomplete national id builds no password");
const rpSample = App.resetPasswordOf("5729981562");
eq(/[A-Z]/.test(rpSample) && /[a-z]/.test(rpSample) && /\d/.test(rpSample) && /[^A-Za-z0-9]/.test(rpSample) && rpSample.length >= 8 && rpSample.length <= 15, true, "the generated password meets every iBshop password rule");
eq(App.IB_RESTORE_URL.includes("account.ibshop.ir/auth/forgot-password"), true, "the restore page address is kept for the link");
eq(window.document.querySelector("#hubResetPass") !== null, true, "the customer password tile is in the hub menu");
const rpCalls = [];
let rpResetStatus = 200, rpResetBody = "{}";
let rpConfirmStatus = 200, rpConfirmBody = "";
window.fetch = async (url, opts = {}) => {
  const call = { url: String(url), method: (opts && opts.method) || "GET", headers: (opts && opts.headers) || {}, body: opts && opts.body ? JSON.parse(opts.body) : null };
  rpCalls.push(call);
  if (call.url.includes("/infrastructure/api/v2/infrastructure/Captcha")) return { status: 200, text: async () => JSON.stringify({ captchaBase64Data: "QUJD", hashedCaptcha: "hash1", salt: "salt1" }) };
  if (call.url === "api/ibshop") return { ok: true, json: async () => ({ ok: true, status: 200, text: "{}" }) };
  if (call.url.includes("/accounts/confirm-reset-password")) return { status: rpConfirmStatus, text: async () => rpConfirmBody };
  if (call.url.includes("/reset-password")) return { status: rpResetStatus, text: async () => rpResetBody };
  return { status: 404, text: async () => "" };
};
const rpTick = () => new Promise(r => setTimeout(r, 0));
window.document.querySelector("#hubResetPass").click();
eq(window.document.querySelector("#hubView").textContent.includes("تغییر رمز مشتری"), true, "the item is titled customer password change");
eq(window.document.querySelector("#hubView").textContent.includes("درخواست رمز عبور جدید"), true, "step one is the site's forgot-password page");
eq(window.document.querySelectorAll("#rpNid").length, 1, "step one asks the national id");
eq(window.document.querySelectorAll("#hubView input").length, 1, "only one field is shown at first");
eq(window.document.querySelectorAll("#rpCaptcha").length, 0, "the captcha is not asked before the password step");
window.document.querySelector("#rpNid").value = "123";
window.document.querySelector("#rpGo").click();
eq(window.document.querySelector("#rpMsg").textContent.includes("۱۰ رقم"), true, "an incomplete national id is pointed out");
/* خطای سرویس در مرحلهٔ ۱ همان پیام خودش را نشان می‌دهد */
rpResetStatus = 400; rpResetBody = JSON.stringify({ errors: [{ message: "کد ملی یافت نشد" }] });
window.document.querySelector("#rpNid").value = "5729981562";
window.document.querySelector("#rpGo").click();
await rpTick();
eq(window.document.querySelector("#rpMsg").textContent.includes("کد ملی یافت نشد"), true, "the service error text is shown on step one");
eq(window.document.querySelectorAll("#rpCaptcha").length, 0, "a failed step one stays on the first screen");
/* درخواست واقعی مرحلهٔ ۱ */
rpResetStatus = 200; rpResetBody = "{}";
rpCalls.length = 0;
window.document.querySelector("#rpGo").click();
await rpTick();
const rpFirst = rpCalls.find(c => c.url.includes("/reset-password"));
eq(rpFirst.url, "https://services.ibshop.ir/user-account/api/v3/accounts/5729981562/reset-password", "step one calls the site's own reset-password service");
eq(rpFirst.method, "POST", "step one posts to the account service");
eq(rpFirst.headers["client-id"], "ro.client", "the site's client id rides with the request");
/* مرحلهٔ ۲: رمز ساخته‌شده در فیلدهای رمز و تکرار رمز، تصویر امنیتی واقعی */
eq(window.document.querySelector("#rpPass").value, "Aa5729981562@", "the password field is filled by the app");
eq(window.document.querySelector("#rpPass2").value, "Aa5729981562@", "the repeat field carries the same password");
eq(window.document.querySelectorAll("#rpCaptcha").length, 1, "the captcha appears in the same step as the password");
eq(rpCalls.some(c => c.url === "https://services.ibshop.ir/infrastructure/api/v2/infrastructure/Captcha"), true, "the real captcha image is fetched from the site's service");
eq(window.document.querySelector("#rpCaptchaImg").src, "data:image/jpeg;base64,QUJD", "the captcha image is shown as the site returns it");
/* اعتبارسنجی مرحلهٔ ۲ */
window.document.querySelector("#rpFinish").click();
eq(window.document.querySelector("#rpMsg").textContent.includes("کد پیامکی"), true, "a missing sms code is pointed out");
window.document.querySelector("#rpCode").value = "12345";
window.document.querySelector("#rpFinish").click();
eq(window.document.querySelector("#rpMsg").textContent.includes("کد امنیتی"), true, "a missing captcha is pointed out");
window.document.querySelector("#rpCaptcha").value = "ab12";
rpCalls.length = 0;
/* اول پاسخ خطای سرویس: پیام خودش می‌آید و کپچا تازه می‌شود */
rpConfirmStatus = 400; rpConfirmBody = JSON.stringify({ errors: [{ message: "کد امنیتی نادرست است" }] });
window.document.querySelector("#rpFinish").click();
await rpTick();
const rpBad = rpCalls.find(c => c.url.includes("confirm-reset-password"));
eq(rpBad.url, "https://services.ibshop.ir/user-account/api/v3/accounts/confirm-reset-password", "step two calls the site's confirm-reset-password service");
eq(rpBad.method, "PUT", "step two puts to the account service");
eq(rpBad.headers["client-id"], "ro.client", "the client id rides with the confirmation too");
eq(rpBad.body.userName, "5729981562", "the confirmation carries the national id");
eq(rpBad.body.code, "12345", "the confirmation carries the sms code");
eq(rpBad.body.password, "Aa5729981562@", "the app's password is sent as the new password");
eq(rpBad.body.confirmPassword, "Aa5729981562@", "the same password is sent as its repeat");
eq(rpBad.body.captcha, { hash: "hash1", salt: "salt1", value: "ab12" }, "the captcha is sent with its hash and salt like the site does");
eq(window.document.querySelector("#rpMsg").textContent.includes("کد امنیتی نادرست است"), true, "the service error text is shown on step two");
eq(rpCalls.some(c => c.url.includes("/infrastructure/api/v2/infrastructure/Captcha")), true, "a fresh captcha is loaded after a failed confirmation");
eq(window.document.querySelector("#rpCaptcha").value, "", "the captcha box is cleared after a failed try");
/* پاسخ موفق سرویس */
rpConfirmStatus = 200; rpConfirmBody = "";
window.document.querySelector("#rpCaptcha").value = "ab12";
window.document.querySelector("#rpFinish").click();
await rpTick();
eq(window.document.querySelector("#rpOut").textContent.includes("رمزعبور با موفقیت تغییر یافت"), true, "the site's success message is shown");
eq(window.document.querySelector("#rpOut").textContent.includes("Aa5729981562@"), true, "the new password is shown for the customer");
window.document.querySelector("#rpBack").click();
eq(window.document.querySelector("#rpNid").value, "5729981562", "going back keeps the national id ready");
eq(window.document.querySelectorAll("#rpCaptcha").length, 0, "the captcha field leaves with the password step");
/* روی سیستم‌های شبکهٔ شعبه، درخواست از رایانهٔ اصلی فرستاده می‌شود */
const keptSharedKind = App.SHARED.kind;
App.SHARED.kind = "lan";
rpCalls.length = 0;
window.document.querySelector("#rpGo").click();
await rpTick();
const rpProxy = rpCalls.find(c => c.url === "api/ibshop");
eq(!!rpProxy, true, "on a branch network computer the request is relayed through the main computer");
eq(rpProxy.body.url, "https://services.ibshop.ir/user-account/api/v3/accounts/5729981562/reset-password", "the relayed request keeps the iBshop address");
eq(rpProxy.body.method, "POST", "the relayed request keeps its method");
eq(rpProxy.body.headers["client-id"], "ro.client", "the relayed request keeps the site's client id");
eq(rpCalls.some(c => c.url.includes("services.ibshop.ir")), false, "the browser does not call iBshop directly while the main computer relays it");
App.SHARED.kind = keptSharedKind;

/* شبکهٔ شعبه: همهٔ سیستم‌ها آرشیو، یادداشت و فایل‌ها را از رایانهٔ اصلی می‌خوانند و همان‌جا ثبت می‌کنند */
window.localStorage.removeItem("gozareshgiri-disc-notes");
const lanCalls = [];
const lanItems = [
  { id: "L1", branch: "مشهد", day: "1405/09/19", recipient: "حسین یحیی پور", issues: 2, savedAt: "2025-12-21T10:00:00Z",
    has: { xlsx: true, pdf: true, branchFile: true, crmFile: true }, hasFiles: true,
    branchFile: { name: "branch.csv" }, crmFile: { name: "crm.xlsx" },
    metrics: { issues: 2, buyA: 1000000000, sellA: 0, net: 1000000000, uniCrm: 1, uniBranch: 1 } },
  { id: "L2", branch: "مشهد", day: "1405/09/18", recipient: "حسین یحیی پور", issues: 1, savedAt: "2025-12-20T10:00:00Z",
    has: { xlsx: false, pdf: false, branchFile: false, crmFile: false }, hasFiles: false,
    metrics: { issues: 1, buyA: 500000000, sellA: 0, net: 500000000 } }
];
window.fetch = async (url, opts) => {
  lanCalls.push({ url: String(url), method: (opts && opts.method) || "GET", body: opts && opts.body ? JSON.parse(opts.body) : null });
  if (String(url).startsWith("api/archive/list")) return { ok: true, json: async () => ({ ok: true, items: lanItems }) };
  if (String(url).startsWith("api/disc-notes")) {
    if (opts && opts.method === "POST") return { ok: true, json: async () => ({ ok: true, notes: {} }) };
    return { ok: true, json: async () => ({ ok: true, notes: { k1: "یادداشت از سیستم دیگر" } }) };
  }
  if (String(url).startsWith("api/archive/save")) return { ok: true, json: async () => ({ ok: true }) };
  return { ok: false, status: 404, json: async () => ({}) };
};
App.state.step = 1;
eq(await App.detectShared(true), "lan", "the shared branch server is found on the network");
eq(App.SHARED.kind, "lan", "shared data mode switches on");
eq(window.document.querySelector("#archiveListBtn").classList.contains("hidden"), false, "archive button appears on network systems");
eq(window.document.querySelector("#arcPrevBtn").disabled, false, "compare-with-archive button turns on from the network archive");
const lanList = await App.sharedArchiveList();
eq(lanList.length, 2, "archive list comes from the main computer");
const lanMonth = App.archiveMonthHtml({ label: "آذر ۱۴۰۵", items: lanList });
eq(lanMonth.includes('data-open="L1"') && !lanMonth.includes('data-open="L1" disabled'), true, "archived report with files can be reopened from the network list");
eq(lanMonth.includes('data-open="L2" disabled'), true, "archived report without files keeps its reopen button disabled");
eq(lanMonth.includes('data-kind="xlsx"'), true, "export buttons follow the files the server reports");
eq(lanMonth.includes('data-kind="branchFile"'), true, "branch file export is offered from the shared archive");
eq(lanMonth.includes('data-kind="pdf"'), true, "a report with PDF offers its PDF button");
const lanMonthBare = App.archiveMonthHtml({ label: "آذر ۱۴۰۵", items: [lanItems[1]] });
eq(lanMonthBare.includes("data-kind="), false, "a report without files offers no export button");
await App.sharedArchiveSave({ name: "گزارش", branch: "مشهد", day: "1405/09/19" });
eq(lanCalls.some(c => c.url.startsWith("api/archive/save") && c.method === "POST" && c.body.branch === "مشهد"), true, "reports from other systems are saved to the shared archive");
eq(await App.refreshDiscNotes(), true, "notes saved on the main computer arrive on other systems");
eq(JSON.parse(window.localStorage.getItem("gozareshgiri-disc-notes")).k1, "یادداشت از سیستم دیگر", "shared note is kept locally");
App.saveDiscNote("k2", "پیگیری از این سیستم");
eq(lanCalls.some(c => c.url.startsWith("api/disc-notes") && c.method === "POST" && c.body.key === "k2" && c.body.text === "پیگیری از این سیستم"), true, "a note saved here goes to the shared server");
delete window.fetch;

/* ستون کارشناس در جدول تطبیق مبالغ: از درخواست‌های صدور همان صندوق و همان نوع پرداخت */
const savedReqsForManual = App.state.reqs;
const savedManualForManual = App.state.manual;
App.state.reqs = [{ dir: "صدور", pay: "پوز", fund: "گنجینه زرین شهر", reg: "1582196575" }];
App.state.manual = [{ label: "پوز صندوق گنجینه زرین شهر", entered: 100, expected: 200, ok: false }];
App.buildManualReport();
const manualTable = window.document.querySelector("#manualReport table");
eq(!!manualTable, true, "manual amount table renders");
const manualHead = [...manualTable.querySelectorAll("thead th")].map(th => th.textContent.trim());
eq(manualHead.includes("کارشناس"), true, "manual amount table has an expert column");
eq(manualTable.querySelector("tbody tr").textContent.includes("سعید مصدق"), true, "manual amount row shows the expert name from branch requests");
eq(App.manualRowExperts(App.state.manual[0]).join(","), "سعید مصدق", "manual expert helper reads the expert of that payment type");
App.state.reqs = savedReqsForManual;
App.state.manual = savedManualForManual;
App.buildManualReport();

/* طرح جدید آی بی کراد: اعتبارسنجی، ثبت با وضعیت در حال جمع‌آوری، نمایش بی‌درنگ و ویرایش همان طرح */
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");
eq(!!$("hubPlans"), true, "iB Crowd plans tile sits in the hub menu");
$("hubPlans").click();
eq(window.document.querySelector("#planList").textContent.includes("هنوز طرحی ثبت نشده"), true, "plans page opens with an empty message");
$("planNewBtn").click();
eq(!!$("ibPlanForm"), true, "new plan form opens");
const planFields = ["planName", "planApplicant", "planRequired", "planRaisedView", "planDeficitView", "planProgressView", "planGuarantee"];
eq(planFields.every(id => $(id)), true, "new plan form has only the requested fields plus the bank/guarantor list");
const removedPlanFields = ["planShortName", "planSymbol", "planCategory", "planFinancialInstitution", "planPlanType", "planMinCapital", "planNominalPrice", "planStartDate", "planEndDate", "planProfitPeriod", "planAnnualProfitRate", "planProfitDay", "planActivityType", "planCapacity", "planExcess", "planDescription", "planBankName"];
eq(removedPlanFields.every(id => !$(id)), true, "the other plan form fields are removed, including the profit payment date");
eq(window.document.querySelector('label[for="planGuarantee"]').textContent.includes("ضامن نقدشوندگی"), true, "the guarantee field is labelled ضامن نقدشوندگی");
eq(window.document.querySelector('label[for="planGuarantee"]').textContent.includes("نام بانک"), true, "the bank name and the liquidity guarantor are one field");
eq($("planGuarantee").tagName, "SELECT", "the guarantor/bank field is a dropdown list");
const planBankOpts = [...$("planGuarantee").options].map(o => o.textContent);
eq(planBankOpts.includes("بانک ملی") && planBankOpts.includes("بانک شهر") && planBankOpts.includes("بانک ملت"), true, "the bank dropdown lists the bank names");
eq($("planRaisedView").readOnly && $("planDeficitView").readOnly && $("planProgressView").readOnly, true, "raised, deficit and progress are system read-only fields");
submit("ibPlanForm");
eq($("planMsg").classList.contains("error"), true, "an empty form is rejected");
eq($("planMsg").textContent.includes("نام طرح"), true, "missing plan name is pointed out");
eq($("planMsg").textContent.includes("مبلغ مورد نیاز"), true, "missing required amount is pointed out");
eq(App.ibPlanReadAll().length, 0, "an invalid plan is not stored");
$("planRequired").value = "2000000000";
$("planRequired").dispatchEvent(new window.Event("input"));
eq($("planRaisedView").value, "0 میلیون تومان", "raised is calculated by the system as zero for a new plan");
eq($("planDeficitView").value.includes("200 میلیون تومان"), true, "deficit is calculated by the system from the required amount");
eq($("planProgressView").value, "۰٪", "progress is calculated by the system");
const validPlanRaw = { name: "طرح آزمایشی الف", shortName: "آزمایشی الف", symbol: "آلفا", applicant: "شرکت نمونه", category: "تولیدی", financialInstitution: "نهاد مالی نمونه", planType: "تأمین مالی جمعی", required: "10000000000", minCapital: "5000000000", nominalPrice: "1000000", startDate: "1405/09/01", endDate: "1406/09/01", profitPeriod: "فصلی", annualProfitRate: "34", profitDay: "۱۵ هر ماه", activityType: "تولید", guarantee: "چک صیادی", capacity: "12000000000", excess: "2000000000", description: "توضیح طرح آزمایشی" };
eq(App.ibPlanSave(Object.assign({}, validPlanRaw, { required: "-100" })).errors.required !== undefined, true, "a non-positive required amount is rejected");
eq(App.ibPlanSave(Object.assign({}, validPlanRaw, { required: "500", minCapital: "1000" })).errors.minCapital !== undefined, true, "min capital above required amount is rejected");
eq(App.ibPlanSave(Object.assign({}, validPlanRaw, { startDate: "1405/13/01" })).errors.startDate !== undefined, true, "an impossible Jalali start date is rejected");
eq(App.ibPlanSave(Object.assign({}, validPlanRaw, { startDate: "1406/09/01", endDate: "1405/09/01" })).errors.endDate !== undefined, true, "maturity must come after the start date");
const planMade = App.ibPlanSave(validPlanRaw);
eq(planMade.ok, true, "a complete plan is saved");
eq(planMade.plan.status, "در حال جمع‌آوری", "a new plan starts in the collecting status");
eq(planMade.plan.required, 10000000000, "required amount is stored as a number");
eq(App.ibPlanReadAll().length, 1, "the new plan is stored on this device");
eq(App.ibPlanSave(validPlanRaw).errors.name !== undefined, true, "a duplicate plan name is rejected");
$("hubPlans").click();
eq($("planList").textContent.includes("آزمایشی الف"), true, "the new plan shows up in the list at once with its short name");
const planListText = $("planList").textContent;
eq(["نام طرح", "متقاضی", "مبلغ مورد نیاز", "مبلغ جذب", "مبلغ کسری", "پیشرفت", "واریز سود"].every(h => planListText.includes(h)), true, "the plans list has exactly the requested columns");
eq(["شروع", "نماد", "دسته", "حداقل سرمایه", "ظرفیت", "مبلغ مورد نیاز شعبه", "سررسید", "عملیات"].every(h => !planListText.includes(h)), true, "the other plan columns are removed from the list");
eq(window.document.querySelectorAll("#planList thead th").length, 7, "the plans table has seven columns");
eq($("planList").textContent.includes("1 میلیارد"), true, "the required amount is shown in smart toman units (billion)");
const planCloseIcon = window.document.querySelector('#planList [data-plan-close="' + planMade.plan.id + '"]');
eq(!!planCloseIcon && planCloseIcon.getAttribute("title") === "بسته شد", true, "every plan name has a close icon titled بسته شد beside it");
const planEditBtn = window.document.querySelector('#planList [data-plan-edit="' + planMade.plan.id + '"]');
eq(!!planEditBtn, true, "every plan row has an edit button");
planEditBtn.click();
eq($("planName").value, "طرح آزمایشی الف", "the same form opens prefilled for editing");
eq($("planApplicant").value, "شرکت نمونه", "the applicant comes prefilled for editing");
eq($("planRequired").value, "10,000,000,000", "amounts are prefilled for editing");
eq($("planGuarantee").value, "چک صیادی", "the liquidity guarantor comes prefilled for editing");
$("planApplicant").value = "شرکت نمونه ۲";
$("planGuarantee").value = "بانک ملی";
submit("ibPlanForm");
const plansAfterEdit = App.ibPlanReadAll();
eq(plansAfterEdit.length, 1, "editing keeps the same plan instead of adding another");
eq(plansAfterEdit[0].id, planMade.plan.id, "the edited plan keeps its id");
eq(plansAfterEdit[0].applicant, "شرکت نمونه ۲", "edited fields are saved");
eq(plansAfterEdit[0].guarantee, "بانک ملی", "the selected bank is saved as the liquidity guarantor");
eq(plansAfterEdit[0].bankName, "بانک ملی", "the bank name stays in sync with the guarantor");
eq(plansAfterEdit[0].shortName, "آزمایشی الف", "fields removed from the form stay untouched on the existing plan");
eq(plansAfterEdit[0].capacity, 12000000000, "the old capacity stays untouched when it is not in the form");
eq(plansAfterEdit[0].status, "در حال جمع‌آوری", "editing keeps the plan status");
/* ثبت طرح تازه فقط با همین فیلدها: بدون تاریخ شروع و تاریخ واریز سود هم ذخیره می‌شود */
const minimalPlan = App.ibPlanSave({ name: "طرح کمینه", applicant: "متقاضی کمینه", required: "5000000000", guarantee: "بانک شهر" });
eq(minimalPlan.ok, true, "a plan with only the requested fields can be saved without any dates");
eq(minimalPlan.plan.guarantee, "بانک شهر", "the guarantor bank of the minimal plan is stored");
$("hubPlans").click();
$("planNewBtn").click();
$("planName").value = "طرح از فرم";
$("planApplicant").value = "شرکت فرم";
$("planRequired").value = "3000000000";
$("planGuarantee").value = "بانک ملت";
submit("ibPlanForm");
const fromFormPlan = App.ibPlanReadAll().find(p => p.name === "طرح از فرم");
eq(!!fromFormPlan && fromFormPlan.guarantee === "بانک ملت" && fromFormPlan.bankName === "بانک ملت", true, "creating a plan through the trimmed form stores the bank/guarantor");
eq(fromFormPlan && fromFormPlan.endDate, "", "a new plan has no profit payment date until it is closed");
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");

/* ثبت جذب و اخطار کسری و مازاد: نوار پیشرفت، فرم سرمایه‌گذاری، قوانین و کارت «نیاز به اقدام» */
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");
const todayJ = App.todayJalaliKey();
const endNear = App.jAddDays(todayJ, 3), endPast = App.jAddDays(todayJ, -2), endFar = App.jAddDays(todayJ, 60);
const invBase = { id: "ip1", name: "طرح ثبت جذب", required: 10000000000, minCapital: 100000000, capacity: 500000000, status: "در حال جمع‌آوری", startDate: todayJ, endDate: endFar, raised: 0, investors: [] };
const prog = App.ibPlanProgressNum(Object.assign({}, invBase, { raised: 300000000 }));
eq(prog.raised, 300000000, "progress carries the raised amount");
eq(prog.capacity, 500000000, "progress carries the capacity");
eq(prog.remaining, 200000000, "remaining is capacity minus raised");
eq(prog.pct, 60, "progress percentage is raised over capacity");
eq(prog.surplus, 0, "no surplus while raised stays under capacity");
eq(App.ibPlanShareCap(invBase), 500000000, "share cap is 5% of the required amount");
eq(App.ibInvestPreview(Object.assign({}, invBase, { raised: 300000000 }), 200000000).surplus, 0, "preview shows no surplus inside the capacity");
eq(App.ibInvestPreview(Object.assign({}, invBase, { raised: 300000000 }), 300000000).surplus, 100000000, "preview shows the surplus over the capacity");

/* مازاد: جذب بیشتر از ظرفیت */
const overPlan = Object.assign({}, invBase, { id: "ip2", raised: 600000000 });
const overAlerts = App.ibPlanAlerts(overPlan);
eq(overAlerts.some(a => a.kind === "surplus" && a.amount === 100000000), true, "surplus over capacity is flagged with its amount");
eq(overAlerts.some(a => a.text.includes("مازاد")), true, "surplus warning names the surplus");

/* کسری: جذب کمتر از حداقل سرمایه و نزدیک یا گذشته از مهلت */
const nearAlerts = App.ibPlanAlerts(Object.assign({}, invBase, { id: "ip3", raised: 40000000, endDate: endNear }));
eq(nearAlerts.some(a => a.kind === "deficit" && a.amount === 60000000), true, "deficit near the deadline carries the shortfall");
eq(nearAlerts.some(a => a.text.includes("کسری")), true, "deficit warning names the shortfall");
eq(App.ibPlanAlerts(Object.assign({}, invBase, { id: "ip4", raised: 40000000, endDate: endPast })).some(a => a.kind === "deficit"), true, "deficit past the deadline is flagged");
eq(App.ibPlanAlerts(Object.assign({}, invBase, { id: "ip5", raised: 40000000, endDate: endFar })).some(a => a.kind === "deficit"), false, "deficit far from the deadline is not flagged");
eq(App.ibPlanAlerts(Object.assign({}, invBase, { id: "ip6", raised: 100000000, endDate: endNear })).some(a => a.kind === "deficit"), false, "no deficit once raised reaches the minimum capital");

/* سهم هر مشتری: کمتر از حداقل سرمایه؛ اخطار سقف مجاز فعلاً خاموش است */
const sharePlan = Object.assign({}, invBase, { id: "ip7", investors: [
  { name: "مشتری کم", amount: 50000000 }, { name: "مشتری مجاز", amount: 200000000 }, { name: "مشتری زیاد", amount: 600000000 }
] });
const shareAlerts = App.ibPlanAlerts(sharePlan).filter(a => a.kind === "share");
eq(shareAlerts.length, 1, "only a share below the minimum is flagged while the cap alert is off");
eq(shareAlerts.some(a => a.investor === "مشتری کم" && a.text.includes("کمتر از حداقل سرمایه")), true, "share below the minimum capital is flagged");
eq(shareAlerts.some(a => a.investor === "مشتری زیاد"), false, "the cap alert is off for every plan");
eq(shareAlerts.some(a => a.investor === "مشتری مجاز"), false, "a share inside the allowed range is not flagged");
eq(App.ibInvestWarnings(invBase, 50000000).length, 1, "form warns about a share under the minimum");
eq(App.ibInvestWarnings(invBase, 600000000).length, 0, "form stays quiet about the share cap");
eq(App.ibInvestWarnings(invBase, 200000000).length, 0, "form stays quiet for an allowed share");

/* اعتبارسنجی و ثبت سرمایه‌گذاری */
eq(App.ibInvestValidate({ name: "", nid: "12", mobile: "1", amount: 0, date: "bad" }).length >= 4, true, "an incomplete investment record is rejected");
const invOk = { name: "مشتری اول", nid: "0123456789", mobile: "09123456789", amount: 200000000, date: todayJ, fund: "گنجینه زرین شهر", note: "واریز نقدی" };
eq(App.ibInvestValidate(invOk).length, 0, "a complete investment record passes");
App.ibPlanWriteAll([Object.assign({}, invBase, { raised: 300000000 })]);
const invAdded = App.ibInvestAdd("ip1", invOk, { confirmed: false });
eq(invAdded.ok, true, "an investment inside the capacity is added without confirmation");
eq(invAdded.raised, 500000000, "the amount is added to the plan raise");
const storedPlan = App.ibPlanReadAll().find(p => p.id === "ip1");
eq(storedPlan.raised, 500000000, "the new raise is stored on this device");
eq(storedPlan.status, "تکمیل‌شده", "a plan reaching its capacity completes and moves to the collected list automatically");
eq(storedPlan.investors.length, 1, "the investor joins the plan investors list");
eq(storedPlan.investors[0].fund, "گنجینه زرین شهر", "the fund or account is kept with the investment");
eq(storedPlan.investors[0].note, "واریز نقدی", "the note is kept with the investment");
eq(storedPlan.investors[0].date, todayJ, "the investment date is kept");
const invOver = App.ibInvestAdd("ip1", Object.assign({}, invOk, { name: "مشتری مازاد", amount: 100000000 }), { confirmed: false });
eq(invOver.needConfirm, true, "an investment over the capacity asks for confirmation first");
eq(invOver.surplus, 100000000, "the confirmation names the surplus amount");
eq(App.ibPlanReadAll().find(p => p.id === "ip1").investors.length, 1, "nothing is stored before the surplus is confirmed");
const invOverYes = App.ibInvestAdd("ip1", Object.assign({}, invOk, { name: "مشتری مازاد", amount: 100000000 }), { confirmed: true });
eq(invOverYes.ok, true, "a confirmed surplus investment is stored");
eq(invOverYes.raised, 600000000, "the confirmed surplus adds its full amount to the raise");
eq(App.ibPlanAlerts(invOverYes.plan).some(a => a.kind === "surplus"), true, "the surplus alert appears once raised passes capacity");
eq(App.ibPlanActionCardHtml(App.ibPlanReadAll()).includes("نیاز به اقدام"), true, "the action card is titled as needed");

/* کارت «نیاز به اقدام» بالای فهرست طرح‌ها و صفحهٔ طرح با نوار پیشرفت */
App.ibPlanWriteAll([Object.assign({}, invBase, {
  raised: 600000000,
  investors: [{ name: "مشتری کم", amount: 50000000, nid: "0123456789", mobile: "09120000000", date: todayJ }]
})]);
$("hubPlans").click();
eq(!!window.document.querySelector("#planActionCard"), true, "action card sits above the plans list");
const cardText = window.document.querySelector("#planActionCard").textContent;
eq(cardText.includes("طرح ثبت جذب"), true, "the card names the offending plan");
eq(cardText.includes("مازاد"), true, "the surplus warning appears in the action card");
eq(cardText.includes("کمتر از حداقل سرمایه"), true, "the share warning appears in the action card");
window.localStorage.removeItem("gozareshgiri-ibcrowd-dismissed");
const dismissBtn = window.document.querySelector('#planActionCard [data-alert-dismiss]');
eq(!!dismissBtn, true, "each action row offers a handled button");
dismissBtn.click();
eq($("planActionCard").textContent.includes("طرح ثبت جذب"), false, "a handled alert disappears from the action card");
window.localStorage.removeItem("gozareshgiri-ibcrowd-dismissed");
const planOpenBtn = window.document.querySelector('#planList [data-plan-open="ip1"]');
eq(!!planOpenBtn, true, "each plan row opens its plan page");
planOpenBtn.click();
eq(!!window.document.querySelector("#planProgress"), true, "the plan page shows the progress bar at the top");
eq($("planProgress").querySelector('[role="progressbar"]') !== null, true, "the progress bar is a real progressbar element");
eq($("planProgress").textContent.includes("جذب") && $("planProgress").textContent.includes("ظرفیت") && $("planProgress").textContent.includes("مانده"), true, "the progress block shows raised, capacity and remaining");
eq($("planProgress").textContent.includes("مازاد:"), true, "the plan page shows the amber surplus warning");

/* ثبت سرمایه‌گذاری از فرم صفحهٔ طرح */
App.ibPlanWriteAll([Object.assign({}, invBase, { raised: 300000000 })]);
$("hubPlans").click();
window.document.querySelector('#planList [data-plan-open="ip1"]').click();
$("planInvestBtn").click();
eq(!!$("ibInvestForm"), true, "the invest form opens from the plan page");
eq(["invName", "invNid", "invMobile", "invAmount", "invDate", "invFund", "invNote"].every(id => $(id)), true, "the invest form has every field");
$("invName").value = "مشتری دوم";
$("invNid").value = "0987654321";
$("invMobile").value = "09351234567";
$("invAmount").value = "20";
$("invDate").value = todayJ;
$("invFund").value = "صندوق تداوم";
$("invNote").value = "چک رمزدار";
submit("ibInvestForm");
const afterForm = App.ibPlanReadAll().find(p => p.id === "ip1");
eq(afterForm.raised, 500000000, "the form adds the amount to the plan raise");
eq(afterForm.investors.length, 1, "the form adds the investor to the plan");
eq(afterForm.investors[0].fund, "صندوق تداوم", "the fund or account is stored from the form");
eq(afterForm.investors[0].note, "چک رمزدار", "the note is stored from the form");
eq($("planPageMsg").textContent.includes("ثبت شد"), true, "saving the investment is confirmed on the plan page");

/* مازاد در فرم: اخطار کهربایی و درخواست تأیید برای ادامه */
$("planInvestBtn").click();
$("invName").value = "مشتری مازاد";
$("invNid").value = "0987654322";
$("invMobile").value = "09351234568";
$("invAmount").value = "10";
$("invDate").value = todayJ;
submit("ibInvestForm");
eq($("invConfirmBox").classList.contains("hidden"), false, "surplus over the capacity asks for confirmation");
eq($("invConfirmBox").textContent.includes("مازاد"), true, "the confirmation names the surplus amount");
eq(App.ibPlanReadAll().find(p => p.id === "ip1").investors.length, 1, "nothing is saved before the surplus is confirmed");
$("invConfirmYes").click();
const afterYes = App.ibPlanReadAll().find(p => p.id === "ip1");
eq(afterYes.raised, 600000000, "the confirmed investment pushes the raise past the capacity");
eq($("planProgress").textContent.includes("مازاد:"), true, "the plan page shows the surplus warning after confirming");
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");

/* تکمیل طرح و بایگانی تکمیل‌شده‌ها: انتقال با ثبت تاریخ، خلاصهٔ جذب و کسری/مازاد، تسویه و یادداشت، بازگشت به جریان */
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");
const doneBase = { id: "cp1", name: "طرح تکمیل آزمایشی", status: "در حال جمع‌آوری", required: 1000000000, capacity: 1000000000, minCapital: 100000000, startDate: todayJ, endDate: endFar, raised: 1000000000, investors: [{ name: "سرمایه‌گذار یک", amount: 600000000 }, { name: "سرمایه‌گذار دو", amount: 400000000 }] };
const notReady = Object.assign({}, doneBase, { id: "cp0", name: "طرح نیمه", raised: 400000000 });
App.ibPlanWriteAll([doneBase, notReady]);
eq(App.ibPlanReadyToComplete(doneBase), true, "a plan whose raise reached its target is ready to complete");
eq(App.ibPlanReadyToComplete(notReady), false, "a plan still under its target is not ready to complete");
eq(App.ibPlanComplete("cp0").ok, false, "completing before the target is reached is refused");
$("hubPlans").click();
eq(window.document.querySelector('#planList [data-plan-complete="cp1"]') !== null, true, "the ready plan shows the complete-plan button");
eq(window.document.querySelector('#planList [data-plan-complete="cp0"]'), null, "the unfinished plan has no complete-plan button");
window.document.querySelector('#planList [data-plan-complete="cp1"]').click();
const planDoneStored = App.ibPlanReadAll().find(p => p.id === "cp1");
eq(planDoneStored.status, "تکمیل‌شده", "completing moves the plan to the completed status");
eq(planDoneStored.completedAt, App.todayJalaliKey(), "the completion date is recorded in Jalali");
eq($("planListMsg").textContent.includes("تکمیل"), true, "completing is confirmed in the list message");
eq($("planList").textContent.includes("طرح تکمیل آزمایشی"), false, "the completed plan leaves the active list at once");
eq(!!$("planDoneBtn"), true, "the plans page offers the collected plans section separately");
eq($("planDoneCount").textContent.includes("۱"), true, "the collected plans button shows how many are done");
$("planDoneBtn").click();
const planDoneRows = [...window.document.querySelectorAll("#planDoneList tbody tr")];
eq(planDoneRows.length, 1, "the completed plan moves to the collected section");
const planDoneCells = [...planDoneRows[0].querySelectorAll("td")].map(td => td.textContent.trim());
eq(planDoneCells[0], todayJ.replace(/\d/g, n => "۰۱۲۳۴۵۶۷۸۹"[n]), "the collected row starts with the plan start date in Persian digits");
eq(planDoneCells[1].includes("طرح تکمیل آزمایشی") && planDoneCells[1].includes("بسته شد"), true, "the collected row names the completed plan with the closed badge");
eq(planDoneCells[2], "100 میلیون", "the collected row shows the raised summary in toman");
eq(planDoneCells[3], "بدون کسری و مازاد", "the collected row shows no deficit or surplus for an exact fill");
eq(planDoneCells[4], App.todayJalaliKey().replace(/\d/g, n => "۰۱۲۳۴۵۶۷۸۹"[n]), "the collected row shows the completion date");
eq(planDoneCells[5], "۲", "the collected row shows the number of investors");
eq(!!window.document.querySelector('#planDoneList [data-plan-open="cp1"]'), true, "the completed plan name opens its plan page with the investors");
eq(window.document.querySelector('#planDoneList [data-settle-plan="cp1"]'), null, "the collected list has no settlement column any more");
eq(window.document.querySelectorAll("#planDoneList thead th").length, 7, "the collected table has no settlement and note column");
/* بازگشت به جریان در صورت اشتباه */
window.document.querySelector('#planDoneList [data-plan-reopen="cp1"]').click();
const planReopened = App.ibPlanReadAll().find(p => p.id === "cp1");
eq(planReopened.status, "در حال جمع‌آوری", "reopening returns the plan to the collecting status");
eq(planReopened.completedAt, "", "reopening clears the completion date");
eq($("planDoneList").textContent.includes("هنوز طرحی تکمیل نشده"), true, "the collected section empties after reopening");
$("doneBackBtn").click();
eq($("planList").textContent.includes("طرح تکمیل آزمایشی"), true, "the reopened plan is back in the active list");
/* آیکن «بسته شد» کنار نام طرح: طرح را حتی پیش از رسیدن جذب به هدف می‌بندد و به جمع‌آوری‌شده‌ها می‌برد */
$("hubPlans").click();
const closeBtn = window.document.querySelector('#planList [data-plan-close="cp0"]');
eq(!!closeBtn && closeBtn.getAttribute("title") === "بسته شد", true, "the unfinished plan has the close icon beside its name");
closeBtn.click();
eq(App.ibPlanReadAll().find(p => p.id === "cp0").status, "تکمیل‌شده", "closing through the icon marks the plan closed");
eq($("planList").textContent.includes("طرح نیمه"), false, "the closed plan leaves the active list");
eq($("planListMsg").textContent.includes("بسته شد"), true, "closing is confirmed in the list message");
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");
/* خلاصهٔ مازاد و کسری */
const overDone = Object.assign({}, doneBase, { id: "cp2", name: "طرح مازاد", raised: 1200000000 });
const shortDone = Object.assign({}, doneBase, { id: "cp3", name: "طرح کسری", raised: 700000000 });
eq(App.ibPlanFundingSummary(overDone).surplus, 200000000, "funding summary reports the surplus over capacity");
eq(App.ibPlanGapText(overDone).includes("مازاد"), true, "surplus text names the surplus");
eq(App.ibPlanFundingSummary(shortDone).deficit, 300000000, "funding summary reports the deficit under the required amount");
eq(App.ibPlanGapText(shortDone).includes("کسری"), true, "deficit text names the shortfall");
/* دکمهٔ تکمیل در صفحهٔ طرح و بازگشت از همان‌جا */
App.ibPlanWriteAll([Object.assign({}, doneBase, { raised: 1000000000 })]);
$("hubPlans").click();
window.document.querySelector('#planList [data-plan-open="cp1"]').click();
eq(!!$("planCompleteBtn"), true, "the plan page offers the complete-plan button once the target is reached");
$("planCompleteBtn").click();
eq(App.ibPlanReadAll().find(p => p.id === "cp1").status, "تکمیل‌شده", "completing from the plan page stores the completed status");
eq($("planPageMsg").textContent.includes("تکمیل"), true, "completing from the plan page is confirmed");
eq(!!$("planReopenBtn"), true, "the completed plan page offers going back to collecting");
$("planReopenBtn").click();
eq(App.ibPlanReadAll().find(p => p.id === "cp1").status, "در حال جمع‌آوری", "going back from the plan page returns it to collecting");
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");

/* دادهٔ اولیهٔ طرح‌ها از دو فایل اکسل: تطبیق نام طرح/متقاضی/تاریخ شروع، مبالغ ریالی و سرمایه‌گذاران */
const seedInternal = [
  ["تاریخ شروع طرح", "نام طرح", "مبلغ ظرفیت", "مبلغ جذب شده", "کسری /مازاد طرح", "مازاد", "مجموع ظرفیت", "تعداد سرمایه گذار", "زمان واریز سود", "درصد سود سالانه", "نوع فعالیت", "ضمانت"],
  ["14030710", "تکران مبرد 2", "1000", "900", "-300", "200", "1200", "2", "20", "34", "تولید یخچال", "ملی"],
  ["14040120", "تکران مبرد 3", "1500", "1500", "0", "0", "1500", "1", "20", "36", "تولید یخچال", "ملی"]
];
const seedSite = [
  ["نام طرح", "عنوان طرح", "نهاد مالی", "نوع طرح", "متقاضی", "نام سکو", "نماد طرح", "مبلغ مورد نیاز طرح (ریال)", "حداقل سرمایه مورد نیاز (ریال)", "شروع طرح", "سررسید طرح", "شیوه پرداخت سود پیش بینی شده (بدون تضمین سود)"],
  ["تکران یخچال", "تأمین سرمایه در گردش شرکت تکران مبرد جهت یخچال", "تأمین سرمایه تمدن", "شناور", "شرکت تکران مبرد", "سکوی تأمین مالی آی بی کراد", "مبردکراد", "500000000000", "300000000000", "1403/07/15", "1404/07/15", "3 ماهه"],
  ["تکران آبسردکن", "تأمین سرمایه در گردش شرکت تکران مبرد جهت آبسردکن", "تأمین سرمایه تمدن", "شناور", "شرکت تکران مبرد", "سکوی تأمین مالی آی بی کراد", "آییستکول", "250000000000", "150000000000", "1404/01/25", "1405/01/25", "3 ماهه"]
];
const seedInvestors = [
  ["تاریخ جذب", "نام و نام خانوادگی ", "کدملی", "شماره همراه", "مبلغ", "حساب بانکی/ مبدا صندوق ", "", "ملاحضات", "مبلغ آزاد جذب شده (ریال)", "تعدادواحد", "Column1"],
  ["14/07/1403", "مشتری نمونه", "0123456789", "09123456789", "900", "گنجینه زرین شهر", "تکران مبرد 2", "یادداشت نمونه", "9000000000", "1000", ""]
];
const seedPlans = App.ibSeedBuildPlans(seedInternal, seedSite, seedInvestors);
eq(seedPlans.length, 2, "each excel plan is linked to its site plan");
const seedPlan = seedPlans.find(p => p.shortName === "تکران مبرد 2");
const seedDonePlan = seedPlans.find(p => p.shortName === "تکران مبرد 3");
eq(seedPlan.name, "تأمین سرمایه در گردش شرکت تکران مبرد جهت یخچال", "the site full title becomes the plan name");
eq(seedPlan.symbol, "مبردکراد", "the site symbol is kept on the seeded plan");
eq(seedPlan.applicant, "شرکت تکران مبرد", "the applicant comes from the site export");
eq(seedPlan.category, "تولید یخچال", "the activity type of the internal sheet is the category");
eq(seedPlan.required, 1000 * App.IB_SEED_TOMAN, "the required amount is the branch's announced capacity from the excel in rial");
eq(seedPlan.minCapital, 0, "the site-wide minimum does not apply to the smaller branch amount");
eq(seedPlan.planTotal, 500000000000, "the whole plan amount from the site is kept for reference");
eq(seedPlan.capacity, 1200 * App.IB_SEED_TOMAN, "the capacity total is converted from million toman to rial");
eq(seedPlan.raised, 900 * App.IB_SEED_TOMAN, "the raised amount is converted from million toman to rial");
eq(seedPlan.excess, 200 * App.IB_SEED_TOMAN, "the excess amount is converted to rial too");
eq(seedPlan.startDate, "1403/07/15", "the site start date is kept in Jalali");
eq(seedPlan.endDate, "1404/07/15", "the site maturity date is kept in Jalali");
eq(seedPlan.profitPeriod, "3 ماهه", "the profit payment period comes from the site export");
eq(seedPlan.annualProfitRate, 34, "the annual profit rate comes from the internal sheet");
eq(seedPlan.profitDay, "20", "the profit day comes from the internal sheet");
eq(seedPlan.guarantee, "ملی", "the guarantee text comes from the internal sheet");
eq(seedPlan.status, "در حال جمع‌آوری", "a plan short of its capacity is still collecting");
eq(seedDonePlan.status, "تکمیل‌شده", "a plan whose collected amount reaches capacity is completed");
eq(seedDonePlan.symbol, "آییستکول", "the second plan of the same company links to the other site row by start date");
eq(seedPlan.investors.length, 1, "investors of the internal sheet join their plan");
eq(seedPlan.investors[0].nid, "0123456789", "the investor national ID is kept with leading zero");
eq(seedPlan.investors[0].amount, 900 * App.IB_SEED_TOMAN, "the investor amount is converted to rial");
eq(seedPlan.investors[0].date, "1403/07/14", "investor dates in day/month/year become year/month/day");
eq(seedPlan.investors[0].fund, "گنجینه زرین شهر", "the fund or bank of the investor is kept");
eq(seedPlan.investors[0].note, "یادداشت نمونه", "the investor note is kept");
eq(seedDonePlan.investors.length, 0, "a plan without investors stays empty");
/* مشتریان در انتظار: هر مشتری شیت سرمایه‌گذاران که ردیفی بدون طرح دارد، حتی اگر در طرح‌های قبلی سرمایه‌گذاری کرده باشد */
const seedWaitRows = [
  ["تاریخ جذب", "نام و نام خانوادگی ", "کدملی", "شماره همراه", "مبلغ", "حساب بانکی/ مبدا صندوق ", "", "ملاحضات", "مبلغ آزاد جذب شده (ریال)", "تعدادواحد", "Column1"],
  ["14/07/1403", "مشتری منتظر", "0123456789", "", "100", "گنجینه - ملت", "", "یادداشت انتظار", "", ""],
  ["15/07/1403", "مشتری منتظر", "0123456789", "09123456789", "50", "شهر", "", "", "", ""],
  ["14/07/1403", "مشتری دارای طرح", "0987654321", "09121111111", "200", "ملت", "تکران مبرد 2", "", "", ""],
  ["14/07/1403", "مشتری بی‌مبلغ", "0111111111", "09120000000", "", "شهر", "", "", "", ""]
];
const seedWaiting = App.ibSeedBuildWaiting(seedWaitRows, new Map([["123456789", "09123456789"]]));
eq(seedWaiting.length, 1, "every customer with a no-plan row is one waiting customer");
eq(seedWaiting[0].name, "مشتری منتظر", "the waiting customer name comes from the excel");
eq(seedWaiting[0].nid, "0123456789", "the waiting customer national ID is kept");
eq(seedWaiting[0].amount, 150 * App.IB_SEED_TOMAN, "the waiting amount sums every no-plan row of the customer");
eq(seedWaiting[0].date, "1403/07/15", "the latest no-plan date becomes the waiting date");
eq(seedWaiting[0].fund, "شهر", "the fund of the latest no-plan row comes with the waiting customer");
eq(seedWaiting[0].mobile, "09123456789", "the waiting customer mobile comes from the investors sheet");
eq(seedWaiting[0].note, "یادداشت انتظار", "the note of the no-plan rows is kept");
eq(seedWaiting[0].status, "waiting", "a seeded waiting customer starts in waiting state");
eq(App.ibSeedBuildWaiting([["بدون سرستون"]]).length, 0, "rows without a customer or amount give no waiting records");
eq(App.ibFixMobile("9156255302"), "09156255302", "a 10-digit mobile gets its leading zero");
/* فهرست کامل سرمایه‌گذاران و فهرست هوشمند مشتریان: هر مشتری یک سطر با طرح‌ها، مبلغ آزاد، در انتظار و صندوق/حساب */
const seedInvList = App.ibSeedBuildInvestors(seedInvestors, seedPlans);
eq(seedInvList.length, 1, "every investor row of the excel becomes a customer record");
eq(seedInvList[0].freeAmount, 9000000000, "the free amount column is kept in rial");
eq(seedInvList[0].planId, seedPlan.id, "the investor row links to its plan by excel plan name");
eq(seedInvList[0].note, "یادداشت نمونه", "the excel note is kept as the investor description");
const fb1 = App.ibFundBankSplit("گنجینه - ملت");
eq(fb1.fund, "صندوق گنجینه زرین شهر", "the source fund is read before the dash and named fully");
eq(fb1.bank, "بانک ملت", "the payout bank is read after the dash");
const fb2 = App.ibFundBankSplit("آزادشهر");
eq(fb2.fund, "پول آزاد", "a free amount keeps its fund marker");
eq(fb2.bank, "بانک شهر", "the bank after the fund marker is the payout account");
const fb3 = App.ibFundBankSplit("ملی");
eq(fb3.bank, "بانک ملی", "a single bank name is the payout account");
eq(App.ibFundBankText("گنجینه زرین شهر"), "صندوق گنجینه زرین شهر", "a full fund name is shown as its صندوق");
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");
window.localStorage.removeItem("gozareshgiri-ibcrowd-investors");
window.localStorage.removeItem("gozareshgiri-ibcrowd-waiting");
App.ibPlanWriteAll([Object.assign({}, seedPlan, { id: "c1", investors: [] }), Object.assign({}, seedPlan, { id: "c2", shortName: "طرح دوم", investors: [] })]);
window.localStorage.setItem("gozareshgiri-ibcrowd-investors", JSON.stringify([
  { name: "مشتری یکتا", nid: "0012345678", mobile: "09120000000", amount: 200000000, freeAmount: 50000000, date: "1404/01/01", fund: "گنجینه - ملت", plan: "طرح یک", planId: "c1" },
  { name: "مشتری یکتا", nid: "0012345678", mobile: "09120000000", amount: 300000000, freeAmount: 0, date: "1404/02/01", fund: "گنجینه - ملت", plan: "طرح دوم", planId: "c2" }
]));
window.localStorage.setItem("gozareshgiri-ibcrowd-waiting", JSON.stringify([{ id: "w1", name: "مشتری یکتا", nid: "0012345678", mobile: "09120000000", amount: 100000000, target: "طرح بعدی", date: "1404/03/01", status: "waiting" }]));
const cust = App.ibCustomersList();
eq(cust.length, 1, "a customer with several investments and a waiting amount is one row");
eq(cust[0].total, 500000000, "the customer row sums every investment");
eq(cust[0].free, 50000000, "the customer row sums the free amounts");
eq(cust[0].waiting, 100000000, "the customer row shows the waiting amount");
eq(cust[0].plans.size, 2, "the customer row lists every plan they invested in");
eq(cust[0].funds.join(","), "صندوق گنجینه زرین شهر", "the current fund is shown for the customer");
eq(cust[0].banks.join(","), "بانک ملت", "the payout bank is shown for the customer");
$("hubInvestors").click();
eq($("custList").textContent.includes("مشتری یکتا"), true, "the investors page lists the customer once");
const custPlanCells = [...window.document.querySelectorAll("#custList .cust-plan")].map(el => el.textContent.trim());
eq(custPlanCells.length, 2, "the customer row lists both plans once");
eq(custPlanCells.some(t => t.includes("طرح یک") && t.includes("20")), true, "the first plan shows its amount in million toman");
eq(custPlanCells.some(t => t.includes("طرح دوم") && t.includes("30")), true, "the second plan shows its amount in million toman");
eq($("custSummary").textContent.includes("50 میلیون تومان"), true, "the summary totals the investments in million toman");
eq($("custList").textContent.includes("10") && !$("custList").textContent.includes("طرح بعدی"), true, "the row shows the waiting amount without a target plan line");
eq($("custList").textContent.includes("ملت"), true, "the row shows where the amount is paid");
/* شماره موبایل در جدول فارسی نباید برعکس دیده شود: جهت چپ‌به‌راست جدا */
const custMobileCell = window.document.querySelector("#custList .cust-sub .mobile-num");
eq(!!custMobileCell && custMobileCell.getAttribute("dir") === "ltr" && custMobileCell.textContent === "0912-000-0000", true, "the customer mobile is isolated left-to-right and shown as 0912-000-0000");
eq(App.ibMobileHtml("09358424402"), '<bdi class="mobile-num" dir="ltr">0935-842-4402</bdi>', "mobile cells carry a left-to-right isolated wrapper");
eq(html.includes(".mobile-num { direction: ltr; unicode-bidi: isolate;"), true, "the mobile number style keeps its digits left-to-right in Persian text");
/* طرح‌های قبلی: آخرین ستون با تعداد و آیکن نمایش؛ مشتری بدون طرح «جدید» */
eq($("custList").textContent.includes("طرح‌های قبلی") && !$("custList").textContent.includes("طرح‌ها و مبالغ"), true, "plans and amounts moved to the last column named طرح‌های قبلی");
const custHeads = [...window.document.querySelectorAll("#custList thead th")].map(t => t.textContent.trim());
eq(custHeads[custHeads.length - 1], "طرح‌های قبلی", "the last column header is طرح‌های قبلی");
eq(window.document.querySelector("#custList .cust-prev-num").textContent.includes("۲"), true, "the number of previous plans is written");
const prevBox = window.document.querySelector("#custList .cust-prev-box");
eq(prevBox.classList.contains("hidden"), true, "previous plans are hidden behind the icon at first");
window.document.querySelector("#custList [data-cust-prev]").click();
eq(prevBox.classList.contains("hidden"), false, "clicking the icon shows the previous plans");
window.localStorage.setItem("gozareshgiri-ibcrowd-waiting", JSON.stringify([
  { id: "w1", name: "مشتری یکتا", nid: "0012345678", mobile: "09120000000", amount: 100000000, target: "طرح بعدی", date: "1404/03/01", status: "waiting" },
  { id: "w2", name: "مشتری جدید", nid: "0099999999", mobile: "09120000009", amount: 50000000, date: "1404/04/01", status: "waiting", fund: "گنجینه", bank: "شهر" }
]));
$("hubInvestors").click();
const newCustRow = [...window.document.querySelectorAll("#custList tbody tr")].find(tr => tr.textContent.includes("مشتری جدید"));
eq(!!newCustRow && newCustRow.textContent.includes("جدید"), true, "a customer with no previous plan shows جدید");
eq(!!newCustRow.querySelector(".cust-prev"), false, "a new customer has no previous-plans icon");
window.localStorage.removeItem("gozareshgiri-ibcrowd-investors");
window.localStorage.removeItem("gozareshgiri-ibcrowd-waiting");
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");
const seededShape = App.ibPlanValidate({
  name: seedPlan.name, required: seedPlan.required, minCapital: seedPlan.minCapital,
  startDate: seedPlan.startDate, endDate: seedPlan.endDate
}, [], null);
eq(seededShape.ok, true, "a seeded plan passes the plan validation as it is");

/* صافی و جست‌وجوی فهرست طرح‌ها: فقط روی نمای صفحه اثر دارد */
App.ibPlanWriteAll(seedPlans);
$("hubPlans").click();
eq($("planList").textContent.includes("تکران مبرد 2"), true, "the collecting plan is listed with its short excel name");
eq($("planList").textContent.includes("تأمین سرمایه در گردش شرکت تکران مبرد جهت یخچال"), false, "the long full name stays out of the plans table");
eq($("planList").textContent.includes("۱۴۰۴/۰۷/۱۵"), true, "the list shows the profit payment (maturity) date in Persian digits");
eq($("planCount").textContent.includes("۲"), true, "the counter shows how many plans are shown");
eq(!!$("planReseedBtn"), true, "the plans page offers reloading the seed excel files");
$("planDoneBtn").click();
eq($("planDoneList").textContent.includes("تکران مبرد 3"), true, "the completed plan sits in the collected section");
$("doneBackBtn").click();
App.ibPlansFilter.q = "آبسردکن";
eq(App.ibPlansListHtml().includes("یخچال"), false, "search narrows the collecting list by name");
eq(App.ibPlansDoneHtml().includes("تکران مبرد 3"), true, "search matches the completed list too");
App.ibPlansFilter.q = "";
App.ibPlansFilter.status = "تکمیل‌شده";
eq(App.ibPlansListHtml().includes("تکران مبرد 2"), false, "the status filter hides collecting plans when completed is chosen");
eq(App.ibPlansDoneHtml().includes("تکران مبرد 3"), true, "the status filter keeps completed plans");
App.ibPlansFilter.status = "در حال جمع‌آوری";
eq(App.ibPlansListHtml().includes("تکران مبرد 2"), true, "the collecting status filter keeps collecting plans");
App.ibPlansFilter.status = "";
App.ibPlansFilter.category = "تولید یخچال";
eq(App.ibPlansListHtml().includes("تکران مبرد 2"), true, "the category filter keeps plans of that category");
App.ibPlansFilter.category = "دستهٔ دیگر";
eq(App.ibPlansListHtml().includes("تکران مبرد 2"), false, "another category hides the plans");
App.ibPlansFilter.category = "";
eq(App.ibPlanFilterMatch(seedPlan), true, "with no filter every plan matches");

/* صفحهٔ مشخصات طرح: همهٔ فیلدهای طرح و فهرست سرمایه‌گذاران با جمع مبالغ */
$("hubPlans").click();
window.document.querySelector('#planList [data-plan-open]').click();
const planFacts = $("hubView").textContent;
eq(planFacts.includes("نام کوتاه (اکسل)") && planFacts.includes("تکران مبرد 2"), true, "the plan page shows the short excel name");
eq(planFacts.includes("درصد سود سالانه") && planFacts.includes("۳۴"), true, "the plan page shows the annual profit rate");
eq(planFacts.includes("ضمانت") && planFacts.includes("ملی"), true, "the plan page shows the guarantee text");
eq(planFacts.includes("روز واریز سود") && planFacts.includes("دورهٔ پرداخت سود"), true, "the plan page shows profit day and period");
eq(planFacts.includes("نهاد مالی") && planFacts.includes("نوع طرح"), true, "the plan page shows the financial institution and plan type");
eq($("planInvestors").textContent.includes("مشتری نمونه"), true, "the plan page lists the investors of the seeded plan");
eq($("planInvestors").textContent.includes("0123456789"), true, "the investor national ID shows in the plan investors table");
eq($("planInvestors").textContent.includes("گنجینه زرین شهر"), true, "the investor fund shows in the investors table");
eq($("planInvestors").textContent.includes("جمع"), true, "the investors table carries a total row");

/* دادهٔ آی بی کراد روی کامپیوتر: طرح‌ها، سرمایه‌گذاران و مشتریان در انتظار از رایانهٔ اصلی شعبه (نه اینترنت) می‌آیند */
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");
window.localStorage.setItem("gozareshgiri-ibcrowd-seeded", "1");
const seedSharedKind = App.SHARED.kind;
App.SHARED.kind = "lan";
window.fetch = async () => ({ ok: true, json: async () => ({ ok: true, plans: seedPlans }) });
/* دو فراخوان با فاصله: هر همگام‌سازی پیش‌زمینه در جریان هم فرصت می‌یابد تمام شود؛
   هدف آزمون، وضعیت نهایی انبار است: طرح‌های کامپیوتر اصلی روی این دستگاه می‌نشینند */
await App.ibPlansSync();
await new Promise(r => setTimeout(r, 30));
await App.ibPlansSync();
await new Promise(r => setTimeout(r, 30));
eq(App.ibPlanReadAll().length, seedPlans.length, "the main computer plans are stored on this computer");
const localBeforeSync = JSON.stringify(App.ibPlanReadAll());
await App.ibPlansSync();
await new Promise(r => setTimeout(r, 30));
eq(JSON.stringify(App.ibPlanReadAll()), localBeforeSync, "the local copy stays the same when nothing changed");
/* مشتریان در انتظار ذخیره‌شده روی رایانهٔ اصلی هم روی این دستگاه می‌نشینند */
window.fetch = async () => ({ ok: true, json: async () => ({ ok: true, plans: seedPlans, waiting: [{ id: "w9", name: "مشتری منتظر", nid: "0012345678", mobile: "09120000000", amount: 1000, target: "تکران مبرد", note: "", status: "waiting" }] }) });
await App.ibPlansSync();
await new Promise(r => setTimeout(r, 30));
const waitStored = JSON.parse(window.localStorage.getItem("gozareshgiri-ibcrowd-waiting") || "[]");
eq(waitStored.length, 1, "waiting customers stored on the main computer are adopted");
eq(waitStored[0].name, "مشتری منتظر", "the adopted waiting customer keeps its name");
window.localStorage.removeItem("gozareshgiri-ibcrowd-waiting");
delete window.fetch;
App.SHARED.kind = seedSharedKind;

/* دادهٔ اولیه فقط یک‌بار خوانده می‌شود؛ پس از آن دیگر از سرور خوانده نمی‌شود */
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");
let seedFetches = 0;
window.fetch = async () => { seedFetches++; return { ok: false, status: 404 }; };
window.localStorage.setItem("gozareshgiri-ibcrowd-seeded", "1");
eq(await App.ibSeedLoad(), false, "the seed is never read again after its first load");
eq(seedFetches, 0, "no server request is made for the seed once it is marked loaded");
window.localStorage.removeItem("gozareshgiri-ibcrowd-seeded");
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");
eq(await App.ibSeedLoad(), false, "reading seed files without fetch fails clearly");
$("hubPlans").click();
eq($("hubView").textContent.includes("بارگذاری نشد"), true, "missing seed files give a clear note on the plans page");
eq(!!$("planSeedBtn"), true, "the note offers loading the seed again");
delete window.fetch;
window.localStorage.removeItem("gozareshgiri-ibcrowd-seeded");

/* بارگذاری مجدد از اکسل: دادهٔ کامل با دادهٔ همین کامپیوتر یک می‌شود؛ طرح‌های دستی و ثبت‌های کاربر حفظ می‌شوند */
const siteOnly = App.ibSeedPlansFromSite(seedSite);
const rebuiltSeed = App.ibSeedBuildPlans(seedInternal, seedSite, seedInvestors);
const manualPlan = { id: "manual-1", name: "طرح دستی نمونه", source: "user", investors: [], status: "در حال جمع‌آوری", raised: 0, createdAt: "2025-01-01T00:00:00.000Z" };
const mergedSeed = App.ibSeedMergePlans(rebuiltSeed, siteOnly.concat([manualPlan]));
eq(mergedSeed.length, 3, "merging keeps the manual plan and every rebuilt plan");
const mergedPlan = mergedSeed.find(p => p.name === seedPlan.name);
eq(mergedPlan.id, "ibcrowd-site-1", "the merged plan keeps the id the waiting list already knows");
eq(mergedPlan.required, 1000 * App.IB_SEED_TOMAN, "the merge fills the empty required amount from the excel");
eq(mergedPlan.capacity, 1200 * App.IB_SEED_TOMAN, "the merge fills the empty capacity from the excel");
eq(mergedPlan.investors.length, 1, "the merge brings the excel investors into the half-loaded plan");
eq(mergedPlan.source, "seed", "the merged plan counts as fully seeded");
eq(!!mergedSeed.find(p => p.id === "manual-1"), true, "the manually created plan survives the merge");
const mergedTwice = App.ibSeedMergePlans(rebuiltSeed, mergedSeed.filter(p => p.source !== "user"));
eq(mergedTwice.find(p => p.name === seedPlan.name).investors.length, 1, "merging twice does not duplicate the investors");
const userEdited = Object.assign({}, mergedPlan, { raised: 123, investors: mergedPlan.investors.concat([{ name: "ثبت دستی", nid: "0999999999", amount: 123 }]) });
const mergedKept = App.ibSeedMergePlans(rebuiltSeed, [userEdited]);
const keptPlan = mergedKept.find(p => p.name === seedPlan.name);
eq(keptPlan.raised, 123, "the user's own raised amount survives the merge");
eq(keptPlan.investors.length, 2, "the user's own investment entry survives the merge");
/* بارگذاری مجدد بدون فایل داخلی، دادهٔ روی کامپیوتر را دست نمی‌زند */
App.ibPlanWriteAll(siteOnly);
const siteOnlySnapshot = JSON.stringify(siteOnly);
seedFetches = 0;
window.fetch = async () => { seedFetches++; return { ok: false, status: 404 }; };
eq(await App.ibSeedLoad(true), false, "reloading without the excel files fails clearly");
eq(JSON.stringify(App.ibPlanReadAll()), siteOnlySnapshot, "a failed reload changes no plan data");
eq(seedFetches > 0, true, "the reload actually tried the server");
delete window.fetch;
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");

/* خروجی اکسل و چاپ سرمایه‌گذاران طرح: دو شیت «طرح‌ها» و «سرمایه‌گذاران»، سند چاپی با سرصفحه، و بی‌طرفی خروجی */
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");
App.ibPlanWriteAll(seedPlans);
const beforeExport = JSON.stringify(App.ibPlanReadAll());
const exportSheets = App.ibPlansExportSheets();
eq(exportSheets.length, 2, "the plans export carries exactly two sheets");
eq(exportSheets[0].name, "طرح‌ها", "first sheet is named plans");
eq(exportSheets[1].name, "سرمایه‌گذاران", "second sheet is named investors");
const planHead = exportSheets[0].rows[0];
eq(planHead.includes("جذب (ریال)") && planHead.includes("کسری یا مازاد") && planHead.includes("درصد پیشرفت") && planHead.includes("وضعیت"), true, "plans sheet carries raised, gap, progress and status columns");
eq(["نام کامل طرح", "نام کوتاه", "نماد", "متقاضی", "دستهٔ فعالیت", "نهاد مالی", "نوع طرح", "مبلغ مورد نیاز (ریال)", "حداقل سرمایه (ریال)", "قیمت اسمی (ریال)", "تاریخ شروع", "تاریخ سررسید", "دورهٔ پرداخت سود", "درصد سود سالانه", "روز واریز سود", "نوع فعالیت", "ضمانت", "ظرفیت (ریال)", "مازاد (ریال)", "ظرفیت پایه (ریال)", "توضیح"].every(h => planHead.includes(h)), true, "plans sheet carries every field of a plan");
eq(exportSheets[0].rows.length, 1 + seedPlans.length, "plans sheet has one row per plan plus the header");
const exportedPlan = exportSheets[0].rows.find(r => r[0] === seedPlan.name);
eq(exportedPlan[20], seedPlan.raised, "exported plan carries the raised amount");
eq(exportedPlan[21], App.ibPlanProgressNum(seedPlan).pct, "exported plan carries the progress percentage");
eq(exportedPlan[22], "کسری: " + (seedPlan.required - seedPlan.raised).toLocaleString("en-US") + " ریال", "exported plan carries the deficit or surplus text");
eq(exportedPlan[23], "در حال جمع‌آوری", "exported plan carries its status");
eq(exportedPlan[27], 1, "exported plan counts its investors");
const exportSurplus = App.ibPlansExportSheets([Object.assign({}, doneBase, { raised: 1200000000 })])[0].rows[1][22];
eq(exportSurplus.includes("مازاد"), true, "a surplus plan is marked with its surplus in the export");
const exportDeficit = App.ibPlansExportSheets([Object.assign({}, doneBase, { raised: 700000000 })])[0].rows[1][22];
eq(exportDeficit.includes("کسری"), true, "a short plan is marked with its deficit in the export");
const invHead = exportSheets[1].rows[0];
eq(invHead[0], "نام طرح", "investors sheet starts with the plan name column");
eq(["نام سرمایه‌گذار", "کد ملی", "شماره همراه", "مبلغ (ریال)", "تاریخ", "صندوق یا حساب", "یادداشت"].every(h => invHead.includes(h)), true, "investors sheet carries every investor column");
eq(exportSheets[1].rows.length, 2, "investors sheet lists the seeded investor with their plan name");
eq(exportSheets[1].rows[1][0], seedPlan.name, "each investor row carries the name of their plan");
eq(exportSheets[1].rows[1][1], "مشتری نمونه", "investor row carries the investor name");
eq(exportSheets[1].rows[1][4], 900 * App.IB_SEED_TOMAN, "investor row carries the invested amount");
eq(JSON.stringify(App.ibPlanReadAll()), beforeExport, "building the export changes no plan data");

/* دسترسی بخش آی بی کراد: فقط پرسنل مجاز شعبه مشهد (یحیی‌پور، دوگانی، مهذب، رحیم‌نیا) */
window.localStorage.removeItem("gozareshgiri-sessions");
eq(App.applyIbAccess(), true, "with no open session the hub keeps its default state");
window.localStorage.setItem("gozareshgiri-sessions", JSON.stringify([{ nid: "1583181415", in: "2025-01-01", out: null }]));
eq(App.applyIbAccess(), false, "personnel without permission do not get the iBCrowd tiles");
eq($("hubPlans").classList.contains("hidden"), true, "the plans tile hides for other personnel");
eq($("hubWait").classList.contains("hidden"), true, "the waiting tile hides for other personnel");
$("hubPlans").click();
eq($("hubView").textContent.includes("مجاز"), true, "opening the plans section without permission shows the denial note");
eq(!$("planList"), true, "no plan data renders without permission");
window.localStorage.setItem("gozareshgiri-sessions", JSON.stringify([{ nid: "5729981562", in: "2025-01-01", out: null }]));
eq(App.applyIbAccess(), true, "Yahyapour's session unlocks the iBCrowd tiles");
eq($("hubPlans").classList.contains("hidden"), false, "the plans tile shows for the allowed user");
eq(App.ibAccessOk("0922272956"), true, "Dogani is allowed by national id");
eq(App.ibAccessOk("0923077545"), true, "Mahzab is allowed by national id");
eq(App.ibAccessOk("0919924980"), true, "Rahimnia is allowed by national id");
eq(App.ibAccessOk("1583181415"), false, "other staff are not allowed");
window.localStorage.setItem("gozareshgiri-sessions", JSON.stringify([{ nid: "5729981562", in: "2025-01-01", out: null }]));

/* دکمهٔ خروجی در صفحهٔ طرح‌ها و ساخت واقعی فایل اکسل */
const madeDownload = [];
const origCreateObjectURL = window.URL.createObjectURL;
const origRevokeObjectURL = window.URL.revokeObjectURL;
window.URL.createObjectURL = () => "blob:plans";
window.URL.revokeObjectURL = () => {};
const origAppend = window.document.body.appendChild.bind(window.document.body);
window.document.body.appendChild = function (el) {
  if (el && el.tagName === "A") {
    el.click = () => madeDownload.push({ name: el.download, href: el.href });
    return el;
  }
  return origAppend(el);
};
$("hubPlans").click();
eq(!!$("planExportBtn"), true, "the plans page has an export button");
$("planExportBtn").click();
eq(madeDownload.length, 1, "the export button downloads one file");
eq(madeDownload[0].name.includes("طرح") && madeDownload[0].name.endsWith(".xlsx"), true, "the exported file is an xlsx named after the plans");
eq($("planListMsg").textContent.includes("دانلود"), true, "the export is confirmed on the page");
window.document.body.appendChild = origAppend;
window.URL.createObjectURL = origCreateObjectURL;
window.URL.revokeObjectURL = origRevokeObjectURL;
const exportedXlsx = await App.parseXLSXBuffer(App.writeXlsx(exportSheets));
eq(exportedXlsx.sheets.map(s => s.name), ["طرح‌ها", "سرمایه‌گذاران"], "the written workbook opens back with both sheets");
eq(exportedXlsx.sheets[0].rows[1][0], seedPlans[0].name, "the written workbook keeps the plan names");
eq(exportedXlsx.sheets[1].rows[1][0], seedPlan.name, "the written workbook keeps the investor plan names");

/* دکمهٔ چاپ فهرست سرمایه‌گذاران در صفحهٔ هر طرح: سرصفحهٔ نام طرح، تاریخ و جمع مبالغ */
$("hubPlans").click();
window.document.querySelector('#planList [data-plan-open]').click();
eq(!!$("planPrintBtn"), true, "the plan page has a print-investors button");
$("planPrintBtn").click();
eq($("planPrintOverlay").classList.contains("hidden"), false, "the print document opens");
const printText = $("planPrintBody").textContent;
eq(printText.includes(seedPlan.name), true, "the print document names the plan in its header");
eq(printText.includes("تاریخ چاپ"), true, "the print document carries the print date");
eq(printText.includes("جمع مبالغ") && printText.includes("900 میلیون تومان"), true, "the print document carries the total amount in million toman");
eq(printText.includes("مشتری نمونه") && printText.includes("تاریخ جذب") === false, true, "the print document lists the plan investors");
eq($("planPrintBody").querySelectorAll("tbody tr").length, 2, "the print document has one row per investor plus the total row");
eq(JSON.stringify(App.ibPlanReadAll()), beforeExport, "opening the print document changes no plan data");
$("planPrintClose").click();
eq($("planPrintOverlay").classList.contains("hidden"), true, "the print document closes");
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");
window.localStorage.removeItem("gozareshgiri-sessions");

/* به‌روزرسانی خود پوستهٔ ویندوزی: نوار «نسخهٔ تازه آماده است» و دکمهٔ نصب بی‌درنگ */
window.desktop = { updateInstallNow: () => { updateInstallClicked++; } };
let updateInstallClicked = 0;
App.applyDesktopUpdateStatus({ state: "downloaded", version: "1.17.0" });
eq(!!$("updateBar"), true, "the shell update banner appears when a new shell version is downloaded");
eq($("updateBar").textContent.includes("1.17.0"), true, "the update banner names the new version");
$("updateNowBtn").click();
eq(updateInstallClicked, 1, "the install-now button asks the shell to install and relaunch");
App.applyDesktopUpdateStatus({ state: "error" });
eq(!$("updateBar"), true, "the update banner goes away when there is no pending update");
delete window.desktop;

/* گفت‌وگوی شعبه: پیام گروهی و خصوصی، حضور آنلاین، شمارش خوانده‌نشده، اعلان و اعلان فوری */
window.localStorage.removeItem("gozareshgiri-chat-local");
window.localStorage.removeItem("gozareshgiri-chat-read-5729981562");
window.localStorage.setItem("gozareshgiri-sessions", JSON.stringify([{ nid: "5729981562", name: "حسین یحیی پور", in: "2025-01-01", out: null }]));
const chatCalls = [];
let chatServerMessages = [
  { id: "c-old", from: { nid: "0922272956", name: "دوگانی" }, to: "all", text: "پیام قدیمی گروه", alert: false, at: "2025-01-01T08:00:00.000Z" }
];
const chatServerOnline = [{ nid: "0922272956", name: "دوگانی", lastSeen: Date.now() }];
let chatServerGroups = [];
const chatGroupPosts = [];
const chatTemplatePosts = [];
let chatServerTemplates = [
  { id: "t-s1", text: "مشتری منتظر است" },
  { id: "t-s2", text: "مغایرت پیگیری شد" }
];
const prevSharedKindForChat = App.SHARED.kind;
App.SHARED.kind = "lan";
let chatClock = 1000;
window.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u === "api/chat/templates") {
    const body = opts.body ? JSON.parse(opts.body) : {};
    if ((opts.method || "GET") === "POST") {
      chatTemplatePosts.push(body);
      chatServerTemplates = Array.isArray(body.templates) ? body.templates : [];
      return { ok: true, status: 200, json: async () => ({ ok: true, templates: chatServerTemplates }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, templates: chatServerTemplates }) };
  }
  if (u === "api/chat/groups") {
    const actor = "5729981562";
    if ((opts.method || "GET") === "POST") {
      const body = JSON.parse(opts.body || "{}");
      chatGroupPosts.push(body);
      if (body.op === "create") {
        const members = Array.from(new Set([actor].concat(body.group && body.group.members ? body.group.members : [])));
        const g = { id: "g" + (++chatClock) + "abcd", name: body.group.name, members, createdBy: actor, createdAt: "2025-01-01T10:00:00.000Z" };
        chatServerGroups.push(g);
        return { ok: true, status: 200, json: async () => ({ ok: true, group: g, message: "گروه کاری «" + g.name + "» ساخته شد." }) };
      }
      if (body.op === "update") {
        const g = chatServerGroups.find(x => x.id === body.group.id);
        if (g) { g.name = body.group.name; g.members = Array.from(new Set([actor].concat(body.group.members || []))); }
        return { ok: true, status: 200, json: async () => ({ ok: true, group: g || null, message: "تغییرات گروه کاری ذخیره شد." }) };
      }
      if (body.op === "leave") {
        const g = chatServerGroups.find(x => x.id === body.groupId);
        if (g) g.members = g.members.filter(x => x !== actor);
        return { ok: true, status: 200, json: async () => ({ ok: true, left: true, message: "از گروه کاری خارج شدید." }) };
      }
      if (body.op === "delete") {
        const i = chatServerGroups.findIndex(x => x.id === body.groupId);
        const nm = i >= 0 ? chatServerGroups[i].name : "";
        if (i >= 0) chatServerGroups.splice(i, 1);
        return { ok: true, status: 200, json: async () => ({ ok: true, deleted: true, message: "گروه کاری «" + nm + "» حذف شد." }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: false, message: "درخواست نامعتبر" }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, groups: chatServerGroups.filter(g => g.members.includes(actor)) }) };
  }
  if (u.startsWith("api/chat")) {
    if ((opts.method || "GET") === "POST") {
      const body = JSON.parse(opts.body || "{}");
      chatCalls.push({ url: u, method: "POST", body });
      const msg = { id: "c-" + (++chatClock), from: body.from, to: body.to, toName: body.toName || "", text: body.text, alert: !!body.alert, replyTo: body.replyTo || "", at: "2025-01-01T09:0" + (chatClock % 10) + ":00.000Z" };
      chatServerMessages.push(msg);
      return { ok: true, status: 200, json: async () => ({ ok: true, message: msg }) };
    }
    chatCalls.push({ url: u, method: "GET" });
    const pullNid = "5729981562";
    return { ok: true, status: 200, json: async () => ({ ok: true, messages: chatServerMessages, online: chatServerOnline, templates: chatServerTemplates, groups: chatServerGroups.filter(g => g.members.includes(pullNid)) }) };
  }
  return { ok: false, status: 404, json: async () => ({ ok: false }) };
};
eq(App.chatValidateMessage(null, "all", "سلام").ok, false, "chatting needs a signed-in user");
eq(App.chatValidateMessage({ nid: "5729981562" }, "all", "   ").ok, false, "an empty message is rejected");
eq(App.chatValidateMessage({ nid: "5729981562" }, "all", "x".repeat(2001)).ok, false, "a message over 2000 characters is rejected");
eq(App.chatValidateMessage({ nid: "5729981562" }, "abc", "سلام").ok, false, "an invalid direct recipient is rejected");
eq(App.chatValidateMessage({ nid: "5729981562" }, "0922272956", "سلام").ok, true, "a complete private message passes");
const repairedChatTarget = App.chatValidateMessage({ nid: "5729981562" }, "922272956", "سلام");
eq(repairedChatTarget.ok && repairedChatTarget.to === "0922272956", true, "an old recipient id missing its leading zero is repaired");
eq(App.chatConversationOf({ from: { nid: "922272956" }, to: "5729981562" }, "5729981562"), "0922272956", "old private messages without a leading zero map to the right colleague");
eq(App.chatConversationOf({ from: { nid: "0922272956" }, to: "5729981562" }, "5729981562"), "0922272956", "a colleague's private message belongs to that colleague's conversation");
eq(App.chatConversationOf({ from: { nid: "5729981562" }, to: "0922272956" }, "5729981562"), "0922272956", "my private message belongs to the same conversation");
const firstChatSync = await App.chatSync();
eq(firstChatSync.ok, true, "chat syncs with the branch LAN server");
eq(firstChatSync.mode, "lan", "chat picks the LAN transport");
eq(App.CHAT.mode, "lan", "chat remembers the LAN connection mode");
/* زمان‌سنج پس‌زمینهٔ گفت‌وگو با همگام‌سازی مستقیم آزمون تصادم می‌کند؛ در ادامهٔ آزمون متوقف می‌ماند */
window.clearTimeout(App.CHAT.timer);
App.CHAT.timer = 1;
eq(firstChatSync.messages.length, 1, "existing messages arrive on the first sync");
eq(!!$("hubChat"), true, "the branch chat tile sits in the hub menu");
$("hubChat").click();
eq(window.document.querySelector("#chatStatus").textContent.includes("متصل"), true, "chat page shows the LAN connection status");
eq(window.document.querySelector("#chatSide").textContent.includes("دوگانی"), true, "online colleague appears in the chat sidebar");
eq(!!window.document.querySelector('#chatSide [data-chat-conv="0922272956"]'), true, "every colleague has a private chat entry");
$("chatInput").value = "سلام به همهٔ شعبه";
$("chatCompose").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
await new Promise(r => setTimeout(r, 25));
const chatPostAll = chatCalls.find(c => c.method === "POST");
eq(chatPostAll.body.from.nid, "5729981562", "sent message carries the signed-in user's national id");
eq(chatPostAll.body.to, "all", "group message is addressed to the whole branch");
eq(chatPostAll.body.text, "سلام به همهٔ شعبه", "sent message keeps its text");
eq($("chatInput").value, "", "message box clears after sending");
eq($("chatThread").textContent.includes("سلام به همهٔ شعبه"), true, "sent message appears in the thread");
$("chatSide").querySelector('[data-chat-conv="0922272956"]').click();
eq(App.CHAT.active, "0922272956", "clicking a colleague opens the private conversation");
$("chatInput").value = "سلام خصوصی";
$("chatCompose").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
await new Promise(r => setTimeout(r, 25));
const chatPostDm = chatCalls.filter(c => c.method === "POST")[1];
eq(chatPostDm.body.to, "0922272956", "private message is addressed to the chosen colleague");
eq(chatPostDm.body.toName, "دوگانی", "private message carries the colleague name");
$("chatSide").querySelector('[data-chat-conv="all"]').click();
$("chatInput").value = "اعلان مهم شعبه";
$("chatAlertBtn").click();
await new Promise(r => setTimeout(r, 25));
const chatPostAlert = chatCalls.filter(c => c.method === "POST")[2];
eq(chatPostAlert.body.alert, true, "the alert button marks the message as an alert");
eq($("chatHint").textContent.includes("اعلان"), true, "sending an alert is confirmed");
App.CHAT.pageOpen = false;
chatServerMessages.push({ id: "c-new-1", from: { nid: "0923077545", name: "مهذب" }, to: "all", text: "مشتری منتظر است", alert: false, at: "2025-01-01T10:00:00.000Z" });
const afterNewChat = await App.chatSync();
eq(afterNewChat.fresh.length, 1, "a new message is detected on the next sync");
eq(!!$("chatToastBox"), true, "an in-app toast appears for the new message");
eq($("chatToastBox").textContent.includes("مشتری منتظر است"), true, "the toast shows the message text");
eq($("chatToastBox").textContent.includes("مهذب"), true, "the toast names the sender");
eq(!!$("chatBannerBox") && $("chatBannerBox").textContent.includes("مشتری منتظر است"), true, "a large on-screen alert appears when system notifications are unavailable on the network");
eq(window.document.querySelector("#chatBannerBox .chat-banner") !== null, true, "the network alert is a prominent banner on the screen");
eq(!$("hubChatBadge").classList.contains("hidden") && $("hubChatBadge").textContent.trim().length > 0, true, "the hub tile shows an unread badge");
eq(App.chatTotalUnread(App.CHAT.messages, "5729981562", App.chatReadMap("5729981562")) >= 1, true, "unread count grows for the new message");
const chatToastEl = window.document.querySelector("#chatToastBox .chat-toast");
chatToastEl.click();
eq(App.CHAT.pageOpen, true, "clicking the toast opens the chat page");
eq(App.CHAT.active, "all", "clicking the toast opens the message's conversation");
eq(App.chatUnreadFor("all", App.CHAT.messages, "5729981562", App.chatReadMap("5729981562")), 0, "opening the conversation marks its messages as read");
eq($("hubChatBadge").classList.contains("hidden"), true, "unread badge hides once the conversation is read");
await new Promise(r => setTimeout(r, 25));
/* اعلان و صدا حتی وقتی همان گفت‌وگو باز است */
let chatSoundPlays = 0;
Object.defineProperty(window, "AudioContext", {
  configurable: true,
  value: function () {
    this.state = "running";
    this.currentTime = 0;
    this.destination = {};
    this.createOscillator = () => ({ type: "", frequency: { setValueAtTime() {} }, connect() {}, start() { chatSoundPlays++; }, stop() {} });
    this.createGain = () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} });
  }
});
window.localStorage.removeItem("gozareshgiri-chat-sound");
App.chatRefreshView();
eq(!!$("chatSoundBtn"), true, "chat page has a sound on/off control");
eq(App.chatSoundEnabled(), true, "message sound is on by default");
const chatSoundBefore = chatSoundPlays;
chatServerMessages.push({ id: "c-new-2", from: { nid: "0923077545", name: "مهذب" }, to: "all", text: "پیام با صدا", alert: false, at: "2025-01-01T11:00:00.000Z" });
const soundSync = await App.chatSync();
eq(soundSync.fresh.length, 1, "a new message arrives while the conversation is open");
eq(chatSoundPlays - chatSoundBefore >= 4, true, "a longer multi-note sound plays when a message arrives");
eq($("chatToastBox").textContent.includes("پیام با صدا"), true, "the toast appears even while viewing that conversation");
$("chatSoundBtn").click();
eq(window.localStorage.getItem("gozareshgiri-chat-sound"), "0", "turning sound off is saved");
eq($("chatSoundBtn").textContent.includes("خاموش"), true, "the sound button shows the muted state");
const chatSoundOff = chatSoundPlays;
chatServerMessages.push({ id: "c-new-3", from: { nid: "0923077545", name: "مهذب" }, to: "all", text: "پیام بی‌صدا", alert: false, at: "2025-01-01T11:05:00.000Z" });
const mutedSync = await App.chatSync();
eq(mutedSync.fresh.length, 1, "a new message still arrives while sound is off");
eq(chatSoundPlays, chatSoundOff, "no sound plays while sound is turned off");
$("chatSoundBtn").click();
eq(App.chatSoundEnabled(), true, "turning sound back on works");
/* پاسخ و نقل‌قول پیام: نقل‌قول، پیوند به پیام اصلی، پرش و پیام حذف‌شده */
const oldChatMsgEl = window.document.querySelector('#chatThread .chat-msg[data-chat-msg="c-old"]');
eq(!!oldChatMsgEl, true, "the original message is in the group conversation");
eq(!!oldChatMsgEl.querySelector("[data-chat-reply]"), true, "every message carries a reply button");
oldChatMsgEl.querySelector("[data-chat-reply]").click();
eq($("chatReplyBar").classList.contains("hidden"), false, "choosing reply shows the quote above the composer");
eq($("chatReplyBar").textContent.includes("دوگانی"), true, "the reply preview names the original sender");
eq($("chatReplyBar").textContent.includes("پیام قدیمی گروه"), true, "the reply preview shows a summary of the original text");
$("chatReplyCancel").click();
eq($("chatReplyBar").classList.contains("hidden"), true, "cancelling clears the reply preview");
oldChatMsgEl.querySelector("[data-chat-reply]").click();
$("chatInput").value = "پاسخ به پیام قدیمی";
$("chatCompose").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
await new Promise(r => setTimeout(r, 25));
const replyPost = chatCalls.filter(c => c.method === "POST").slice(-1)[0];
eq(replyPost.body.replyTo, "c-old", "the sent message is linked to the original message");
eq($("chatReplyBar").classList.contains("hidden"), true, "the reply preview clears after sending");
const quotedChatMsg = [...window.document.querySelectorAll("#chatThread .chat-msg")].find(el => el.querySelector(".chat-quote"));
eq(!!quotedChatMsg, true, "the reply bubble shows the quoted message");
eq(quotedChatMsg.querySelector(".chat-quote-name").textContent.includes("دوگانی"), true, "the quote names the original sender");
eq(quotedChatMsg.querySelector(".chat-quote-text").textContent.includes("پیام قدیمی گروه"), true, "the quote summarizes the original text");
const oldChatMsgNow = window.document.querySelector('#chatThread .chat-msg[data-chat-msg="c-old"]');
quotedChatMsg.querySelector(".chat-quote").click();
eq(oldChatMsgNow.classList.contains("flash"), true, "clicking the quote highlights the original message");
chatServerMessages.push({ id: "c-reply-gone", from: { nid: "0922272956", name: "دوگانی" }, to: "all", replyTo: "missing-original", text: "پاسخ به پیام ناموجود", alert: false, at: "2025-01-01T11:30:00.000Z" });
await App.chatSync();
const goneChatMsg = window.document.querySelector('#chatThread .chat-msg[data-chat-msg="c-reply-gone"]');
eq(!!goneChatMsg, true, "a reply whose original is missing still renders");
eq(goneChatMsg.querySelector(".chat-quote.deleted") !== null && goneChatMsg.textContent.includes("پیام حذف‌شده"), true, "a missing original shows the deleted message label");
chatServerMessages.push({ id: "c-dm-orig", from: { nid: "0922272956", name: "دوگانی" }, to: "5729981562", toName: "حسین یحیی پور", text: "پیام خصوصی برای پاسخ", alert: false, at: "2025-01-01T11:35:00.000Z" });
await App.chatSync();
$("chatSide").querySelector('[data-chat-conv="0922272956"]').click();
const dmChatOrig = window.document.querySelector('#chatThread .chat-msg[data-chat-msg="c-dm-orig"]');
eq(!!dmChatOrig, true, "the private message appears in the private conversation");
dmChatOrig.querySelector("[data-chat-reply]").click();
eq($("chatReplyBar").textContent.includes("پیام خصوصی برای پاسخ"), true, "replying works in a private conversation too");
$("chatInput").value = "پاسخ در خصوصی";
$("chatCompose").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
await new Promise(r => setTimeout(r, 25));
const dmReplyPost = chatCalls.filter(c => c.method === "POST").slice(-1)[0];
eq(dmReplyPost.body.to, "0922272956", "the private reply is sent to the same colleague");
eq(dmReplyPost.body.replyTo, "c-dm-orig", "the private reply is linked to the private original");
$("chatSide").querySelector('[data-chat-conv="all"]').click();

/* پیام‌های آمادهٔ شعبه: فهرست جملات پرتکرار با افزودن، ویرایش، حذف و درج در کادر نوشتن */
window.localStorage.removeItem("gozareshgiri-chat-templates");
const defaultQuick = App.chatLocalTemplatesRead();
eq(defaultQuick.length === 3 && defaultQuick.some(t => t.text === "مشتری منتظر است"), true, "three default ready messages exist for a fresh branch");
const quickSan = App.chatTemplatesSanitize([{ id: "a", text: "  سلام   دنیا " }, "", "   ", { text: "" }, "x".repeat(400), { id: "a", text: "سلام دنیا" }]);
eq(quickSan.length === 2 && quickSan[0].text === "سلام دنیا" && quickSan[1].text.length === 300, true, "ready messages are trimmed, de-duplicated and capped in length");
$("hubChat").click();
await App.chatSync();
App.chatRefreshView();
eq(!!$("chatQuick") && $("chatQuickList").textContent.includes("مشتری منتظر است") && $("chatQuickList").textContent.includes("مغایرت پیگیری شد"), true, "ready messages from the main computer show in the chat page");
eq($("chatQuickList").querySelectorAll(".chat-quick-chip").length, 2, "every ready message is a clickable chip");
$("chatQuickList").querySelector('[data-quick-use="t-s1"]').click();
eq($("chatInput").value, "مشتری منتظر است", "clicking a ready message puts its text in the composer");
eq($("chatHint").textContent.includes("کادر نوشتن"), true, "the hint says the text can be edited before sending");
$("chatInput").value = "مشتری منتظر است، لطفاً سریع";
$("chatCompose").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
await new Promise(r => setTimeout(r, 25));
const quickSendPost = chatCalls.filter(c => c.method === "POST").slice(-1)[0];
eq(quickSendPost.body.text, "مشتری منتظر است، لطفاً سریع", "an edited ready message is sent through the normal chat path");
$("chatQuickManage").click();
eq($("chatQuickEditor").classList.contains("hidden"), false, "the manage button opens the ready-message editor");
$("chatQuickNew").value = "لطفاً بررسی کنید";
$("chatQuickAdd").click();
await new Promise(r => setTimeout(r, 25));
eq(chatTemplatePosts.length === 1 && chatTemplatePosts[0].templates.some(t => t.text === "لطفاً بررسی کنید"), true, "adding a ready message saves it on the main computer");
eq(chatTemplatePosts[0].from && chatTemplatePosts[0].from.nid === "5729981562", true, "the saved list carries the signed-in user");
eq($("chatQuickList").textContent.includes("لطفاً بررسی کنید"), true, "the added ready message appears as a chip");
$("chatQuickEditor").querySelector('[data-quick-edit-open="t-s1"]').click();
const editQuickInput = $("chatQuickEditor").querySelector('[data-quick-edit="t-s1"]');
eq(!!editQuickInput && editQuickInput.value === "مشتری منتظر است", true, "editing shows the ready message in an input");
editQuickInput.value = "مشتری در شعبه منتظر است";
$("chatQuickEditor").querySelector('[data-quick-save="t-s1"]').click();
await new Promise(r => setTimeout(r, 25));
eq(chatServerTemplates.some(t => t.id === "t-s1" && t.text === "مشتری در شعبه منتظر است"), true, "editing a ready message updates it on the main computer");
eq($("chatQuickList").textContent.includes("مشتری در شعبه منتظر است"), true, "the edited text shows on its chip");
const delQuickId = chatServerTemplates.find(t => t.text === "لطفاً بررسی کنید").id;
$("chatQuickEditor").querySelector('[data-quick-del="' + delQuickId + '"]').click();
await new Promise(r => setTimeout(r, 25));
eq(chatServerTemplates.some(t => t.text === "لطفاً بررسی کنید"), false, "deleting a ready message removes it from the main computer");
await App.chatTemplatesSave([]);
App.chatRefreshView();
eq($("chatQuickList").textContent.includes("هنوز پیام آماده‌ای ثبت نشده"), true, "an empty ready-message list shows a helper text");
eq($("chatQuickEditor").textContent.includes("فهرست پیام‌های آماده خالی است"), true, "the empty editor shows a helper text too");
window.localStorage.removeItem("gozareshgiri-chat-templates");

/* جست‌وجو در پیام‌ها: متن همهٔ گفت‌وگوها، بی‌حساسیت به فاصله و نیم‌فاصله و ی/ک عربی، فقط خواندنی */
const chatSearchMe = { nid: "5729981562", name: "حسین" };
const chatSearchSample = [
  { id: "q1", from: { nid: "0923077545", name: "مهذب" }, to: "all", text: "پيگيري مغايرت صندوق گنجينه انجام شد", at: "2025-01-02T08:15:00.000Z" },
  { id: "q2", from: { nid: "5729981562", name: "حسین" }, to: "0922272956", toName: "دوگانی", text: "سلام خصوصي دربارهٔ سود توقف", at: "2025-01-02T09:00:00.000Z" },
  { id: "q3", from: { nid: "0923077545", name: "مهذب" }, to: "all", text: "پیام بی‌ربط", at: "2025-01-01T08:00:00.000Z" }
];
const chatSearchHits = App.chatSearchMessages("پیگیری مغایرت صندوق", chatSearchSample, chatSearchMe);
eq(chatSearchHits.length, 1, "search finds a message regardless of Arabic yeh/kaf and spacing");
eq(chatSearchHits[0].id, "q1", "the hit points at the matching message");
eq(chatSearchHits[0].conv, "all", "the hit knows its conversation");
eq(chatSearchHits[0].sender, "مهذب", "the hit names the sender");
eq(chatSearchHits[0].at, "2025-01-02T08:15:00.000Z", "the hit keeps the message date and time");
eq(chatSearchHits[0].snippet.includes("مغايرت"), true, "the hit carries a short excerpt of the text");
eq(chatSearchHits[0].text.includes("مغايرت"), true, "the hit carries the full message text");
eq(App.chatSearchMessages("مغايرت‌صندوق", chatSearchSample, chatSearchMe).length, 1, "a ZWNJ inside the query does not break the match");
eq(App.chatSearchMessages("سود توقف", chatSearchSample, chatSearchMe)[0].conv, "0922272956", "search covers private conversations too");
eq(App.chatSearchMessages("سود  توقف", chatSearchSample, chatSearchMe).length, 1, "extra spaces in the query are ignored");
eq(App.chatSearchMessages("", chatSearchSample, chatSearchMe).length, 0, "an empty query returns nothing");
eq(App.chatSearchMessages("چیزی که نیست", chatSearchSample, chatSearchMe).length, 0, "a missing phrase returns nothing");
eq(App.chatSearchMessages("سود", chatSearchSample, null).length, 0, "searching needs a signed-in user");
const chatBeforeSearch = JSON.stringify(chatSearchSample);
App.chatSearchMessages("سود", chatSearchSample, chatSearchMe);
eq(JSON.stringify(chatSearchSample) === chatBeforeSearch, true, "searching does not change any message");

/* جست‌وجوی پیام‌ها در صفحهٔ گفت‌وگو: نتیجه‌ها، بازشدن همان گفت‌وگو و برجسته‌شدن پیام، پیام نبود نتیجه */
if (!$("chatSearch")) App.openChatPage();
eq(!!$("chatSearch"), true, "the chat page has a search box");
const chatSearchAdded = [
  { id: "q-all-1", from: { nid: "0923077545", name: "مهذب" }, to: "all", text: "پیام آزمایشی دربارهٔ سود توقف صندوق", alert: false, at: "2025-01-02T08:15:00.000Z" },
  { id: "q-dm-1", from: { nid: "5729981562", name: "حسین" }, to: "0922272956", toName: "دوگانی", text: "پیام خصوصی آزمایشی", alert: false, at: "2025-01-02T09:00:00.000Z" }
];
App.CHAT.messages = App.CHAT.messages.concat(chatSearchAdded);
App.CHAT.focusMsg = "";
App.chatRefreshView();
const chatSearchCountBefore = App.CHAT.messages.length;
$("chatSearch").value = "سود توقف";
$("chatSearch").dispatchEvent(new window.Event("input", { bubbles: true }));
eq($("chatSearchPanel").classList.contains("hidden"), false, "search results open below the box");
eq($("chatSearchPanel").textContent.includes("سود توقف"), true, "the result shows the message excerpt");
eq($("chatSearchPanel").textContent.includes("مهذب"), true, "the result names the sender");
eq($("chatSearchPanel").textContent.includes("همهٔ شعبه"), true, "the result names the conversation");
const chatHitAll = $("chatSearchPanel").querySelector('[data-chat-hit="q-all-1"]');
eq(!!chatHitAll, true, "each result can be chosen");
chatHitAll.click();
eq(App.CHAT.active, "all", "choosing a group result opens the group conversation");
const chatFocusedAll = $("chatThread").querySelector('[data-chat-msg="q-all-1"]');
eq(!!chatFocusedAll && chatFocusedAll.classList.contains("chat-focus"), true, "the found message is highlighted in the thread");
$("chatSearch").value = "پیام خصوصی آزمایشی";
$("chatSearch").dispatchEvent(new window.Event("input", { bubbles: true }));
const chatHitDm = $("chatSearchPanel").querySelector('[data-chat-hit="q-dm-1"]');
eq(!!chatHitDm, true, "a private message is found in search too");
chatHitDm.click();
eq(App.CHAT.active, "0922272956", "choosing a private result opens that colleague's conversation");
eq(!!$("chatThread").querySelector('[data-chat-msg="q-dm-1"].chat-focus'), true, "the private message is highlighted in its conversation");
$("chatSearch").value = "۹۹۹۹نبود";
$("chatSearch").dispatchEvent(new window.Event("input", { bubbles: true }));
eq($("chatSearchPanel").textContent.includes("موردی یافت نشد"), true, "no result shows the clear not-found message");
eq($("chatSearchClear").classList.contains("hidden"), false, "the clear button shows while a search is typed");
$("chatSearchClear").click();
eq($("chatSearch").value === "" && $("chatSearchPanel").classList.contains("hidden"), true, "clearing the search closes the results");
eq(App.CHAT.messages.length, chatSearchCountBefore, "searching changes nothing in the message list");
$("chatSide").querySelector('[data-chat-conv="all"]').click();
eq(App.CHAT.focusMsg === "", true, "picking another conversation drops the old highlight");
App.CHAT.messages = App.CHAT.messages.filter(m => !chatSearchAdded.some(x => x.id === m.id));
App.chatRefreshView();

/* گروه‌های کاری شعبه: ساخت با پیام تأیید، پیام گروهی، ویرایش، خروج و حذف */
eq(App.chatValidateMessage({ nid: "5729981562" }, "group:gnotexist99", "سلام").ok, false, "posting to a group that is not there is refused");
if (!$("chatSide") || !$("chatSearch")) App.openChatPage();
const groupNewBtn = $("chatSide").querySelector("[data-chat-group-new]");
eq(!!groupNewBtn, true, "the sidebar offers making a new work group");
groupNewBtn.click();
eq(!!$("chatGroupForm"), true, "the work group form opens");
eq(!!$("chatGroupName"), true, "the form has a name field");
$("chatGroupName").value = "گروه پیگیری مغایرت‌ها";
const groupMemberBoxes = [...$("chatGroupForm").querySelectorAll("[data-group-member]")];
eq(groupMemberBoxes.length >= 1, true, "colleagues of the branch can be picked as members");
const groupPick = groupMemberBoxes[0];
const groupPickNid = groupPick.getAttribute("data-group-member");
groupPick.checked = true;
$("chatGroupForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
await new Promise(r => setTimeout(r, 40));
eq(chatGroupPosts.length, 1, "creating a group is sent to the main branch computer");
eq(chatGroupPosts[0].op, "create", "the create operation is named");
eq(chatGroupPosts[0].by.nid, "5729981562", "the creator is the signed-in user");
eq(chatServerGroups.length, 1, "the group is stored on the branch server");
eq(chatServerGroups[0].members.includes(groupPickNid), true, "picked colleagues join the group");
eq(App.chatGroupsAll().length, 1, "the new group arrives on this device");
const madeGroup = chatServerGroups[0];
const groupConv = "group:" + madeGroup.id;
eq(App.CHAT.active, groupConv, "the new group conversation opens at once");
eq($("chatHead").textContent.includes("گروه پیگیری مغایرت‌ها"), true, "the conversation header names the group");
eq($("chatHead").textContent.includes("گروه کاری"), true, "the header marks it as a work group");
eq($("chatSide").textContent.includes("گروه‌های کاری"), true, "the sidebar lists work groups");
eq($("chatSide").querySelector('[data-chat-conv="' + groupConv + '"]') !== null, true, "the group has its own conversation entry");
eq($("chatHint").textContent.includes("ساخته شد"), true, "creating the group shows a clear confirmation");
eq(!!$("chatGroupEdit") && !!$("chatGroupDelete"), true, "the creator can edit or delete the group");
$("chatInput").value = "سلام به گروه";
$("chatCompose").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
await new Promise(r => setTimeout(r, 40));
const groupMsgPost = chatCalls.filter(c => c.method === "POST" && c.body.to === groupConv).pop();
eq(!!groupMsgPost, true, "a group message is addressed to the group");
eq(groupMsgPost.body.toName, "گروه پیگیری مغایرت‌ها", "the group name travels with the message");
eq(chatServerMessages.some(m => m.to === groupConv && m.text === "سلام به گروه"), true, "the group message is kept on the server");
eq($("chatThread").textContent.includes("سلام به گروه"), true, "the group message shows in the group conversation");
eq(App.chatMessagesFor(groupConv, App.CHAT.messages, "5729981562").some(m => m.text === "سلام به گروه"), true, "group messages belong to the group conversation");
eq(App.chatMessagesFor("all", App.CHAT.messages, "5729981562").some(m => m.text === "سلام به گروه"), false, "a group message is not mixed into the whole-branch conversation");
/* ویرایش: تغییر نام و عضوها فقط توسط سازنده */
$("chatGroupEdit").click();
eq(!!$("chatGroupForm"), true, "the edit form opens for the creator");
eq($("chatGroupName").value, "گروه پیگیری مغایرت‌ها", "editing starts with the current name");
$("chatGroupName").value = "گروه پیگیری دوم";
$("chatGroupForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
await new Promise(r => setTimeout(r, 40));
eq(chatGroupPosts.some(p => p.op === "update"), true, "editing a group reaches the server");
eq(chatServerGroups[0].name, "گروه پیگیری دوم", "the new name is stored on the server");
eq($("chatHead").textContent.includes("گروه پیگیری دوم"), true, "the header shows the new name");
eq($("chatHint").textContent.includes("ذخیره شد"), true, "editing shows a clear confirmation");
eq(App.chatMessagesFor(groupConv, App.CHAT.messages, "5729981562").some(m => m.text === "سلام به گروه"), true, "earlier group messages stay after the edit");
/* عضو غیرسازنده: خروج از گروه با تأیید؛ عضوی که در گروه نیست پیام نمی‌فرستد */
App.CHAT.groups = App.chatGroupsAll().concat([{ id: "gother1234", name: "گروه دیگران", members: ["0922272956"], createdBy: "0922272956", createdAt: "" }]);
eq(App.chatValidateMessage({ nid: "5729981562" }, "group:gother1234", "سلام").ok, false, "a non-member cannot post to a group");
App.CHAT.groups = App.chatGroupsAll().map(g => g.id === madeGroup.id ? Object.assign({}, g, { createdBy: "0922272956" }) : g);
App.chatRefreshView();
eq(!!$("chatGroupLeave"), true, "a plain member is offered leaving the group");
const oldChatConfirm = window.confirm;
window.confirm = () => true;
$("chatGroupLeave").click();
await new Promise(r => setTimeout(r, 40));
eq(chatGroupPosts.some(p => p.op === "leave"), true, "leaving a group is sent to the server");
eq(chatServerGroups[0].members.includes("5729981562"), false, "the member is removed from the group on the server");
eq(App.CHAT.active, "all", "after leaving, the whole-branch conversation opens");
eq($("chatHint").textContent.includes("خارج شدید"), true, "leaving shows a clear confirmation");
/* حذف گروه توسط سازنده؛ پیام‌های قبلی گروه پاک نمی‌شوند */
chatServerGroups[0].members.push("5729981562");
await App.chatSync();
App.CHAT.groups = App.chatGroupsAll().map(g => g.id === madeGroup.id ? Object.assign({}, g, { createdBy: "5729981562", members: ["5729981562", "0922272956"] }) : g);
App.chatSetActive(groupConv);
eq(!!$("chatGroupDelete"), true, "the creator is offered deleting the group");
$("chatGroupDelete").click();
await new Promise(r => setTimeout(r, 40));
window.confirm = oldChatConfirm;
eq(chatGroupPosts.some(p => p.op === "delete"), true, "deleting a group is confirmed and sent to the server");
eq(chatServerGroups.length, 0, "the group is gone from the branch server");
eq(chatServerMessages.some(m => m.to === groupConv), true, "the group's earlier messages are kept on the server");
eq($("chatHint").textContent.includes("حذف شد"), true, "deleting shows a clear confirmation");
App.CHAT.groups = [];
App.chatSetActive("all");

/* بدون سرور شعبه، پیام‌ها محلی می‌مانند */
window.localStorage.removeItem("gozareshgiri-chat-local");
window.localStorage.removeItem("gozareshgiri-chat-read-5729981562");
App.SHARED.kind = "none";
App.CHAT.firstSync = true; App.CHAT.meNid = ""; App.CHAT.messages = []; App.CHAT.seen = new Set();
const localChatSend = await App.chatSend("all", "پیام محلی", { alert: false });
eq(localChatSend.ok && localChatSend.mode === "local", true, "without a branch server the chat stores messages locally");
eq(JSON.parse(window.localStorage.getItem("gozareshgiri-chat-local")).length, 1, "local message is kept on this device");
App.SHARED.kind = prevSharedKindForChat;
App.CHAT.timer = 0; /* زمان‌سنج پس‌زمینه دوباره بلامانع است */
App.CHAT.pageOpen = false;
window.localStorage.removeItem("gozareshgiri-chat-local");
window.localStorage.removeItem("gozareshgiri-chat-read-5729981562");
window.localStorage.removeItem("gozareshgiri-chat-sound");
window.localStorage.removeItem("gozareshgiri-sessions");
if ($("chatToastBox")) $("chatToastBox").remove();
if ($("chatBannerBox")) $("chatBannerBox").remove();
delete window.AudioContext;
delete window.fetch;

/* صفحهٔ اول: کارت اصلی با تاریخ امروز و دسته‌بندی موضوعی منو */
eq($("hubToday").textContent.includes("امروز"), true, "the hero card names today's Jalali date and weekday");
eq($("hubMenu").querySelectorAll(".hub-group").length, 4, "the hub menu groups its tiles by topic");
eq($("hubMenu").querySelectorAll(".hub-grid.g-reports .hub-tile, .hub-grid.g-funds .hub-tile, .hub-grid.g-tools .hub-tile, .hub-grid.g-misc .hub-tile").length, 11, "every tile sits inside one of the topic groups");
eq($("hubNew").classList.contains("hub-hero"), true, "registering today's report is the primary hero action");

/* پیمایش صفحه‌ای هاب: هر بخش صفحهٔ جدا با کلید بازگشت به صفحهٔ قبل */
App.hubGoHome();
eq($("hubMenu").classList.contains("hub-page-mode"), false, "the main menu starts as the plain menu");
$("hubPlans").click();
eq($("hubMenu").classList.contains("hub-page-mode"), true, "opening a section turns the menu into a page");
eq($("hubPageBar").classList.contains("hidden"), false, "the page shows a back bar");
eq($("hubPageTitle").textContent.length > 0, true, "the page bar names the section");
eq($("hubView").classList.contains("hidden"), false, "the section itself is the page");
$("hubBackBtn").click();
eq($("hubMenu").classList.contains("hub-page-mode"), false, "the back key returns to the main menu");
eq($("hubView").classList.contains("hidden"), true, "the section page closes back to the menu");
eq($("hubPageBar").classList.contains("hidden"), true, "the back bar hides on the menu");
/* بازگشت مرحله‌به‌مرحله: منو ← فهرست طرح‌ها ← صفحهٔ طرح */
App.ibPlanWriteAll([{ id: "nav1", name: "طرح آزمایشی ناوبری", status: "در حال جمع‌آوری", required: 1000000000, minCapital: 500000000, startDate: "1405/09/01", endDate: "1406/09/01", capacity: 1000000000, raised: 0, investors: [] }]);
$("hubPlans").click();
window.document.querySelector('#planList [data-plan-open="nav1"]').click();
eq($("hubPageTitle").textContent.includes("مشخصات طرح"), true, "the plan page carries its own title in the back bar");
$("hubBackBtn").click();
eq(!!$("planList"), true, "going back from the plan page returns to the plans list");
eq($("hubPageBar").classList.contains("hidden"), false, "the back bar stays on the inner page");
$("hubBackBtn").click();
eq($("hubMenu").classList.contains("hub-page-mode"), false, "the second back returns to the main menu");
window.localStorage.removeItem("gozareshgiri-ibcrowd-plans");

/* keep a copy for the python/openpyxl validation step */
writeFileSync("test-out.xlsx", Buffer.from(xlsxAb));
console.log(failed === 0 ? "ALL TESTS PASSED" : failed + " FAILURES");
process.exit(failed === 0 ? 0 : 1);

