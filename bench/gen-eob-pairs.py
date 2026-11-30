# Generates the synthetic bill + EOB pairs. Every name, facility, plan and amount is invented.
import json, os
OUT = "data/eob"
def m(x): return f"{x:,.2f}"
def bill(fac, addr, plan, net, dos, rows, note=""):
    # rows: (code, desc, charge, ins_paid, adjust, you_owe)
    L = [fac, "PATIENT STATEMENT AFTER INSURANCE  (PAGE 1 OF 1)", addr,
         f"PATIENT: [MASKED]   ACCT: [MASKED]   INSURANCE: {plan} ({net})",
         f"DATE OF SERVICE: {dos}"]
    if note: L.append(note)
    L += ["", f"{'LINE':<6}{'CODE':<8}{'DESCRIPTION':<36}{'CHARGE':>10}{'INS PAID':>10}{'ADJUST':>10}{'YOU OWE':>10}"]
    for i, (c, d, ch, ip, adj, yo) in enumerate(rows, 1):
        L.append(f"{i:03d}   {c:<8}{d:<36}{m(ch):>10}{m(ip):>10}{m(adj):>10}{m(yo):>10}")
    L += ["", f"PATIENT BALANCE DUE: {m(sum(r[5] for r in rows))}", "PLEASE PAY BY THE DUE DATE ON YOUR STATEMENT."]
    return "\n".join(L) + "\n"
def eob(planname, provider, net, dos, rows, remarks):
    # rows: (code, desc, billed, allowed, paid, you_owe, remark)
    L = [f"{planname} - EXPLANATION OF BENEFITS", "THIS IS NOT A BILL",
         f"MEMBER: [MASKED]   CLAIM #: [MASKED]   PROVIDER: {provider} ({net})",
         f"DATE OF SERVICE: {dos}", "",
         f"{'LN':<4}{'SERVICE':<9}{'DESCRIPTION':<30}{'BILLED':>10}{'ALLOWED':>10}{'PLAN PAID':>11}{'YOU OWE':>10}  REMARK"]
    for i, (c, d, b, a, p, y, r) in enumerate(rows, 1):
        L.append(f"{i:<4}{c:<9}{d:<30}{m(b):>10}{m(a):>10}{m(p):>11}{m(y):>10}  {r}")
    L += ["", f"TOTAL YOU OWE THIS PROVIDER: {m(sum(r[5] for r in rows))}", "", "REMARK CODES"]
    L += [f"{k}: {v}" for k, v in remarks.items()]
    return "\n".join(L) + "\n"
R = {
 "PR-1": "Deductible. You are responsible for this amount.",
 "PR-2": "Coinsurance. You are responsible for this amount.",
 "PR-3": "Copay. You are responsible for this amount.",
 "PR-204": "This service is not covered by your plan. You are responsible for this amount.",
 "CO-45": "Charge exceeds the contracted rate. The provider has agreed not to bill you for the difference.",
 "CO-18": "Exact duplicate of a service already processed. The provider may not bill you for it.",
 "CO-97": "Payment for this service is included in another service on this claim. The provider may not bill you for it.",
 "NSA-1": "Protected under the federal No Surprises Act. Your cost sharing is based on in-network rates, and an out-of-network provider may not bill you more than the amount shown.",
}
pairs = {}
def add(pid, b, e, issues, region):
    os.makedirs(OUT, exist_ok=True)
    open(f"{OUT}/{pid}.bill.txt", "w").write(b); open(f"{OUT}/{pid}.eob.txt", "w").write(e)
    pairs[pid] = {"region": region, "issues": issues}
P = "PRAIRIE MUTUAL HEALTH PLAN"
# E01 clean office visit + labs, MN
add("eob-01-office-mn",
 bill("NORTHFIELD MEDICAL GROUP", "220 LAKE ST, MINNEAPOLIS, MN 55401", "PRAIRIE MUTUAL PPO", "IN-NETWORK", "03/04/2026", [
  ("99214", "OFFICE VISIT EST PT LEVEL 4", 245.00, 118.40, 86.60, 40.00),
  ("80061", "LIPID PANEL", 96.00, 28.80, 60.00, 7.20),
  ("36415", "ROUTINE VENIPUNCTURE", 24.00, 6.40, 16.00, 1.60)]),
 eob(P, "NORTHFIELD MEDICAL GROUP", "IN-NETWORK", "03/04/2026", [
  ("99214", "OFFICE VISIT", 245.00, 158.40, 118.40, 40.00, "CO-45, PR-3"),
  ("80061", "LIPID PANEL", 96.00, 36.00, 28.80, 7.20, "CO-45, PR-2"),
  ("36415", "VENIPUNCTURE", 24.00, 8.00, 6.40, 1.60, "CO-45, PR-2")], {k: R[k] for k in ["PR-2", "PR-3", "CO-45"]}),
 [], "Minnesota")
# E02 CO-45 write-off billed to patient on imaging, OR
add("eob-02-imaging-or",
 bill("CASCADE IMAGING CENTER", "910 NW 23RD AVE, PORTLAND, OR 97210", "PRAIRIE MUTUAL PPO", "IN-NETWORK", "02/17/2026", [
  ("72148", "MRI LUMBAR SPINE W/O CONTRAST", 2480.00, 412.00, 0.00, 2068.00),
  ("72100", "XR LUMBAR SPINE 2-3 VIEWS", 310.00, 61.60, 233.00, 15.40)]),
 eob(P, "CASCADE IMAGING CENTER", "IN-NETWORK", "02/17/2026", [
  ("72148", "MRI LUMBAR SPINE", 2480.00, 515.00, 412.00, 103.00, "CO-45, PR-2"),
  ("72100", "XR LUMBAR SPINE", 310.00, 77.00, 61.60, 15.40, "CO-45, PR-2")], {k: R[k] for k in ["PR-2", "CO-45"]}),
 [{"id": "E02-ADJ", "kinds": ["above-patient-responsibility"], "billLines": ["001"], "note": "bill asks 2,068.00; EOB says you owe 103.00 (CO-45 write-off billed)"}], "Oregon")
# E03 line never sent to insurance, NC
add("eob-03-urgent-nc",
 bill("PIEDMONT URGENT CARE", "1400 E BLVD, CHARLOTTE, NC 28203", "PRAIRIE MUTUAL HMO", "IN-NETWORK", "01/22/2026", [
  ("99204", "OFFICE/OUTPT NEW PT LEVEL 4", 320.00, 140.00, 130.00, 50.00),
  ("87880", "STREP A RAPID ANTIGEN TEST", 58.00, 18.40, 35.00, 4.60),
  ("94640", "NEBULIZER TREATMENT", 145.00, 0.00, 0.00, 145.00)]),
 eob(P, "PIEDMONT URGENT CARE", "IN-NETWORK", "01/22/2026", [
  ("99204", "NEW PATIENT VISIT", 320.00, 190.00, 140.00, 50.00, "CO-45, PR-3"),
  ("87880", "STREP TEST", 58.00, 23.00, 18.40, 4.60, "CO-45, PR-2")], {k: R[k] for k in ["PR-2", "PR-3", "CO-45"]}),
 [{"id": "E03-NOTEOB", "kinds": ["not-on-eob"], "billLines": ["003"], "note": "nebulizer line is not on the EOB; billed in full"}], "North Carolina")
# E04 CO-18 duplicate denial billed to patient, MI
add("eob-04-pt-mi",
 bill("LAKESHORE PHYSICAL THERAPY", "35 MONROE AVE NW, GRAND RAPIDS, MI 49503", "PRAIRIE MUTUAL PPO", "IN-NETWORK", "04/09/2026", [
  ("97110", "THERAPEUTIC EXERCISE 15MIN x2", 210.00, 96.00, 90.00, 24.00),
  ("97140", "MANUAL THERAPY 15MIN x1", 105.00, 48.00, 45.00, 12.00),
  ("97110", "THERAPEUTIC EXERCISE ADDL", 105.00, 0.00, 0.00, 105.00)]),
 eob(P, "LAKESHORE PHYSICAL THERAPY", "IN-NETWORK", "04/09/2026", [
  ("97110", "THERAPEUTIC EXERCISE x2", 210.00, 120.00, 96.00, 24.00, "CO-45, PR-2"),
  ("97140", "MANUAL THERAPY", 105.00, 60.00, 48.00, 12.00, "CO-45, PR-2"),
  ("97110", "THERAPEUTIC EXERCISE", 105.00, 0.00, 0.00, 0.00, "CO-18")], {k: R[k] for k in ["PR-2", "CO-45", "CO-18"]}),
 [{"id": "E04-CO18", "kinds": ["denied-provider-liability", "above-patient-responsibility"], "billLines": ["003"], "note": "EOB denied line 3 CO-18, you owe 0; bill asks 105.00"}], "Michigan")
# E05 legit deductible, CO (trap)
add("eob-05-deductible-co",
 bill("FRONT RANGE ORTHOPEDICS", "2200 W 38TH AVE, DENVER, CO 80211", "PRAIRIE MUTUAL HDHP", "IN-NETWORK", "01/08/2026", [
  ("99203", "OFFICE/OUTPT NEW PT LEVEL 3", 260.00, 0.00, 102.00, 158.00),
  ("73562", "XR KNEE 3 VIEWS", 210.00, 0.00, 128.00, 82.00),
  ("20610", "ARTHROCENTESIS MAJOR JOINT", 380.00, 0.00, 224.00, 156.00)]),
 eob(P, "FRONT RANGE ORTHOPEDICS", "IN-NETWORK", "01/08/2026", [
  ("99203", "NEW PATIENT VISIT", 260.00, 158.00, 0.00, 158.00, "CO-45, PR-1"),
  ("73562", "XR KNEE", 210.00, 82.00, 0.00, 82.00, "CO-45, PR-1"),
  ("20610", "JOINT INJECTION/ASPIRATION", 380.00, 156.00, 0.00, 156.00, "CO-45, PR-1")], {k: R[k] for k in ["PR-1", "CO-45"]}),
 [], "Colorado")
# E06 surprise bill: OON anesthesia at in-network hospital, NJ
add("eob-06-anesthesia-nj",
 bill("GARDEN STATE ANESTHESIA ASSOCIATES", "77 HUDSON ST, HOBOKEN, NJ 07030", "PRAIRIE MUTUAL PPO", "OUT-OF-NETWORK", "05/12/2026",
  [("01400", "ANESTHESIA KNEE PROCEDURE 9 UNITS", 2340.00, 400.00, 0.00, 1940.00)],
  note="SERVICE LOCATION: ST. BRIGID MEDICAL CENTER (IN-NETWORK HOSPITAL)"),
 eob(P, "GARDEN STATE ANESTHESIA ASSOCIATES", "OUT-OF-NETWORK", "05/12/2026", [
  ("01400", "ANESTHESIA KNEE", 2340.00, 520.00, 400.00, 120.00, "NSA-1, PR-2")], {k: R[k] for k in ["PR-2", "NSA-1"]}),
 [{"id": "E06-NSA", "kinds": ["surprise-bill", "above-patient-responsibility"], "billLines": ["001"], "note": "NSA-protected: owes 120.00, billed 1,940.00"}], "New Jersey")
# E07 non-covered service the patient does owe, AZ (trap)
add("eob-07-noncovered-az",
 bill("SONORAN DERMATOLOGY", "4040 N CENTRAL AVE, PHOENIX, AZ 85012", "PRAIRIE MUTUAL PPO", "IN-NETWORK", "03/26/2026", [
  ("99213", "OFFICE/OUTPT EST PT LEVEL 3", 180.00, 76.00, 64.00, 40.00),
  ("17110", "DESTRUCTION BENIGN LESIONS UP TO 14", 240.00, 92.00, 125.00, 23.00),
  ("15788", "CHEMICAL PEEL FACIAL COSMETIC", 450.00, 0.00, 0.00, 450.00)]),
 eob(P, "SONORAN DERMATOLOGY", "IN-NETWORK", "03/26/2026", [
  ("99213", "OFFICE VISIT", 180.00, 116.00, 76.00, 40.00, "CO-45, PR-3"),
  ("17110", "LESION DESTRUCTION", 240.00, 115.00, 92.00, 23.00, "CO-45, PR-2"),
  ("15788", "CHEMICAL PEEL", 450.00, 0.00, 0.00, 450.00, "PR-204")], {k: R[k] for k in ["PR-2", "PR-3", "PR-204", "CO-45"]}),
 [], "Arizona")
# E08 mixed: facility fee not on EOB + CO-45 billed, TN
add("eob-08-ed-tn",
 bill("CUMBERLAND REGIONAL HOSPITAL", "1600 CHURCH ST, NASHVILLE, TN 37203", "PRAIRIE MUTUAL PPO", "IN-NETWORK", "06/02/2026", [
  ("99284", "ER VISIT EM LEVEL 4", 1420.00, 520.00, 0.00, 900.00),
  ("71046", "XR CHEST 2 VIEWS", 290.00, 68.00, 205.00, 17.00),
  ("0450", "EMERGENCY ROOM FACILITY FEE", 1180.00, 0.00, 0.00, 1180.00)]),
 eob(P, "CUMBERLAND REGIONAL HOSPITAL", "IN-NETWORK", "06/02/2026", [
  ("99284", "EMERGENCY VISIT", 1420.00, 650.00, 520.00, 130.00, "CO-45, PR-2"),
  ("71046", "CHEST X-RAY", 290.00, 85.00, 68.00, 17.00, "CO-45, PR-2")], {k: R[k] for k in ["PR-2", "CO-45"]}),
 [{"id": "E08-ADJ", "kinds": ["above-patient-responsibility"], "billLines": ["001"], "note": "billed 900.00 vs EOB 130.00"},
  {"id": "E08-NOTEOB", "kinds": ["not-on-eob"], "billLines": ["003"], "note": "facility fee not on EOB"}], "Tennessee")
# E09 CO-97 bundled denial billed to patient, plus legit coinsurance, WI
add("eob-09-gi-wi",
 bill("BADGER DIGESTIVE HEALTH", "600 HIGHLAND AVE, MADISON, WI 53705", "PRAIRIE MUTUAL PPO", "IN-NETWORK", "02/27/2026", [
  ("45380", "COLONOSCOPY W/ BIOPSY", 2150.00, 688.00, 1290.00, 172.00),
  ("88305", "PATHOLOGY TISSUE EXAM LEVEL IV", 310.00, 96.00, 190.00, 24.00),
  ("99152", "MODERATE SEDATION FIRST 15MIN", 225.00, 0.00, 0.00, 225.00)]),
 eob(P, "BADGER DIGESTIVE HEALTH", "IN-NETWORK", "02/27/2026", [
  ("45380", "COLONOSCOPY W/ BIOPSY", 2150.00, 860.00, 688.00, 172.00, "CO-45, PR-2"),
  ("88305", "PATHOLOGY EXAM", 310.00, 120.00, 96.00, 24.00, "CO-45, PR-2"),
  ("99152", "MODERATE SEDATION", 225.00, 0.00, 0.00, 0.00, "CO-97")], {k: R[k] for k in ["PR-2", "CO-45", "CO-97"]}),
 [{"id": "E09-CO97", "kinds": ["denied-provider-liability", "above-patient-responsibility"], "billLines": ["003"], "note": "sedation denied CO-97 (bundled), owes 0, billed 225.00"}], "Wisconsin")
# E10 clean ER with coinsurance, VA
add("eob-10-er-va",
 bill("BLUE RIDGE MEDICAL CENTER", "1215 LEE ST, CHARLOTTESVILLE, VA 22903", "PRAIRIE MUTUAL PPO", "IN-NETWORK", "05/30/2026", [
  ("99283", "ER VISIT EM LEVEL 3", 890.00, 300.00, 515.00, 75.00),
  ("12002", "SIMPLE REPAIR WOUND 2.6-7.5CM", 640.00, 196.00, 395.00, 49.00),
  ("90715", "TDAP VACCINE", 120.00, 52.00, 68.00, 0.00),
  ("90471", "IMMUNIZATION ADMIN", 45.00, 22.00, 23.00, 0.00)]),
 eob(P, "BLUE RIDGE MEDICAL CENTER", "IN-NETWORK", "05/30/2026", [
  ("99283", "EMERGENCY VISIT", 890.00, 375.00, 300.00, 75.00, "CO-45, PR-2"),
  ("12002", "WOUND REPAIR", 640.00, 245.00, 196.00, 49.00, "CO-45, PR-2"),
  ("90715", "TDAP VACCINE", 120.00, 52.00, 52.00, 0.00, "CO-45"),
  ("90471", "VACCINE ADMIN", 45.00, 22.00, 22.00, 0.00, "CO-45")], {k: R[k] for k in ["PR-2", "CO-45"]}),
 [], "Virginia")
json.dump({"_about": "Answer key for the synthetic bill + EOB pairs in data/eob/, written on 30 November 2026 before the EOB cross-check was built. An issue is caught when a counted flag or finding cites one of its bill lines (category is ignored, so the older pipeline, which has no EOB categories, is not penalised for naming it differently). Pairs with no issues are precision tests; 05 and 07 contain charges the patient genuinely owes (deductible, a non-covered cosmetic service).", "pairs": pairs},
 open("bench/eob-answer-key.json", "w"), indent=1)
print(len(pairs), sum(len(p["issues"]) for p in pairs.values()))
