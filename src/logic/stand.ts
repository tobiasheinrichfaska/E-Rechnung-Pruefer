// The two states of the rules the user can choose between (Tobias 2026-12-13): today's formats and
// those valid from 2027. What differs is data: the FeRD schema set of each Factur-X profile and the
// form of one calculation rule. Everything else (mapping, EN 16931 rules of CEN, Pflichtangaben)
// is the same in both.
export type StandId = 'heute' | 'ab2027';

export interface Stand {
  id: StandId;
  /** Factur-X version of the bundled FeRD schemas (folders `factur-x-<version>-…`) */
  facturx: '1.09.2' | '1.10.0';
  /**
   * BR-FXEXT-S-09b of FeRD: from 1.10.0 the tax is rounded to the minor unit of the currency and
   * may differ by at least one such unit
   */
  minorUnitTax: boolean;
}

export const STANDS: Readonly<Record<StandId, Stand>> = {
  heute: { id: 'heute', facturx: '1.09.2', minorUnitTax: false },
  ab2027: { id: 'ab2027', facturx: '1.10.0', minorUnitTax: true },
};

export const STAND_IDS: readonly StandId[] = ['heute', 'ab2027'];
export const DEFAULT_STAND: StandId = 'heute';

/** Currencies without decimals, as listed in FACTUR-X_EXTENDED.sch 1.10.0 (BR-FXEXT-S-09b) */
export const WHOLE_UNIT_CURRENCIES: ReadonlySet<string> = new Set(
  'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF'.split(' '),
);
