// The audit pipeline, shared by /api/audit and the preview-only /api/bench.
//
// mode "evidence" (the app, from SLAY HACKS on): the transcript is parsed into a
//   line ledger, computed facts are added, the model cites ledger ids, every flag
//   is checked against the ledger, and the verifier sees the check.
// mode "baseline": the pipeline exactly as it was before SLAY HACKS, kept so the
//   benchmark can compare the two on the same bills.
//
// When the patient adds their insurer's EOB (evidence mode only), the bill is
// also checked against it, in parallel with the audit (lib/insurance-check.ts).
import { finalizeAudit } from "./audit-integrity";
import { computeFacts, factsBlock } from "./billing-facts";
import { checkAll } from "./evidence-check";
import {
  AUDIT_JSON_SCHEMA_EVIDENCE,
  EVIDENCE_PROTOCOL,
  VERIFIER_EVIDENCE_ADDENDUM,
} from "./evidence-prompt";
import { runInsuranceCheck } from "./insurance-check";
import { GEMINI_MODEL, makeClient, SAFETY_SETTINGS, THINKING_LEVEL } from "./gemini";
import { ledgerBlock, parseLedger, type LedgerLine } from "./ledger";
import {
  AUDIT_JSON_SCHEMA,
  buildSystemPrompt,
  buildVerifierPrompt,
  VERIFIER_JSON_SCHEMA,
} from "./system-prompt";
import type {
  AuditResult,
  Discrepancy,
  Household,
  OutputLanguage,
  ReadingLevel,
  VerificationVerdict,
  VerifierResult,
} from "./types";

export type AuditMode = "evidence" | "baseline";

export interface AuditInput {
  region: string;
  ocrText: string;
  language: OutputLanguage;
  readingLevel: ReadingLevel;
  household: Household | null;
  /** The insurer's EOB for the same visit, when the patient adds one. */
  eobText?: string;
}

export class AuditError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

type Client = ReturnType<typeof makeClient>;

async function verifyDiscrepancies(
  ai: Client,
  transcript: string,
  discrepancies: Discrepancy[],
  mode: AuditMode,
  ledger: LedgerLine[],
  facts: string,
): Promise<Discrepancy[]> {
  try {
    const candidates = discrepancies.map((d, index) => ({
      index,
      item: d.item,
      category: d.category,
      chargedAmount: d.chargedAmount,
      benchmarkLow: d.benchmarkLow,
      benchmarkHigh: d.benchmarkHigh,
      confidence: d.confidence,
      rationale: d.rationale,
      evidence: d.evidence,
      ...(mode === "evidence"
        ? { lines: d.lines ?? [], evidenceCheck: d.evidenceCheck?.status ?? "unchecked" }
        : {}),
    }));

    const payload = [
      "[Statement transcript]:",
      transcript,
      "",
      ...(mode === "evidence"
        ? ["[LINE LEDGER]:", ledgerBlock(ledger), "", "[COMPUTED FACTS]:", facts, ""]
        : []),
      "[Candidate flags to re-check]:",
      JSON.stringify(candidates, null, 2),
    ].join("\n");

    const res = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: payload,
      config: {
        systemInstruction:
          buildVerifierPrompt() + (mode === "evidence" ? VERIFIER_EVIDENCE_ADDENDUM : ""),
        responseMimeType: "application/json",
        responseSchema: VERIFIER_JSON_SCHEMA,
        temperature: 0.1,
        maxOutputTokens: 4096,
        thinkingConfig: { thinkingLevel: THINKING_LEVEL },
        safetySettings: SAFETY_SETTINGS,
      },
    });

    const text = res.text;
    if (!text || !text.trim()) return discrepancies;

    const verifier = JSON.parse(text) as VerifierResult;
    const byIndex = new Map<number, VerificationVerdict>();
    for (const v of verifier.verdicts ?? []) {
      if (typeof v?.index === "number") byIndex.set(v.index, v);
    }

    return discrepancies.map((d, i) => {
      const v = byIndex.get(i);
      if (!v) return d;
      const conf =
        typeof v.calibratedConfidence === "number"
          ? Math.max(0, Math.min(100, Math.round(v.calibratedConfidence)))
          : d.confidence;
      return {
        ...d,
        confidence: conf,
        verification: { status: v.verdict, critique: v.critique ?? "" },
      };
    });
  } catch {
    return discrepancies;
  }
}

export async function runAudit(
  apiKey: string,
  input: AuditInput,
  mode: AuditMode = "evidence",
): Promise<AuditResult> {
  const today = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const ledger = mode === "evidence" ? parseLedger(input.ocrText) : [];
  const facts = mode === "evidence" ? factsBlock(computeFacts(ledger, input.ocrText)) : "";

  const userPayload = [
    `[Geographic Context]: ${input.region}`,
    "",
    "[Security Status]: Patient identifiers (Name, DOB, SSN, MRN, Account No.) have already been locally masked by the Privacy-First Document Scanner. Do not reconstruct them.",
    "",
    "[Raw OCR Input]:",
    input.ocrText,
    ...(mode === "evidence"
      ? ["", "[LINE LEDGER]:", ledgerBlock(ledger), "", "[COMPUTED FACTS]:", facts]
      : []),
    ...(mode === "evidence" && (input.eobText ?? "").trim()
      ? [
          "",
          "[Insurer's EOB for the same visit]: (context only. The server compares the bill with the EOB in a separate check and shows those results itself, so do not report differences between the two documents as discrepancies. Use the EOB only to understand what was covered and what the patient owes.)",
          (input.eobText ?? "").trim(),
        ]
      : []),
  ].join("\n");

  const ai = makeClient(apiKey);
  const eobText = mode === "evidence" ? (input.eobText ?? "").trim() : "";
  const insurance = eobText
    ? runInsuranceCheck(apiKey, {
        billText: input.ocrText,
        eobText,
        ledger,
        region: input.region,
        language: input.language,
        readingLevel: input.readingLevel,
      }).catch(() => undefined)
    : Promise.resolve(undefined);
  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: userPayload,
    config: {
      systemInstruction:
        buildSystemPrompt(today, {
          language: input.language,
          readingLevel: input.readingLevel,
          household: input.household,
        }) + (mode === "evidence" ? EVIDENCE_PROTOCOL : ""),
      responseMimeType: "application/json",
      responseSchema: mode === "evidence" ? AUDIT_JSON_SCHEMA_EVIDENCE : AUDIT_JSON_SCHEMA,
      temperature: 0.35,
      maxOutputTokens: 16384,
      thinkingConfig: { thinkingLevel: THINKING_LEVEL },
      safetySettings: SAFETY_SETTINGS,
    },
  });

  const text = response.text;
  if (!text || !text.trim()) {
    throw new AuditError("The model returned no analysis. Please try again in a moment.", 502);
  }

  let parsed: AuditResult;
  try {
    parsed = JSON.parse(text) as AuditResult;
  } catch {
    throw new AuditError("The analysis could not be parsed. Please try again.", 502);
  }

  if (Array.isArray(parsed.discrepancies) && parsed.discrepancies.length > 0) {
    if (mode === "evidence") parsed.discrepancies = checkAll(parsed.discrepancies, ledger);
    // Independent second-pass verification (best-effort — never blocks the result).
    parsed.discrepancies = await verifyDiscrepancies(
      ai,
      input.ocrText,
      parsed.discrepancies,
      mode,
      ledger,
      facts,
    );
  }

  const checked = await insurance;
  if (checked && Array.isArray(parsed.discrepancies)) {
    // A bill line the insurance check already reports is shown there; keep the audit's
    // card but leave it out of the estimate so the same dollars are not counted twice.
    const covered = new Set(
      checked.findings
        .filter((f) => f.evidenceCheck?.status === "matched" && f.verification?.status !== "disputed")
        .flatMap((f) => f.evidenceCheck?.lines ?? []),
    );
    parsed.discrepancies = parsed.discrepancies.map((d) =>
      d.evidenceCheck?.status === "matched" && d.evidenceCheck.lines.some((l) => covered.has(l))
        ? { ...d, coveredByInsurance: true }
        : d,
    );
  }
  const result = finalizeAudit(parsed, today, input.language);
  return checked ? { ...result, insurance: checked } : result;
}
