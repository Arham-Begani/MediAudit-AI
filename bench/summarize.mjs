// Summarises saved held-out runs (bench/run.mjs output): recall of seeded issues,
// false positives, and exact hold-back amounts, per pipeline, with 95% Wilson intervals
// over all runs pooled. Usage: node bench/summarize.mjs bench/heldout/runs
import fs from "node:fs";
import path from "node:path";

const dir = process.argv[2] ?? "bench/heldout/runs";
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
const wilson = (k, n) => {
  if (!n) return [0, 0];
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
};
const pct = (k, n) => `${k}/${n} (${n ? Math.round((100 * k) / n) : 0}%, 95% CI ${wilson(k, n).map((x) => Math.round(100 * x)).join("-")}%)`;

const agg = {};
const perRun = [];
for (const f of files) {
  const r = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  const a = (agg[`${r.mode}/${r.kind}`] ??= { req: 0, caught: 0, flags: 0, fp: 0, errors: 0, hb: 0, hbN: 0, cleanFp: 0, missed: {} });
  let req = 0, caught = 0, fp = 0, hb = 0, hbN = 0;
  for (const row of r.rows ?? []) {
    if (row.error) { a.errors++; continue; }
    const need = row.required ?? row.issues;
    req += need; caught += row.caught; fp += row.falsePositives.length;
    a.flags += row.flagsCounted ?? (row.auditFlagsCounted + row.insuranceCounted);
    if (need === 0) a.cleanFp += row.falsePositives.length;
    for (const m of row.missed) a.missed[m] = (a.missed[m] ?? 0) + 1;
    if ("holdBackRight" in row) { hbN++; if (row.holdBackRight) hb++; }
  }
  a.req += req; a.caught += caught; a.fp += fp; a.hb += hb; a.hbN += hbN;
  perRun.push(`run ${r.run}  ${r.mode.padEnd(8)} ${r.kind.padEnd(5)} caught ${caught}/${req}  false positives ${fp}${hbN ? `  hold-back right ${hb}/${hbN}` : ""}${(r.rows ?? []).some((x) => x.error) ? "  (errors)" : ""}`);
}
console.log(perRun.join("\n") + "\n");
for (const [k, a] of Object.entries(agg).sort()) {
  console.log(`${k}: caught ${pct(a.caught, a.req)}; counted flags ${a.flags}, false positives ${a.fp} (${a.cleanFp} on clean documents)` +
    (a.hbN ? `; hold-back right ${pct(a.hb, a.hbN)}` : "") + (a.errors ? `; ${a.errors} errored rows` : "") +
    (Object.keys(a.missed).length ? `; missed ${Object.entries(a.missed).map(([m, n]) => `${m} x${n}`).join(", ")}` : ""));
}
