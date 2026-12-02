// Preview-only benchmark endpoint: runs one synthetic bill from data/ through the
// audit, in either pipeline, and returns the result. Not served in production.
//   GET /api/bench?bill=bill-01-er-adult-tx.txt&mode=evidence|baseline   one bill, full packet
//   GET /api/bench?bills=all&mode=evidence|baseline                      every bill, scores only
//   GET /api/bench?pairs=all|01,02&mode=evidence|baseline                bill + EOB pairs, scores only
//     evidence: the bill with its EOB added (the app). baseline: the old pipeline with the
//     bill and the EOB pasted together as one document, which is all a patient could do before.
//   GET /api/bench?set=heldout&bills=all|h01,h02&mode=...                held-out bills (bench/heldout/)
//   GET /api/bench?set=heldout&pairs=all|he01&mode=...                   held-out bill + EOB pairs
import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { getGeminiKey, mapGeminiError } from "@/lib/gemini";
import { scoreOne } from "@/lib/bench-score";
import { AuditError, runAudit, type AuditMode } from "@/lib/run-audit";
import key from "@/lib/bench-answer-key.json";
import eobKey from "@/bench/eob-answer-key.json";
import { scoreEobPair } from "@/lib/bench-eob-score";
import heldKey from "@/bench/heldout/heldout-key.json";
import { scoreHeldoutBill, scoreHeldoutPair } from "@/lib/bench-heldout-score";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

const BILL = /^bill-\d{2}-[a-z0-9-]+\.txt$/;
const REGION: Record<string, string> = {
  TX: "Texas", OH: "Ohio", FL: "Florida", NY: "New York", IL: "Illinois",
  AZ: "Arizona", GA: "Georgia", PA: "Pennsylvania", WA: "Washington", CO: "Colorado",
};

export async function GET(req: Request) {
  if (process.env.VERCEL_ENV === "production") {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const url = new URL(req.url);
  const bill = url.searchParams.get("bill") ?? "";
  const mode = (url.searchParams.get("mode") === "baseline" ? "baseline" : "evidence") as AuditMode;
  const apiKey = getGeminiKey();
  if (!apiKey) return NextResponse.json({ error: "No GEMINI_API_KEY on this deployment." }, { status: 503 });

  if (url.searchParams.get("set") === "heldout") {
    const dir = path.join(process.cwd(), "bench", "heldout");
    const pick = (ids: string[], want: string) =>
      ids.filter((id) => want === "all" || want.split(",").some((n) => id.startsWith(`${n}-`)));
    const full = Boolean(url.searchParams.get("full"));
    const started = Date.now();
    const run = (input: Parameters<typeof runAudit>[1]) => runAudit(apiKey, input, mode);
    const fail = (id: string, err: unknown) => ({ id, error: err instanceof AuditError ? err.message : mapGeminiError(err).message });
    if (url.searchParams.get("pairs")) {
      const pairs = heldKey.pairs as Record<string, { region: string }>;
      const rows = await Promise.all(
        pick(Object.keys(pairs), url.searchParams.get("pairs") as string).map(async (id) => {
          const bill = await readFile(path.join(dir, "eob", `${id}.bill.txt`), "utf8");
          const eob = await readFile(path.join(dir, "eob", `${id}.eob.txt`), "utf8");
          const base = { region: pairs[id].region, language: "en" as const, readingLevel: "standard" as const, household: null };
          try {
            const result = await run(mode === "baseline" ? { ...base, ocrText: `${bill}\n\n${eob}` } : { ...base, ocrText: bill, eobText: eob });
            return full ? { ...scoreHeldoutPair(id, result), result } : scoreHeldoutPair(id, result);
          } catch (err) {
            return fail(id, err);
          }
        }),
      );
      return NextResponse.json({ set: "heldout", mode, ms: Date.now() - started, rows });
    }
    const bills = heldKey.bills as Record<string, { region: string }>;
    const rows = await Promise.all(
      pick(Object.keys(bills), url.searchParams.get("bills") ?? "all").map(async (id) => {
        const text = await readFile(path.join(dir, "bills", `${id}.txt`), "utf8");
        try {
          const result = await run({ region: bills[id].region, ocrText: text, language: "en", readingLevel: "standard", household: null });
          return full ? { ...scoreHeldoutBill(id, result), result } : scoreHeldoutBill(id, result);
        } catch (err) {
          return fail(id, err);
        }
      }),
    );
    return NextResponse.json({ set: "heldout", mode, ms: Date.now() - started, rows });
  }

  if (url.searchParams.get("pairs")) {
    const want = url.searchParams.get("pairs") as string;
    const ids = Object.keys(eobKey.pairs).filter((p) => want === "all" || want.split(",").some((n) => p.startsWith(`eob-${n}`)));
    const started = Date.now();
    const rows = await Promise.all(
      ids.map(async (id) => {
        const dir = path.join(process.cwd(), "data", "eob");
        const bill = await readFile(path.join(dir, `${id}.bill.txt`), "utf8");
        const eob = await readFile(path.join(dir, `${id}.eob.txt`), "utf8");
        const region = (eobKey.pairs as Record<string, { region: string }>)[id].region;
        try {
          const result = await runAudit(
            apiKey,
            mode === "baseline"
              ? { region, ocrText: `${bill}\n\n${eob}`, language: "en", readingLevel: "standard", household: null }
              : { region, ocrText: bill, eobText: eob, language: "en", readingLevel: "standard", household: null },
            mode,
          );
          return url.searchParams.get("full") ? { ...scoreEobPair(id, bill, result), result } : scoreEobPair(id, bill, result);
        } catch (err) {
          return { pair: id, error: err instanceof AuditError ? err.message : mapGeminiError(err).message };
        }
      }),
    );
    return NextResponse.json({ mode, ms: Date.now() - started, rows });
  }

  if (url.searchParams.get("bills")) {
    const want = url.searchParams.get("bills") as string;
    const bills = Object.keys(key.bills).filter((b) => want === "all" || want.split(",").some((n) => b.startsWith(`bill-${n}`)));
    const started = Date.now();
    const rows = await Promise.all(
      bills.map(async (b) => {
        const text = await readFile(path.join(process.cwd(), "data", b), "utf8");
        const state = b.match(/-([a-z]{2})\.txt$/)?.[1]?.toUpperCase() ?? "";
        try {
          const result = await runAudit(
            apiKey,
            { region: REGION[state] ?? state, ocrText: text, language: "en", readingLevel: "standard", household: null },
            mode,
          );
          return scoreOne(b, text, result);
        } catch (err) {
          return { bill: b, error: err instanceof AuditError ? err.message : mapGeminiError(err).message };
        }
      }),
    );
    return NextResponse.json({ mode, ms: Date.now() - started, rows });
  }

  if (!BILL.test(bill)) return NextResponse.json({ error: "Unknown bill." }, { status: 400 });

  let ocrText: string;
  try {
    ocrText = await readFile(path.join(process.cwd(), "data", bill), "utf8");
  } catch {
    return NextResponse.json({ error: "Bill not found." }, { status: 404 });
  }
  const state = bill.match(/-([a-z]{2})\.txt$/)?.[1]?.toUpperCase() ?? "";
  const started = Date.now();
  try {
    const result = await runAudit(
      apiKey,
      { region: REGION[state] ?? state, ocrText, language: "en", readingLevel: "standard", household: null },
      mode,
    );
    return NextResponse.json({ bill, mode, ms: Date.now() - started, result });
  } catch (err) {
    if (err instanceof AuditError) return NextResponse.json({ bill, mode, error: err.message }, { status: err.status });
    const { message, status } = mapGeminiError(err);
    return NextResponse.json({ bill, mode, error: message }, { status });
  }
}
