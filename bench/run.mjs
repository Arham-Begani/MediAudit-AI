// Runs the benchmark against a running MediAudit server and saves every response.
// The /api/bench route answers on `npm run dev` and on preview deployments (never in production).
//
//   GEMINI_API_KEY=... npm run dev            # in one terminal
//   node bench/run.mjs --set heldout --runs 3  # in another
//   node bench/summarize.mjs bench/heldout/runs
//
// Options: --base http://localhost:3000  --set heldout|dev  --runs 3  --out <dir>
import fs from "node:fs";
import path from "node:path";

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const base = arg("base", "http://localhost:3000").replace(/\/$/, "");
const set = arg("set", "heldout");
const runs = Number(arg("runs", "3"));
const out = arg("out", set === "heldout" ? "bench/heldout/runs" : "bench/dev-runs");
fs.mkdirSync(out, { recursive: true });

const jobs = [];
for (let run = 1; run <= runs; run++)
  for (const mode of ["baseline", "evidence"])
    for (const kind of ["bills", "pairs"]) jobs.push({ run, mode, kind });

for (const { run, mode, kind } of jobs) {
  const q = new URLSearchParams({ [kind]: "all", mode });
  if (set === "heldout") q.set("set", "heldout");
  const url = `${base}/api/bench?${q}`;
  process.stdout.write(`run ${run} ${mode} ${kind} ... `);
  const res = await fetch(url);
  const body = await res.json();
  const file = path.join(out, `run${run}-${mode}-${kind}.json`);
  fs.writeFileSync(file, JSON.stringify({ run, mode, kind, url: url.replace(base, ""), at: new Date().toISOString(), ...body }, null, 1));
  console.log(res.ok ? `saved ${file}` : `HTTP ${res.status}: ${body.error ?? ""}`);
}
