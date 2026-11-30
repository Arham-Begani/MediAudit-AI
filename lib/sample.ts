// A realistic, privacy-masked OCR capture of a multi-page ER statement.
// Seeded with the three institutional patterns the auditor hunts for:
// upcoding (a high-level ER E/M code for a minor visit), duplicate billing
// (the treatment room charged twice under varied names), and unbundled
// supply fees (saline flush, gloves, basic kit billed separately).

export const SAMPLE_REGION = "California";

export const SAMPLE_BILL = `MERIDIAN VALLEY REGIONAL MEDICAL CENTER
ITEMIZED STATEMENT OF ACCOUNT  (PAGE 1 OF 2)
PATIENT: [MASKED]   DOB: [MASKED]   MRN: [MASKED]   ACCT: [MASKED]
DATE OF SERVICE: 03/14/2026   POS: 23 EMERGENCY ROOM - HOSPITAL

LINE  CODE        DESCRIPTION                              CHARGE
001   99285       ER VISIT EM LEVEL 5 HIGH COMPLEX         1,842.00
002   G0463       HOSP OUTPT CLINIC VISIT ASSESS           312.00
003   450         EMERGENCY ROOM - GENERAL                 980.00
004   ER ROOM     TREATMENT RM OBSERV PER HR x2            960.00
005   J7030       INFUS NORMAL SALINE SOLN 1000ML          88.00
006   96360       IV INFUS HYDRATION INIT 31MIN-1HR        445.00
007   96361       IV INFUS HYDRATION EA ADDL HR            210.00
008   SUPPLY      SALINE FLUSH 10ML PREFILLED SYR x3       54.00

ITEMIZED STATEMENT OF ACCOUNT  (PAGE 2 OF 2)
LINE  CODE        DESCRIPTION                              CHARGE
009   A4216       STERILE WATER/SALINE 10ML                36.00
010   SUPPLY      EXAM GLOVES NON-STERILE PR x4            28.00
011   OR KIT IV   OR SUPPLY KIT LEVEL IV GEN               690.00
012   85025       CBC W/ AUTO DIFFERENTIAL                 145.00
013   80053       COMPREHENSIVE METABOLIC PANEL            168.00
014   71046       XR CHEST 2 VIEWS                         410.00
015   ER FAC      EMERGENCY DEPT FACILITY FEE LVL V        1,210.00
016   SUPPLY      BANDAGE/GAUZE STERILE DRESSING           41.00
017   Q9967       CONTRAST LOCM 300MG/ML 50ML              0.00
018   86850       PARACETAMOL 500MG PO TAB x2              42.00

ESTIMATED PATIENT RESPONSIBILITY AFTER ADJUSTMENTS: 7,811.00
*** THIS IS NOT A BILL FROM YOUR INSURANCE CARRIER ***`;

// Fictional outpatient oncology statement for demonstrating billing questions.
// The entries are illustrative, not evidence that any real provider billed incorrectly.
export const ONCOLOGY_SAMPLE_REGION = "California";
export const ONCOLOGY_SAMPLE_BILL = `FICTIONAL SAMPLE — NOT A REAL PATIENT BILL
WEST BAY CANCER CENTER — OUTPATIENT INFUSION STATEMENT
PATIENT: [MASKED]   DOB: [MASKED]   ACCOUNT: [MASKED]
SERVICE DATE: 10/14/2026   STATE: CALIFORNIA

LINE  CODE    DESCRIPTION                              CHARGE
001   85025   COMPLETE BLOOD COUNT WITH DIFFERENTIAL      165.00
002   80053   COMPREHENSIVE METABOLIC PANEL               190.00
003   96413   CHEMOTHERAPY INFUSION, FIRST HOUR           890.00
004   J2405   ANTI-NAUSEA MEDICATION, PER 1 MG UNIT       260.00
005   J7030   NORMAL SALINE, 1 LITER                       92.00
006   SUPPLY  NON-STERILE GLOVES AND BASIC IV KIT          74.00
007   FAC     OUTPATIENT INFUSION FACILITY CHARGE         740.00

INSURANCE ADJUSTMENT: -1,230.00
ESTIMATED PATIENT RESPONSIBILITY: 1,181.00

This synthetic example is for demonstrating plain-language billing review.
Only the care team can advise on treatment. Charges and coverage require
confirmation with the provider and insurer.`;

// A fictional statement after insurance and the insurer's EOB for the same visit
// (data/eob/eob-08-ed-tn). The bill asks for a contracted write-off and for a
// facility fee that never went to insurance.
export const EOB_SAMPLE_REGION = "Tennessee";

export const EOB_SAMPLE_BILL = `CUMBERLAND REGIONAL HOSPITAL
PATIENT STATEMENT AFTER INSURANCE  (PAGE 1 OF 1)
1600 CHURCH ST, NASHVILLE, TN 37203
PATIENT: [MASKED]   ACCT: [MASKED]   INSURANCE: PRAIRIE MUTUAL PPO (IN-NETWORK)
DATE OF SERVICE: 06/02/2026

LINE  CODE    DESCRIPTION                             CHARGE  INS PAID    ADJUST   YOU OWE
001   99284   ER VISIT EM LEVEL 4                   1,420.00    520.00      0.00    900.00
002   71046   XR CHEST 2 VIEWS                        290.00     68.00    205.00     17.00
003   0450    EMERGENCY ROOM FACILITY FEE           1,180.00      0.00      0.00  1,180.00

PATIENT BALANCE DUE: 2,097.00
PLEASE PAY BY THE DUE DATE ON YOUR STATEMENT.
`;

export const EOB_SAMPLE_EOB = `PRAIRIE MUTUAL HEALTH PLAN - EXPLANATION OF BENEFITS
THIS IS NOT A BILL
MEMBER: [MASKED]   CLAIM #: [MASKED]   PROVIDER: CUMBERLAND REGIONAL HOSPITAL (IN-NETWORK)
DATE OF SERVICE: 06/02/2026

LN  SERVICE  DESCRIPTION                       BILLED   ALLOWED  PLAN PAID   YOU OWE  REMARK
1   99284    EMERGENCY VISIT                 1,420.00    650.00     520.00    130.00  CO-45, PR-2
2   71046    CHEST X-RAY                       290.00     85.00      68.00     17.00  CO-45, PR-2

TOTAL YOU OWE THIS PROVIDER: 147.00

REMARK CODES
PR-2: Coinsurance. You are responsible for this amount.
CO-45: Charge exceeds the contracted rate. The provider has agreed not to bill you for the difference.
`;
