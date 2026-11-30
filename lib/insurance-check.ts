// Bill vs insurance: checks a provider's statement against the insurer's
// Explanation of Benefits (EOB) for the same visit. Added for SLAY HACKS (Dec 2026).
//
// 1. Both documents are parsed into numbered lines and paired by the server.
// 2. Gemini reads both, with the pairing as arithmetic facts, and decides which
//    differences the patient can contest and why (a deductible is owed; a
//    write-off the provider agreed to is not).
// 3. The server checks every finding against both documents: the lines exist,
//    the amounts are the ones printed, and the bill really asks for more.
// 4. A second Gemini pass argues against each finding that survived.
import { Type, type Schema } from "@google/genai";
import { crossFacts, eobBlock, pairLines, parseEob, type EobDoc, type LinePair } from "./eob";
import { GEMINI_MODEL, makeClient, SAFETY_SETTINGS, THINKING_LEVEL } from "./gemini";
import { ledgerBlock, normalizeLineRef, type LedgerLine } from "./ledger";
import { VERIFIER_JSON_SCHEMA } from "./system-prompt";
import type {
  EvidenceCheck,
  InsuranceCheck,
  InsuranceFinding,
  InsuranceFindingKind,
  OutputLanguage,
  ReadingLevel,
  VerifierResult,
} from "./types";

const KINDS: InsuranceFindingKind[] = [
  "above-patient-responsibility",
  "not-on-eob",
  "denied-provider-liability",
  "surprise-bill",
];

const SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING },
    findings: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          kind: { type: Type.STRING, enum: KINDS },
          billLines: { type: Type.ARRAY, items: { type: Type.STRING } },
          eobLines: { type: Type.ARRAY, items: { type: Type.STRING } },
          billAsks: { type: Type.NUMBER },
          eobSaysYouOwe: { type: Type.NUMBER },
          explanation: { type: Type.STRING },
          whatToSay: { type: Type.STRING },
          confidence: { type: Type.NUMBER },
        },
        required: ["kind", "billLines", "eobLines", "billAsks", "eobSaysYouOwe", "explanation", "whatToSay", "confidence"],
        propertyOrdering: ["kind", "billLines", "eobLines", "billAsks", "eobSaysYouOwe", "explanation", "whatToSay", "confidence"],
      },
    },
  },
  required: ["summary", "findings"],
  propertyOrdering: ["summary", "findings"],
};

function systemPrompt(language: OutputLanguage, level: ReadingLevel): string {
  return `You check a patient's medical bill against their insurer's Explanation of Benefits (EOB) for the same visit, and tell the patient, in plain words, which amounts they can contest before paying.

You receive the bill as a LINE LEDGER (ids like [001]), the EOB as claim lines (ids like [E1]) with the EOB's own remark codes and their meanings, and PAIRING FACTS the server computed by lining the two up. The facts are arithmetic, not conclusions.

Report a finding only for one of these:
- "above-patient-responsibility": the bill asks the patient for more on a line than the EOB says the patient owes for that service. Typical cause: a contractual write-off (for example CO-45) billed to the patient anyway.
- "not-on-eob": a bill line that appears nowhere on the EOB and is billed to the patient in full. The provider may never have sent it to insurance. The patient should ask for it to be submitted before paying. Leave eobLines empty and set eobSaysYouOwe to 0.
- "denied-provider-liability": the EOB denied the line with a provider-liability reason (a CO group code such as CO-18 duplicate or CO-97 bundled into another service), so the patient owes nothing for it, but the bill still asks for it.
- "surprise-bill": an out-of-network provider at an in-network facility, or emergency care, where the EOB or the circumstances show federal No Surprises Act protection, and the bill asks for more than the in-network cost sharing.

Do not report:
- Amounts the EOB itself assigns to the patient (deductible, copay, coinsurance, or a service the plan does not cover, such as PR-1, PR-2, PR-3, PR-204) when the bill asks for that same amount. Those are owed. Say so in the summary if it would reassure the patient.
- Price or coding concerns; another part of the app handles those.
- A difference of less than one dollar.

Rules:
- Cite ids exactly as given. billAsks is the sum of what the cited bill lines ask the patient to pay (their last amount). eobSaysYouOwe is the sum of what the cited EOB lines say the patient owes. The server checks both numbers against the documents and marks a finding that does not match as not found on the documents.
- One finding per problem; a finding may cite more than one line when they are one problem.
- explanation: one or two sentences on what is wrong, naming the remark code and what it means when there is one.
- whatToSay: one or two sentences the patient can say to the billing office.
- confidence: 0 to 100, your own confidence that the patient can contest this.
- summary: one sentence on what the patient should pay now and what to hold back.
- Write in ${language === "es" ? "Spanish" : "English"}${level === "simple" ? ", at about a 6th-grade reading level, short sentences" : ""}. Do not give legal advice; describe what the documents show.`;
}

const VERIFIER_PROMPT = `You are a skeptical second reviewer. For each candidate finding about a medical bill compared with the insurer's EOB, decide whether a patient could really contest it.
Look for reasons it is wrong: the EOB may be for a different service or date, the amount may be a deductible, copay, coinsurance or non-covered service the patient does owe, the bill line may appear on the EOB under another code, or the provider may be allowed to bill it.
verdict: "confirmed" when it holds, "adjusted" when it holds but the confidence should change, "disputed" when the patient should not contest it. The server has already checked that the cited lines and amounts exist; judge only whether it is an error. calibratedConfidence: 0 to 100. critique: one sentence.`;

const cents = (n: number) => Math.round(n * 100);
const money = (n: number) => `$${n.toFixed(2)}`;

/** Does each finding match what the two documents actually print? */
export function checkFinding(
  f: Pick<InsuranceFinding, "kind" | "billLines" | "eobLines" | "billAsks" | "eobSaysYouOwe">,
  ledger: LedgerLine[],
  eob: EobDoc,
  pairs: LinePair[],
): EvidenceCheck {
  const bill: string[] = [];
  const missing: string[] = [];
  for (const r of f.billLines ?? []) {
    const id = normalizeLineRef(r, ledger);
    if (id) { if (!bill.includes(id)) bill.push(id); } else missing.push(String(r));
  }
  const eobIds: string[] = [];
  for (const r of f.eobLines ?? []) {
    const s = String(r).trim().replace(/^\[|\]$/g, "").replace(/^(?:line|ln)\s*/i, "");
    const id = eob.lines.find((e) => e.id === s || e.id === `E${s.replace(/^E/i, "")}`)?.id;
    if (id) { if (!eobIds.includes(id)) eobIds.push(id); } else missing.push(String(r));
  }
  const fail = (note: string): EvidenceCheck => ({ status: "unsupported", lines: bill, note });
  if (!bill.length) return fail("This finding does not say which line of the bill it is about.");
  if (missing.length) return fail(`The documents have no line ${missing.join(", ")}.`);
  const asks = ledger.filter((l) => bill.includes(l.id)).reduce((a, l) => a + cents(l.amount), 0);
  if (asks !== cents(f.billAsks)) return fail(`The cited bill lines ask ${money(asks / 100)}, not ${money(f.billAsks)}.`);
  if (f.kind === "not-on-eob") {
    if (eobIds.length) return fail("A line that is not on the EOB cannot cite an EOB line.");
    const paired = pairs.filter((p) => bill.includes(p.bill) && p.eob);
    if (paired.length) return fail(`Bill line ${paired.map((p) => p.bill).join(", ")} does appear on the EOB.`);
    if (cents(f.eobSaysYouOwe) !== 0) return fail("A line that is not on the EOB has no amount the EOB says you owe.");
  } else {
    if (!eobIds.length) return fail("This finding does not say which EOB line it compares with.");
    const owes = eob.lines.filter((e) => eobIds.includes(e.id)).reduce((a, e) => a + cents(e.youOwe ?? 0), 0);
    if (owes !== cents(f.eobSaysYouOwe)) return fail(`The cited EOB lines say you owe ${money(owes / 100)}, not ${money(f.eobSaysYouOwe)}.`);
    if (f.kind === "denied-provider-liability") {
      const co = eob.lines.filter((e) => eobIds.includes(e.id)).some((e) => e.remarks.some((r) => /^CO-?(?!45\b)\d+$/.test(r)));
      if (!co) return fail("The cited EOB lines carry no provider-liability denial code.");
    }
  }
  if (asks - cents(f.eobSaysYouOwe) < 100) return fail("The bill does not ask for more than the EOB says you owe.");
  return {
    status: "matched",
    lines: bill,
    note: eobIds.length
      ? `Found on both: bill line${bill.length > 1 ? "s" : ""} ${bill.join(", ")}, EOB line${eobIds.length > 1 ? "s" : ""} ${eobIds.map((e) => e.slice(1)).join(", ")}.`
      : `On your bill at line${bill.length > 1 ? "s" : ""} ${bill.join(", ")}, and on no line of the EOB.`,
  };
}

export async function runInsuranceCheck(
  apiKey: string,
  input: { billText: string; eobText: string; ledger: LedgerLine[]; region: string; language: OutputLanguage; readingLevel: ReadingLevel },
): Promise<InsuranceCheck> {
  const eob = parseEob(input.eobText);
  const pairs = pairLines(input.ledger, eob);
  const billTotal = pairs.reduce((a, p) => a + cents(p.billAsks), 0) / 100;
  const eobTotal = eob.lines.reduce((a, e) => a + cents(e.youOwe ?? 0), 0) / 100;
  if (!eob.lines.length || !input.ledger.length) {
    return {
      status: "unreadable",
      summary: input.language === "es"
        ? "No se pudieron leer las líneas de la explicación de beneficios o de la factura, así que no se compararon."
        : "The claim lines of the EOB or the bill could not be read, so the two were not compared.",
      findings: [], billTotal, eobTotal, atStake: 0,
    };
  }
  const facts = crossFacts(input.ledger, eob, pairs);
  const payload = [
    `[Geographic Context]: ${input.region}`,
    "",
    "[Bill transcript]:", input.billText, "",
    "[EOB transcript]:", input.eobText, "",
    "[LINE LEDGER (bill)]:", ledgerBlock(input.ledger), "",
    "[EOB CLAIM LINES]:", eobBlock(eob), "",
    "[PAIRING FACTS]:", facts,
  ].join("\n");

  const ai = makeClient(apiKey);
  const res = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: payload,
    config: {
      systemInstruction: systemPrompt(input.language, input.readingLevel),
      responseMimeType: "application/json",
      responseSchema: SCHEMA,
      temperature: 0.2,
      maxOutputTokens: 8192,
      thinkingConfig: { thinkingLevel: THINKING_LEVEL },
      safetySettings: SAFETY_SETTINGS,
    },
  });
  let parsed: { summary?: string; findings?: Omit<InsuranceFinding, "atStake">[] };
  try {
    parsed = JSON.parse(res.text ?? "");
  } catch {
    parsed = { summary: "", findings: [] };
  }
  let findings: InsuranceFinding[] = (parsed.findings ?? [])
    .filter((f) => KINDS.includes(f.kind))
    .map((f) => {
      const evidenceCheck = checkFinding(f, input.ledger, eob, pairs);
      const asks = cents(Number(f.billAsks) || 0);
      const owes = cents(Number(f.eobSaysYouOwe) || 0);
      return {
        ...f,
        confidence: Math.max(0, Math.min(100, Math.round(Number(f.confidence) || 0))),
        atStake: Math.max(0, asks - owes) / 100,
        evidenceCheck,
      };
    });

  const toVerify = findings.map((f, index) => ({ f, index })).filter(({ f }) => f.evidenceCheck?.status === "matched");
  if (toVerify.length) {
    try {
      const v = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: [
          "[Bill transcript]:", input.billText, "",
          "[EOB transcript]:", input.eobText, "",
          "[PAIRING FACTS]:", facts, "",
          "[Candidate findings to re-check]:",
          JSON.stringify(toVerify.map(({ f, index }) => ({ index, kind: f.kind, billLines: f.billLines, eobLines: f.eobLines, billAsks: f.billAsks, eobSaysYouOwe: f.eobSaysYouOwe, explanation: f.explanation, confidence: f.confidence })), null, 2),
        ].join("\n"),
        config: {
          systemInstruction: VERIFIER_PROMPT,
          responseMimeType: "application/json",
          responseSchema: VERIFIER_JSON_SCHEMA,
          temperature: 0.1,
          maxOutputTokens: 4096,
          thinkingConfig: { thinkingLevel: THINKING_LEVEL },
          safetySettings: SAFETY_SETTINGS,
        },
      });
      const verdicts = (JSON.parse(v.text ?? "") as VerifierResult).verdicts ?? [];
      findings = findings.map((f, i) => {
        const hit = verdicts.find((x) => x.index === i);
        if (!hit) return f;
        return {
          ...f,
          confidence: typeof hit.calibratedConfidence === "number" ? Math.max(0, Math.min(100, Math.round(hit.calibratedConfidence))) : f.confidence,
          verification: { status: hit.verdict, critique: hit.critique ?? "" },
        };
      });
    } catch {
      // The verifier is best-effort; findings keep their first-pass confidence.
    }
  }

  const atStake = findings
    .filter((f) => f.evidenceCheck?.status === "matched" && f.verification?.status !== "disputed")
    .reduce((a, f) => a + cents(f.atStake), 0) / 100;
  return { status: "checked", summary: parsed.summary ?? "", findings, billTotal, eobTotal, atStake };
}
