// Builds src/data/state-market.json from the public files listed in SOURCES (download them into one folder first).
// Run: node scripts/state-market/build.mjs <folder>. Refresh once a year when new releases come out.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";

const dir = process.argv[2];
if (!dir) throw new Error("Usage: node scripts/state-market/build.mjs <folder with the downloaded files>");

const SOURCES = [
  { key: "kids2025", file: "sc-est2025-agesex-civ.csv", label: "Census Bureau Population Estimates, Vintage 2025 (civilian population by single year of age, July 1, 2025)", url: "https://www2.census.gov/programs-surveys/popest/datasets/2020-2025/state/asrh/sc-est2025-agesex-civ.csv" },
  { key: "kids2030", file: "WCCPS_NPP_V2026_AGE_SEX.xlsx", label: "Weldon Cooper Center, University of Virginia, National Population Projections Vintage 2026 (2030, by age)", url: "https://www.coopercenter.org/national-population-projections" },
  { key: "parks", file: "22slsstab1.xlsx", label: "Census Bureau 2022 Census of Governments: Finance, Table 1 (local government parks and recreation capital outlay)", url: "https://www2.census.gov/programs-surveys/gov-finances/tables/2022/22slsstab1.xlsx" },
  { key: "permits", file: "st2025a.txt", label: "Census Bureau Building Permits Survey, 2025 annual, housing units authorized by state", url: "https://www2.census.gov/econ/bps/State/st2025a.txt" },
];

const cell = (v) => (v && typeof v === "object" ? v.result ?? v.text ?? v.richText?.map((t) => t.text).join("") : v);
const states = new Map(); // FIPS → record
const rec = (fips, name) => {
  const key = String(fips).padStart(2, "0");
  if (!states.has(key)) states.set(key, { fips: key, name });
  return states.get(key);
};

// 1. Population estimates: SUMLEV 040 states, SEX 0 (both), AGE 0–85 single years, 999 total.
const csv = readFileSync(join(dir, SOURCES[0].file), "utf8").trim().split(/\r?\n/);
const head = csv[0].split(",");
const col = (n) => head.indexOf(n);
for (const line of csv.slice(1)) {
  const f = line.split(",");
  if (f[col("SUMLEV")] !== "040" || f[col("SEX")] !== "0") continue;
  const r = rec(f[col("STATE")], f[col("NAME")]);
  const age = Number(f[col("AGE")]);
  if (age === 999) { r.population2025 = Number(f[col("POPEST2025_CIV")]); r.population2022 = Number(f[col("POPEST2022_CIV")]); }
  else if (age <= 14) r.kids2025 = (r.kids2025 ?? 0) + Number(f[col("POPEST2025_CIV")]);
}

// 2. Cooper Center 2030 sheet: FIPS, Name, Sex, Total, 0 to 4, 5 to 9, 10 to 14.
const coop = new ExcelJS.Workbook();
await coop.xlsx.readFile(join(dir, SOURCES[1].file));
const s2030 = coop.getWorksheet("2030");
const hdr = s2030.getRow(4).values.map(cell);
const at = (label) => hdr.indexOf(label);
s2030.eachRow((row, i) => {
  if (i <= 4) return;
  const v = row.values.map(cell);
  if (v[at("Sex")] !== "Total" || v[at("FIPS")] === "00" || !v[at("FIPS")]) return;
  const r = states.get(String(v[at("FIPS")]).padStart(2, "0"));
  if (r) r.kids2030 = Math.round(v[at("0 to 4")] + v[at("5 to 9")] + v[at("10 to 14")]);
});

// 3. Finance Table 1: one block of five columns per state (S&L amount, CV, State, Local, CV); the row is
// "Capital outlay" directly under "Parks and recreation" in the expenditure section. Amounts in $ thousands.
const fin = new ExcelJS.Workbook();
await fin.xlsx.readFile(join(dir, SOURCES[2].file));
const ws = fin.worksheets[0];
const names = ws.getRow(9).values.map(cell);
const levels = ws.getRow(10).values.map((v) => String(cell(v) ?? "").trim());
let parksRow = null;
let last = "";
ws.eachRow((row, i) => {
  const label = String(cell(row.getCell(2).value) ?? "").trim();
  if (label === "Capital outlay" && last === "Parks and recreation" && !parksRow) parksRow = i;
  last = label;
});
if (!parksRow) throw new Error("Parks and recreation capital outlay row not found");
const parks = ws.getRow(parksRow).values.map(cell);
const byName = new Map([...states.values()].map((r) => [r.name, r]));
names.forEach((name, c) => {
  if (levels[c] !== "Local" || levels[c - 1] !== "State") return;
  const r = byName.get(String(name).trim());
  if (r) r.parksCapital2022 = Number(parks[c]) * 1000;
});

// 4. Building permits, annual: units = 1-unit + 2-units + 3-4 units + 5+ units (imputed totals).
for (const line of readFileSync(join(dir, SOURCES[3].file), "utf8").split(/\r?\n/)) {
  const f = line.split(",");
  if (!/^\d{6}$/.test(f[0]?.trim() ?? "")) continue;
  const r = states.get(f[1].trim());
  if (r) r.permits2025 = [6, 9, 12, 15].reduce((s, i) => s + Number(f[i]), 0);
}

const out = [...states.values()].sort((a, b) => a.fips.localeCompare(b.fips));
const missing = out.filter((r) => ["population2025", "population2022", "kids2025", "kids2030", "parksCapital2022", "permits2025"].some((k) => !Number.isFinite(r[k])));
if (out.length !== 51 || missing.length) throw new Error(`Expected 51 complete rows; got ${out.length}, incomplete: ${missing.map((r) => r.name).join(", ")}`);
writeFileSync(
  new URL("../../src/data/state-market.json", import.meta.url),
  JSON.stringify({ builtAt: new Date().toISOString().slice(0, 10), sources: SOURCES.map((s) => ({ key: s.key, label: s.label, url: s.url })), states: out }, null, 1) + "\n",
);
console.log(`Wrote ${out.length} states`);
