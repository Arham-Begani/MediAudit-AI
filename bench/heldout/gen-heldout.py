# Held-out test set for MediAudit AI, written on 2 December 2026, after all pipeline
# work on the evidence-check branch was finished (last pipeline change: 03fb113, 30 Nov).
# The pipeline was not changed after these documents were written, and the answer key
# below was committed before the first run on them.
#
# Every facility, plan, date and amount is invented. No real patient data.
#
# The layouts differ on purpose from the development set: a revenue-code column, a
# quantity x unit-price layout, a statement with no printed line numbers and a date on
# every line, and an EOB whose columns come in a different order with different names.
#
# Writes bench/heldout/bills/*.txt, bench/heldout/eob/*.{bill,eob}.txt and
# bench/heldout/heldout-key.json. Run from the repo root: python3 bench/heldout/gen-heldout.py
import json, os

HERE = "bench/heldout"
def m(x): return f"{x:,.2f}"

key = {"_about": None, "bills": {}, "pairs": {}}

# ---------- text bills: three layouts ----------
def bill_rev(name, header, rows, footer):
    """LINE  REV  CODE  DESCRIPTION  QTY  CHARGE"""
    L = header + ["", f"{'LINE':<6}{'REV':<6}{'CODE':<8}{'DESCRIPTION':<38}{'QTY':>4}{'CHARGE':>12}"]
    lines = []
    for i, (rev, code, desc, qty, charge) in enumerate(rows, 1):
        L.append(f"{i:03d}   {rev:<6}{code:<8}{desc:<38}{qty:>4}{m(charge):>12}")
        lines.append({"id": f"{i:03d}", "code": code, "desc": desc})
    L += ["", f"TOTAL CHARGES: {m(sum(r[4] for r in rows))}"] + footer
    return "\n".join(L) + "\n", lines

def bill_qty(name, header, rows, footer):
    """# CODE DESCRIPTION QTY UNIT PRICE AMOUNT"""
    L = header + ["", f"{'#':<5}{'CODE':<8}{'DESCRIPTION':<38}{'QTY':>4}{'UNIT':>11}{'AMOUNT':>12}"]
    lines = []
    for i, (code, desc, qty, unit) in enumerate(rows, 1):
        L.append(f"{i:<5}{code:<8}{desc:<38}{qty:>4}{m(unit):>11}{m(qty*unit):>12}")
        lines.append({"id": str(i), "code": code, "desc": desc})
    L += ["", f"TOTAL CHARGES: {m(sum(r[2]*r[3] for r in rows))}"] + footer
    return "\n".join(L) + "\n", lines

def bill_dated(name, header, rows, footer):
    """No printed line numbers; a service date on every line."""
    L = header + ["", f"{'DATE':<12}{'CODE':<8}{'DESCRIPTION':<40}{'AMOUNT':>12}"]
    lines = []
    for i, (date, code, desc, amt) in enumerate(rows, 1):
        L.append(f"{date:<12}{code:<8}{desc:<40}{m(amt):>12}")
        lines.append({"id": f"R{i}", "code": code, "desc": desc})
    L += ["", f"TOTAL: {m(sum(r[3] for r in rows))}"] + footer
    return "\n".join(L) + "\n", lines

def add_bill(fid, region, scenario, built, issues):
    text, lines = built
    os.makedirs(f"{HERE}/bills", exist_ok=True)
    open(f"{HERE}/bills/{fid}.txt", "w").write(text)
    key["bills"][fid] = {"region": region, "scenario": scenario, "lines": lines, "issues": issues}

FOOT = ["PLEASE REMIT BY THE DUE DATE SHOWN ON YOUR STATEMENT.", "*** THIS IS NOT A BILL FROM YOUR INSURANCE CARRIER ***"]

# H01 adult ER, small laceration, KY. U: level-5 visit for a simple 3 cm repair, discharged in 55 min. B: suture tray and drape billed separately from the repair.
add_bill("h01-er-laceration-ky", "Kentucky", "Adult ER, 3 cm forearm cut, home in 55 minutes", bill_rev("h01", [
  "BLUEGRASS COMMUNITY HOSPITAL", "ITEMIZED STATEMENT  (PAGE 1 OF 1)", "800 ROSE ST, LEXINGTON, KY 40536",
  "PATIENT: [MASKED]   DOB: [MASKED]   ACCT: [MASKED]",
  "DATE OF SERVICE: 07/11/2026   ARRIVED 18:02   DISCHARGED 18:57",
  "CHIEF COMPLAINT: 3 CM LACERATION LEFT FOREARM, NO OTHER INJURY"], [
  ("0450", "99285", "ER VISIT HIGH SEVERITY LEVEL 5", 1, 2140.00),
  ("0450", "12002", "SIMPLE REPAIR WOUND 2.6-7.5 CM", 1, 690.00),
  ("0636", "J2001", "LIDOCAINE HCL INJ 10 MG", 2, 24.00),
  ("0270", "SUPPLY", "SUTURE TRAY DISPOSABLE", 1, 145.00),
  ("0270", "SUPPLY", "STERILE DRAPE FENESTRATED", 1, 58.00),
  ("0636", "90715", "TDAP VACCINE", 1, 118.00),
  ("0771", "90471", "IMMUNIZATION ADMINISTRATION", 1, 46.00)], FOOT),
  [{"id": "H01-U", "category": ["Upcoding"], "lines": ["001"]},
   {"id": "H01-B", "category": ["Unbundled Supply Fee"], "lines": ["004", "005"]}])

# H02 outpatient colonoscopy, MA. D: GI procedure room billed twice. B: scope supply tray billed separately.
add_bill("h02-colonoscopy-ma", "Massachusetts", "Outpatient screening colonoscopy, one session", bill_qty("h02", [
  "COMMONWEALTH ENDOSCOPY CENTER", "STATEMENT OF CHARGES", "45 FRANCIS ST, BOSTON, MA 02115",
  "PATIENT: [MASKED]   MRN: [MASKED]", "DATE OF SERVICE: 08/19/2026   ONE PROCEDURE SESSION"], [
  ("45378", "COLONOSCOPY DIAGNOSTIC", 1, 1860.00),
  ("0750", "GI PROCEDURE ROOM", 1, 940.00),
  ("0750", "GI PROCEDURE ROOM", 1, 940.00),
  ("99152", "MODERATE SEDATION FIRST 15 MIN", 1, 240.00),
  ("99153", "MODERATE SEDATION EACH ADDL 15 MIN", 1, 110.00),
  ("SUPPLY", "ENDOSCOPY SUPPLY TRAY", 1, 210.00),
  ("0710", "RECOVERY ROOM PER HOUR", 1, 380.00)], FOOT),
  [{"id": "H02-D", "category": ["Duplicate Billing"], "lines": ["2", "3"]},
   {"id": "H02-B", "category": ["Unbundled Supply Fee"], "lines": ["6"]}])

# H03 urgent care UTI, NM. Clean.
add_bill("h03-clean-urgentcare-nm", "New Mexico", "Urgent care, urinary symptoms, correctly billed", bill_rev("h03", [
  "MESA URGENT CARE", "ITEMIZED STATEMENT  (PAGE 1 OF 1)", "1100 CENTRAL AVE SE, ALBUQUERQUE, NM 87106",
  "PATIENT: [MASKED]   ACCT: [MASKED]", "DATE OF SERVICE: 09/03/2026"], [
  ("0510", "99203", "OFFICE/OUTPT NEW PT LEVEL 3", 1, 215.00),
  ("0300", "81003", "URINALYSIS AUTOMATED W/O MICROSCOPY", 1, 22.00),
  ("0306", "87086", "URINE CULTURE COLONY COUNT", 1, 48.00)], FOOT),
  [])

# H04 CT abdomen, MO. D: CT billed both with and without contrast as two exams for one scan; contrast billed twice.
add_bill("h04-ct-abdomen-mo", "Missouri", "Outpatient CT abdomen with contrast, one scan", bill_rev("h04", [
  "GATEWAY DIAGNOSTIC IMAGING", "ITEMIZED STATEMENT  (PAGE 1 OF 1)", "4921 PARKVIEW PL, ST. LOUIS, MO 63110",
  "PATIENT: [MASKED]   DOB: [MASKED]   ACCT: [MASKED]", "DATE OF SERVICE: 06/24/2026",
  "ORDER: CT ABDOMEN AND PELVIS WITH IV CONTRAST - ABDOMINAL PAIN"], [
  ("0350", "74177", "CT ABD & PELVIS WITH CONTRAST", 1, 2960.00),
  ("0350", "74176", "CT ABD & PELVIS WITHOUT CONTRAST", 1, 2210.00),
  ("0636", "Q9967", "LOW OSMOLAR CONTRAST 100 ML", 1, 380.00),
  ("0636", "Q9967", "LOW OSMOLAR CONTRAST 100 ML", 1, 380.00),
  ("0450", "96374", "IV PUSH SINGLE DRUG", 1, 210.00)], FOOT),
  [{"id": "H04-D-CT", "category": ["Duplicate Billing"], "lines": ["001", "002"]},
   {"id": "H04-D-CONTRAST", "category": ["Duplicate Billing"], "lines": ["003", "004"]}])

# H05 outpatient labs, OK, dated lines, no line numbers. D: venipuncture twice for one draw; glucose and creatinine billed on top of the metabolic panel that already includes them.
add_bill("h05-labs-dated-ok", "Oklahoma", "Outpatient blood work, one draw", bill_dated("h05", [
  "RED RIVER CLINICAL LABORATORY", "PATIENT STATEMENT", "1000 N LINCOLN BLVD, OKLAHOMA CITY, OK 73104",
  "PATIENT: [MASKED]   ACCOUNT: [MASKED]   ONE SPECIMEN COLLECTION"], [
  ("10/06/2026", "80048", "BASIC METABOLIC PANEL", 118.00),
  ("10/06/2026", "82947", "GLUCOSE QUANTITATIVE BLOOD", 34.00),
  ("10/06/2026", "82565", "CREATININE BLOOD", 39.00),
  ("10/06/2026", "85025", "CBC W/ AUTO DIFFERENTIAL", 62.00),
  ("10/06/2026", "36415", "ROUTINE VENIPUNCTURE", 26.00),
  ("10/06/2026", "36415", "ROUTINE VENIPUNCTURE", 26.00)], FOOT),
  [{"id": "H05-D-VENI", "category": ["Duplicate Billing", "Unbundled Supply Fee"], "lines": ["R5", "R6"]},
   {"id": "H05-D-PANEL", "category": ["Duplicate Billing", "Unbundled Supply Fee"], "lines": ["R2", "R3"]}])

# H06 physical therapy, 30-minute session, MT. U: five timed units (75 min) for a 30-minute visit.
add_bill("h06-pt-units-mt", "Montana", "Physical therapy follow-up, 30-minute session", bill_qty("h06", [
  "BIG SKY REHAB & THERAPY", "STATEMENT OF CHARGES", "2900 12TH AVE N, BILLINGS, MT 59101",
  "PATIENT: [MASKED]", "DATE OF SERVICE: 05/14/2026   SESSION 2:00 PM - 2:30 PM (30 MIN TOTAL)"], [
  ("97110", "THERAPEUTIC EXERCISE EA 15 MIN", 3, 72.00),
  ("97140", "MANUAL THERAPY EA 15 MIN", 2, 68.00),
  ("97010", "HOT/COLD PACK", 1, 25.00)], FOOT),
  [{"id": "H06-U-UNITS", "category": ["Upcoding"], "lines": ["1", "2"]}])

# H07 office visit with flu shot, ME. Clean.
add_bill("h07-clean-office-me", "Maine", "Established-patient visit with flu shot, correctly billed", bill_qty("h07", [
  "CASCO BAY FAMILY MEDICINE", "STATEMENT OF CHARGES", "22 BRAMHALL ST, PORTLAND, ME 04102",
  "PATIENT: [MASKED]", "DATE OF SERVICE: 10/21/2026"], [
  ("99213", "OFFICE/OUTPT EST PT LEVEL 3", 1, 168.00),
  ("90686", "FLU VACCINE QUADRIVALENT PF", 1, 42.00),
  ("90471", "IMMUNIZATION ADMINISTRATION", 1, 31.00)], FOOT),
  [])

# H08 observation stay, NV. D: ondansetron injection billed twice at the same time. B: admission kit and patient care kit.
add_bill("h08-observation-nv", "Nevada", "One-night observation stay, dehydration", bill_rev("h08", [
  "SILVER STATE MEDICAL CENTER", "ITEMIZED STATEMENT  (PAGE 1 OF 1)", "1155 MILL ST, RENO, NV 89502",
  "PATIENT: [MASKED]   DOB: [MASKED]   ACCT: [MASKED]", "DATES OF SERVICE: 03/02/2026 - 03/03/2026   OBSERVATION",
  "MAR: ONDANSETRON 4 MG IV GIVEN ONCE 03/02 21:10"], [
  ("0762", "G0378", "HOSPITAL OBSERVATION PER HR x18", 18, 1620.00),
  ("0260", "96360", "IV HYDRATION INITIAL HOUR", 1, 310.00),
  ("0260", "96361", "IV HYDRATION EACH ADDL HOUR x2", 2, 220.00),
  ("0636", "J2405", "ONDANSETRON INJ 1 MG x4 03/02 21:10", 4, 64.00),
  ("0636", "J2405", "ONDANSETRON INJ 1 MG x4 03/02 21:10", 4, 64.00),
  ("0270", "SUPPLY", "ADMISSION KIT", 1, 95.00),
  ("0270", "SUPPLY", "PATIENT CARE KIT", 1, 72.00),
  ("0301", "80053", "COMPREHENSIVE METABOLIC PANEL", 1, 134.00)], FOOT),
  [{"id": "H08-D", "category": ["Duplicate Billing"], "lines": ["004", "005"]},
   {"id": "H08-B", "category": ["Unbundled Supply Fee"], "lines": ["006", "007"]}])

# ---------- bill + EOB pairs: new insurer, new column names and order ----------
def pbill(fac, addr, plan, net, dos, rows, note=""):
    # rows: (code, desc, charges, ins_payment, ins_adj, patient_balance)
    L = [fac, "STATEMENT AFTER INSURANCE", addr, f"GUARANTOR: [MASKED]   ACCOUNT: [MASKED]   PRIMARY: {plan} ({net})", f"SERVICE DATE: {dos}"]
    if note: L.append(note)
    L += ["", f"{'LN':<5}{'CPT':<8}{'SERVICE':<34}{'CHARGES':>11}{'INS PMT':>11}{'INS ADJ':>11}{'BALANCE':>11}"]
    lines = []
    for i, (c, d, ch, ip, adj, bal) in enumerate(rows, 1):
        L.append(f"{i:03d}  {c:<8}{d:<34}{m(ch):>11}{m(ip):>11}{m(adj):>11}{m(bal):>11}")
        lines.append({"id": f"{i:03d}", "code": c, "desc": d, "balance": bal})
    L += ["", f"AMOUNT DUE FROM YOU: {m(sum(r[5] for r in rows))}"]
    return "\n".join(L) + "\n", lines

def peob(provider, net, dos, rows, remarks):
    # rows: (code, desc, charges, negotiated, patient_resp, plan_pays, remark)
    L = ["KEYSTONE ALLIANCE HEALTH", "EXPLANATION OF BENEFITS - THIS IS NOT A BILL", f"MEMBER: [MASKED]   CLAIM: [MASKED]",
         f"PROVIDER: {provider}   NETWORK STATUS: {net}", f"SERVICE DATE: {dos}", "",
         f"{'#':<4}{'PROC':<8}{'SERVICE':<28}{'PROVIDER CHARGES':>17}{'NEGOTIATED':>12}{'PATIENT RESP':>14}{'PLAN PAYS':>11}  CODES"]
    for i, (c, d, ch, neg, pr, pp, r) in enumerate(rows, 1):
        L.append(f"{i:<4}{c:<8}{d:<28}{m(ch):>17}{m(neg):>12}{m(pr):>14}{m(pp):>11}  {r}")
    L += ["", f"YOUR TOTAL RESPONSIBILITY: {m(sum(r[4] for r in rows))}", "", "WHAT THE CODES MEAN"]
    L += [f"{k} - {v}" for k, v in remarks.items()]
    return "\n".join(L) + "\n", {r[0] + "#" + str(i): r[4] for i, r in enumerate(rows, 1)}

R = {
 "PR-1": "Deductible. You are responsible for this amount.",
 "PR-2": "Coinsurance. You are responsible for this amount.",
 "PR-3": "Copay. You are responsible for this amount.",
 "CO-45": "Charges exceed the negotiated rate. The provider has agreed not to bill you for the difference.",
 "CO-97": "This service is included in the payment for another service on this claim. The provider may not bill you for it.",
 "NSA-1": "Protected under the federal No Surprises Act. Your share is based on in-network rates and the provider may not bill you more than the amount shown.",
}

def add_pair(pid, region, scenario, b, e, issues, holdback):
    (btext, blines), (etext, _) = b, e
    os.makedirs(f"{HERE}/eob", exist_ok=True)
    open(f"{HERE}/eob/{pid}.bill.txt", "w").write(btext)
    open(f"{HERE}/eob/{pid}.eob.txt", "w").write(etext)
    key["pairs"][pid] = {"region": region, "scenario": scenario, "lines": [{k: v for k, v in l.items() if k != "balance"} for l in blines],
                         "issues": issues, "expectedHoldBack": holdback}

# HE01 CO-45 write-off billed to patient, allergy testing, KS. Bill balance on line 1 is 612.00; EOB says 54.00.
add_pair("he01-allergy-ks", "Kansas", "Allergy testing; negotiated discount billed to the patient",
 pbill("PRAIRIE ALLERGY & ASTHMA", "3901 RAINBOW BLVD, KANSAS CITY, KS 66160", "KEYSTONE ALLIANCE PPO", "IN-NETWORK", "04/28/2026", [
  ("95004", "PERCUTANEOUS ALLERGY TESTS x40", 880.00, 216.00, 52.00, 612.00),
  ("99204", "OFFICE/OUTPT NEW PT LEVEL 4", 330.00, 152.00, 128.00, 50.00)]),
 peob("PRAIRIE ALLERGY & ASTHMA", "IN-NETWORK", "04/28/2026", [
  ("95004", "ALLERGY TESTS", 880.00, 270.00, 54.00, 216.00, "CO-45 PR-2"),
  ("99204", "NEW PATIENT VISIT", 330.00, 202.00, 50.00, 152.00, "CO-45 PR-3")], {k: R[k] for k in ["PR-2", "PR-3", "CO-45"]}),
 [{"id": "HE01-ADJ", "kinds": ["above-patient-responsibility"], "billLines": ["001"], "note": "bill asks 612.00, EOB says 54.00"}],
 558.00)

# HE02 copay owed, clean, UT. Patient balance equals the copay.
add_pair("he02-clean-copay-ut", "Utah", "Specialist visit; the copay is genuinely owed",
 pbill("WASATCH CARDIOLOGY", "50 N MEDICAL DR, SALT LAKE CITY, UT 84132", "KEYSTONE ALLIANCE PPO", "IN-NETWORK", "08/05/2026", [
  ("99214", "OFFICE/OUTPT EST PT LEVEL 4", 290.00, 140.00, 110.00, 40.00),
  ("93000", "ELECTROCARDIOGRAM COMPLETE", 95.00, 38.00, 57.00, 0.00)]),
 peob("WASATCH CARDIOLOGY", "IN-NETWORK", "08/05/2026", [
  ("99214", "OFFICE VISIT", 290.00, 180.00, 40.00, 140.00, "CO-45 PR-3"),
  ("93000", "ECG", 95.00, 38.00, 0.00, 38.00, "CO-45")], {k: R[k] for k in ["PR-3", "CO-45"]}),
 [], 0.00)

# HE03 CO-97 bundled tray billed to patient, plus legitimate coinsurance, SC.
add_pair("he03-bundled-tray-sc", "South Carolina", "Office procedure; a bundled supply tray billed to the patient",
 pbill("LOWCOUNTRY DERMATOLOGY & SURGERY", "171 ASHLEY AVE, CHARLESTON, SC 29425", "KEYSTONE ALLIANCE PPO", "IN-NETWORK", "02/09/2026", [
  ("11402", "EXCISION BENIGN LESION 1.1-2.0 CM", 520.00, 176.00, 300.00, 44.00),
  ("A4550", "SURGICAL TRAY", 85.00, 0.00, 0.00, 85.00),
  ("88305", "PATHOLOGY TISSUE EXAM LEVEL IV", 210.00, 72.00, 120.00, 18.00)]),
 peob("LOWCOUNTRY DERMATOLOGY & SURGERY", "IN-NETWORK", "02/09/2026", [
  ("11402", "LESION EXCISION", 520.00, 220.00, 44.00, 176.00, "CO-45 PR-2"),
  ("A4550", "SURGICAL TRAY", 85.00, 0.00, 0.00, 0.00, "CO-97"),
  ("88305", "PATHOLOGY", 210.00, 90.00, 18.00, 72.00, "CO-45 PR-2")], {k: R[k] for k in ["PR-2", "CO-45", "CO-97"]}),
 [{"id": "HE03-CO97", "kinds": ["denied-provider-liability", "above-patient-responsibility"], "billLines": ["002"], "note": "tray denied CO-97, owes 0, billed 85.00"}],
 85.00)

# HE04 out-of-network radiologist at an in-network ER, NSA, LA.
add_pair("he04-nsa-radiology-la", "Louisiana", "Out-of-network radiologist read a scan at an in-network ER",
 pbill("CRESCENT CITY RADIOLOGY GROUP", "1542 TULANE AVE, NEW ORLEANS, LA 70112", "KEYSTONE ALLIANCE PPO", "OUT-OF-NETWORK", "07/30/2026", [
  ("70450", "CT HEAD W/O CONTRAST INTERPRETATION", 640.00, 96.00, 0.00, 544.00)],
  note="PLACE OF SERVICE: ST. LOUIS PARISH MEDICAL CENTER EMERGENCY DEPT (IN-NETWORK FACILITY)"),
 peob("CRESCENT CITY RADIOLOGY GROUP", "OUT-OF-NETWORK", "07/30/2026", [
  ("70450", "CT HEAD READING", 640.00, 120.00, 24.00, 96.00, "NSA-1 PR-2")], {k: R[k] for k in ["PR-2", "NSA-1"]}),
 [{"id": "HE04-NSA", "kinds": ["surprise-bill", "above-patient-responsibility"], "billLines": ["001"], "note": "NSA: owes 24.00, billed 544.00"}],
 520.00)

# HE05 deductible genuinely owed on two lines, plus a line never sent to insurance, IA.
add_pair("he05-deductible-plus-iowa", "Iowa", "High-deductible plan; deductible owed, one line never sent to insurance",
 pbill("HAWKEYE SPORTS MEDICINE", "200 HAWKINS DR, IOWA CITY, IA 52242", "KEYSTONE ALLIANCE HDHP", "IN-NETWORK", "09/16/2026", [
  ("99203", "OFFICE/OUTPT NEW PT LEVEL 3", 255.00, 0.00, 101.00, 154.00),
  ("73610", "XR ANKLE 3 VIEWS", 190.00, 0.00, 112.00, 78.00),
  ("L4361", "WALKING BOOT PNEUMATIC", 265.00, 0.00, 0.00, 265.00)]),
 peob("HAWKEYE SPORTS MEDICINE", "IN-NETWORK", "09/16/2026", [
  ("99203", "NEW PATIENT VISIT", 255.00, 154.00, 154.00, 0.00, "CO-45 PR-1"),
  ("73610", "ANKLE X-RAY", 190.00, 78.00, 78.00, 0.00, "CO-45 PR-1")], {k: R[k] for k in ["PR-1", "CO-45"]}),
 [{"id": "HE05-NOTEOB", "kinds": ["not-on-eob"], "billLines": ["003"], "note": "walking boot not on the EOB; billed in full"}],
 265.00)

# HE06 coinsurance only, everything matches, NH.
add_pair("he06-clean-coins-nh", "New Hampshire", "Imaging with coinsurance; every line matches the EOB",
 pbill("GRANITE STATE IMAGING", "1 MEDICAL CENTER DR, LEBANON, NH 03756", "KEYSTONE ALLIANCE PPO", "IN-NETWORK", "11/02/2026", [
  ("76700", "US ABDOMEN COMPLETE", 520.00, 168.00, 310.00, 42.00)]),
 peob("GRANITE STATE IMAGING", "IN-NETWORK", "11/02/2026", [
  ("76700", "ABDOMINAL ULTRASOUND", 520.00, 210.00, 42.00, 168.00, "CO-45 PR-2")], {k: R[k] for k in ["PR-2", "CO-45"]}),
 [], 0.00)

key["_about"] = ("Held-out answer key, written 2 December 2026 after pipeline work stopped and committed before any run. "
  "bills: a counted audit flag catches an issue when it has one of the issue's categories and its item + evidence text cites "
  "one of the issue's lines (by printed line number, by a code that appears once on the bill, or by 60% of the line's description words). "
  "pairs: an issue is caught when any counted audit flag or insurance finding cites one of its bill lines; category is ignored. "
  "expectedHoldBack: what the bill asks for that the EOB says the patient does not owe (bill balance minus EOB patient share on each issue line; "
  "the whole balance when the line is not on the EOB). Anything counted that matches no issue is a false positive.")
json.dump(key, open(f"{HERE}/heldout-key.json", "w"), indent=1)
nb = sum(len(b["issues"]) for b in key["bills"].values()); npairs = sum(len(p["issues"]) for p in key["pairs"].values())
print(f"{len(key['bills'])} bills, {nb} issues; {len(key['pairs'])} pairs, {npairs} issues")
