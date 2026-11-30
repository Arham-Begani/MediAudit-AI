import { NextResponse } from "next/server";
import { getGeminiKey, mapGeminiError } from "@/lib/gemini";
import { AuditError, runAudit } from "@/lib/run-audit";
import type { AuditRequestBody } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 120;

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(req: Request) {
  const apiKey = getGeminiKey();
  if (!apiKey) {
    return jsonError(
      "The server is missing a GEMINI_API_KEY. Add your key to .env.local and restart the dev server.",
      503,
    );
  }

  let body: AuditRequestBody;
  try {
    body = (await req.json()) as AuditRequestBody;
  } catch {
    return jsonError("Malformed request body.", 400);
  }

  const region = (body.region ?? "").trim();
  const ocrText = (body.ocrText ?? "").trim();
  const eobText = typeof body.eobText === "string" ? body.eobText.trim().slice(0, 60000) : "";
  const language = body.language === "es" ? "es" : "en";
  const readingLevel = body.readingLevel === "simple" ? "simple" : "standard";
  const household =
    body.household &&
    typeof body.household.size === "number" &&
    typeof body.household.income === "number" &&
    body.household.size > 0
      ? { size: body.household.size, income: body.household.income }
      : null;

  if (!region) return jsonError("Please select a state or region.", 400);
  if (ocrText.length < 20) {
    return jsonError(
      "Please paste the itemized text from your statement (at least a few lines).",
      400,
    );
  }

  try {
    const result = await runAudit(apiKey, { region, ocrText, language, readingLevel, household, eobText }, "evidence");
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof AuditError) return jsonError(err.message, err.status);
    const { message, status } = mapGeminiError(err);
    return jsonError(message, status);
  }
}
