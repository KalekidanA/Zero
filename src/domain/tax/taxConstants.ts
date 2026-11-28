// Tax constants — PLAN.md 5. Keyed by tax year. EVERY number here has a source comment.
// VERIFIED stays false until the owner checks each value against the primary source named next to it.
// Do not change a value without updating its source comment. If a year (or a filing status within it) is
// missing, the app shows "tax constants missing for {year}" rather than guessing.
import type { Cents, FilingStatus, Rate } from '../types';

/** One bracket: income up to `upTo` (taxable income, cents) is taxed at `rate`; `upTo: null` = no ceiling. */
export interface Bracket { upTo: Cents | null; rate: Rate }

export interface TaxYearConstants {
  year: number;
  /** Flip to true only after every value below has been checked against its source. */
  VERIFIED: boolean;
  /** Social Security wage base (OASDI contribution and benefit base). */
  ssWageBase: Cents;
  /** Share of net SE earnings subject to SE tax (IRC §1402(a)(12): 1 − 7.65%). */
  seFactor: Rate;
  ssRate: Rate;
  medicareRate: Rate;
  addlMedicareRate: Rate;
  addlMedicareThreshold: Record<FilingStatus, Cents>;
  federal: {
    standardDeduction: Partial<Record<FilingStatus, Cents>>;
    brackets: Partial<Record<FilingStatus, readonly Bracket[]>>;
  };
  va: {
    standardDeduction: Record<FilingStatus, Cents>;
    brackets: readonly Bracket[];
  };
  /** IRS business standard mileage rate, cents per mile (for the deduction checklist only). */
  mileageCentsPerMile?: number;
  /** Free-text caveats shown in the vault modal. */
  notes: readonly string[];
}

const $ = (dollars: number): Cents => Math.round(dollars * 100);

// ---- Statutory, not inflation-indexed (same every year until Congress changes them) ----
// SE tax rates: IRC §1401(a) 12.4% OASDI, §1401(b)(1) 2.9% HI. SE factor 92.35%: IRC §1402(a)(12).
// Additional Medicare 0.9%: IRC §1401(b)(2)(A); thresholds $200k single/HoH, $250k MFJ, $125k MFS:
// IRC §1401(b)(2)(A)–(B) and §3101(b)(2) — not indexed. (IRS "Questions and Answers for the Additional Medicare Tax".)
const STATUTORY = {
  seFactor: 0.9235,
  ssRate: 0.124,
  medicareRate: 0.029,
  addlMedicareRate: 0.009,
  addlMedicareThreshold: { single: $(200_000), head_household: $(200_000), married_joint: $(250_000), married_separate: $(125_000) },
} as const;

// Virginia rates: Va. Code §58.1-320 — 2% on first $3,000, 3% to $5,000, 5% to $17,000, 5.75% above.
// Same schedule for every filing status. Not indexed.
const VA_BRACKETS: readonly Bracket[] = [
  { upTo: $(3_000), rate: 0.02 },
  { upTo: $(5_000), rate: 0.03 },
  { upTo: $(17_000), rate: 0.05 },
  { upTo: null, rate: 0.0575 },
];

const fed = (tops: readonly number[]): readonly Bracket[] =>
  [0.10, 0.12, 0.22, 0.24, 0.32, 0.35, 0.37].map((rate, i) => ({ upTo: i < tops.length ? $(tops[i]!) : null, rate }));

export const TAX_CONSTANTS: Readonly<Record<number, TaxYearConstants>> = {
  2026: {
    year: 2026,
    VERIFIED: false,
    // SSA 2026 COLA / contribution and benefit base notice (ssa.gov/oact/cola/cbb.html): $184,500.
    ssWageBase: $(184_500),
    ...STATUTORY,
    federal: {
      // IRS Rev. Proc. 2025-32 §3: $16,100 single & MFS, $32,200 MFJ, $24,150 HoH.
      standardDeduction: { single: $(16_100), married_separate: $(16_100), married_joint: $(32_200), head_household: $(24_150) },
      brackets: {
        // Rev. Proc. 2025-32 §3.01 Table 3 (single), values from PLAN.md §5: 12,400 / 50,400 / 105,700 / 201,775 / 256,225 / 640,600.
        single: fed([12_400, 50_400, 105_700, 201_775, 256_225, 640_600]),
        // Rev. Proc. 2025-32 §3.01 Table 1 (MFJ): 2× single except the 35% top, $768,700 (PLAN.md §5).
        married_joint: fed([24_800, 100_800, 211_400, 403_550, 512_450, 768_700]),
        // MFS: IRC §1(j)(2)(D)/§1(d) — half of MFJ, which equals single except the 35% top = $768,700 / 2 = $384,350.
        married_separate: fed([12_400, 50_400, 105_700, 201_775, 256_225, 384_350]),
        // Rev. Proc. 2025-32 §3.01 Table 2 (HoH): 17,700 / 67,450 / 105,700 / 201,750 / 256,200 / 640,600.
        // Taken from secondary summaries of the Rev. Proc. (NerdWallet, Tax Foundation, Thomson Reuters) — verify on irs.gov.
        head_household: fed([17_700, 67_450, 105_700, 201_750, 256_200, 640_600]),
      },
    },
    va: {
      // Va. Code §58.1-322.03 as amended by the 2026 General Assembly (Virginia Tax "New Virginia tax laws", 2026):
      // $8,750 single / MFS / HoH, $17,500 MFJ for tax year 2026. HoH uses the single amount (VA has no HoH deduction).
      standardDeduction: { single: $(8_750), married_separate: $(8_750), head_household: $(8_750), married_joint: $(17_500) },
      brackets: VA_BRACKETS,
    },
    // IRS Notice 2026-10 / IR-2025-128 (Dec 29, 2025): 72.5¢ per business mile for 2026.
    mileageCentsPerMile: 72.5,
    notes: [
      'Virginia personal exemptions ($930 each) are not subtracted, so the state reserve leans high.',
      'Secondary sources report an IRS mid-year mileage change to 76¢ from July 1, 2026 — not confirmed on irs.gov; 72.5¢ shown.',
    ],
  },
  2027: {
    year: 2027,
    VERIFIED: false,
    // SSA announcement Oct 14, 2026 (2027 COLA 3.6%; Federal Register docket SSA-2026-1024): wage base $192,300.
    ssWageBase: $(192_300),
    ...STATUTORY,
    federal: {
      // IRS Rev. Proc. 2026-35 (Nov 5, 2026), as reported by Journal of Accountancy / CPA Practice Advisor:
      // $16,600 single & MFS, $33,200 MFJ, $24,925 HoH.
      standardDeduction: { single: $(16_600), married_separate: $(16_600), married_joint: $(33_200), head_household: $(24_925) },
      brackets: {
        // Rev. Proc. 2026-35, single: 12% starts over $12,800, 22% over $52,025, 24% over $109,125, 32% over $208,325,
        // 35% over $264,550, 37% over $661,375 (secondary summaries: selfemployedmath.com, stablecoininsider.org) — verify on irs.gov.
        single: fed([12_800, 52_025, 109_125, 208_325, 264_550, 661_375]),
        // Rev. Proc. 2026-35, MFJ: 25,600 / 104,050 / 218,250 / 416,650 / 529,100 / 793,650 (same secondary sources) — verify.
        married_joint: fed([25_600, 104_050, 218_250, 416_650, 529_100, 793_650]),
        // MFS: IRC §1(d) — half of MFJ: single thresholds except the 35% top = $793,650 / 2 = $396,825.
        married_separate: fed([12_800, 52_025, 109_125, 208_325, 264_550, 396_825]),
        // head_household: not added — the full 2027 HoH table was not available from a source I could read.
      },
    },
    va: {
      // Va. Code §58.1-322.03 (2026 amendment): $9,200 single / MFS / HoH, $18,400 MFJ for tax year 2027.
      standardDeduction: { single: $(9_200), married_separate: $(9_200), head_household: $(9_200), married_joint: $(18_400) },
      brackets: VA_BRACKETS,
    },
    // mileageCentsPerMile: not yet published by the IRS for 2027 (usually announced in December).
    notes: ['Virginia personal exemptions ($930 each) are not subtracted, so the state reserve leans high.'],
  },
};

export type ConstantsLookup =
  | { ok: true; c: TaxYearConstants; federalStd: Cents; federalBrackets: readonly Bracket[] }
  | { ok: false; message: string };

/** Constants for a year + filing status, or the "missing" message the UI must show instead of guessing. */
export function taxConstantsFor(year: number, status: FilingStatus): ConstantsLookup {
  const c = TAX_CONSTANTS[year];
  const federalStd = c?.federal.standardDeduction[status];
  const federalBrackets = c?.federal.brackets[status];
  if (!c || federalStd === undefined || !federalBrackets) {
    const detail = c ? ` (${status.replace('_', ' ')} federal brackets)` : '';
    return { ok: false, message: `tax constants missing for ${year}${detail}` };
  }
  return { ok: true, c, federalStd, federalBrackets };
}
