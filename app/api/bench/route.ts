// Preview-only benchmark endpoint: runs one synthetic bill from data/ through the
// audit, in either pipeline, and returns the result. Not served in production.
//   GET /api/bench?bill=bill-01-er-adult-tx.txt&mode=evidence|baseline
import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { getGeminiKey, mapGeminiError } from "@/lib/gemini";
import { AuditError, runAudit, type AuditMode } from "@/lib/run-audit";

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
  if (!BILL.test(bill)) return NextResponse.json({ error: "Unknown bill." }, { status: 400 });
  const apiKey = getGeminiKey();
  if (!apiKey) return NextResponse.json({ error: "No GEMINI_API_KEY on this deployment." }, { status: 503 });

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
