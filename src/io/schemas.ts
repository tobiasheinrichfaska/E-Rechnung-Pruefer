// The official XSD files, bundled as text (see schemas/README.md for origin and licences).
import type { Stand } from '../logic/stand';

const raw = import.meta.glob('../../schemas/**/*.xsd', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** Schema text by path below `schemas/`, e.g. `cii-d16b/CrossIndustryInvoice_100pD16B.xsd`. */
export const SCHEMA_FILES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(raw).map(([path, text]) => [path.replace(/^.*\/schemas\//, ''), text]),
);

export const SCHEMA_ENTRIES = {
  ublInvoice: 'ubl-2.1/maindoc/UBL-Invoice-2.1.xsd',
  ublCreditNote: 'ubl-2.1/maindoc/UBL-CreditNote-2.1.xsd',
  ciiD16B: 'cii-d16b/CrossIndustryInvoice_100pD16B.xsd',
} as const;

const profileEntry = (version: Stand['facturx'], folder: string, file: string) =>
  `factur-x-${version}-${folder}/Factur-X_${version}_${file}.xsd`;

/**
 * The FeRD schema of each Factur-X profile (Apache-2.0), per Factur-X version: EXTENDED goes beyond
 * CII D16B (step 2a), the others are stricter than it (F28, Tobias 2026-11-14).
 */
export function facturxEntries(version: Stand['facturx']) {
  return {
    facturxMinimum: profileEntry(version, 'minimum', 'MINIMUM'),
    facturxBasicWl: profileEntry(version, 'basicwl', 'BASICWL'),
    facturxBasic: profileEntry(version, 'basic', 'BASIC'),
    facturxEn16931: profileEntry(version, 'en16931', 'EN16931'),
    facturxExtended: profileEntry(version, 'extended', 'EXTENDED'),
  } as const;
}
