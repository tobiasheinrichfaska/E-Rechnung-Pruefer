// One file → what is in it (logic/analysis.ts). The file type is taken from the content, never
// from the name; XML among PDF attachments as well. Every XML document is disposed right after
// its values are read.
import type { XmlDocument, XmlNode } from 'libxml2-wasm';
import type {
  Analysis,
  ExtendedAmounts,
  FileKind,
  FileProblemKind,
  InvoicePart,
  OtherPart,
  Problem,
  SchemaResult,
} from '../logic/analysis';
import { coreValues, first, normalize } from '../logic/model';
import { profileOf } from '../logic/profiles';
import { looksLikeHtml, looksLikeSvg, looksLikeXml } from '../logic/prolog';
import { DEFAULT_STAND, STANDS } from '../logic/stand';
import type { Stand, StandId } from '../logic/stand';
import { syntaxOf } from '../logic/syntax';
import type { SyntaxEntry } from '../logic/syntax';
import { TEXTS, fill } from '../logic/texts';
import { SCHEMA_ENTRIES, SCHEMA_FILES, facturxEntries } from './schemas';
import { extractModel } from './extract';
import { MAX_PDF_BYTES, readPdfAttachments } from './pdf';
import type { PdfJsLike } from './pdf';
import { MAX_XML_BYTES, readXml, rootOf, schemaProblems, valuesAt, xsdValidator } from './xml';

/** How many schema problems are kept for the display (all are counted). */
export const MAX_SCHEMA_PROBLEMS = 20;

/**
 * Step 2b: the invoice XML against the official schema of its syntax — the same XSD the KoSIT
 * validator uses — or against the profile's own schema (step 2a: Factur-X EXTENDED). A profile
 * whose own schema the tool lacks (ZUGFeRD 2.0 EXTENDED) is left out, so a valid file never gets a
 * false "Formatfehler".
 */
function schemaCheck(
  doc: XmlDocument,
  syntax: SyntaxEntry,
  specId: string | undefined,
  stand: Stand,
): SchemaResult | undefined {
  if (!syntax.schema) return undefined;
  // the FeRD profile schemas are CII schemas: a UBL invoice with the EN 16931 identifier keeps UBL
  const own = syntax.id === 'cii' ? profileOf(specId).entry?.ownSchema : undefined;
  const schema = own ? fill(own.label, { version: stand.facturx }) : syntax.schema.label;
  if (own && !own.entry) {
    return { schema, checked: false, reason: TEXTS.schemaOwnProfile, problems: [], count: 0 };
  }
  const entry = own?.entry
    ? facturxEntries(stand.facturx)[own.entry]
    : SCHEMA_ENTRIES[syntax.schema.entry];
  const validator = xsdValidator(entry, SCHEMA_FILES);
  const { problems, count } = schemaProblems(doc, validator, MAX_SCHEMA_PROBLEMS);
  return { schema, checked: true, problems, count };
}

/** Above this size a file is not even read into memory (the larger of the two limits). */
export const MAX_FILE_BYTES = Math.max(MAX_PDF_BYTES, MAX_XML_BYTES);

/** The result for a file above MAX_FILE_BYTES, decided from its size alone (audit S-04). */
export function tooLargeFile(fileName: string): Analysis {
  return problemFile(fileName, 'tooLarge');
}

/** The browser could not read the file (a folder, or a file moved meanwhile; audit A-03). */
export function unreadableFile(fileName: string): Analysis {
  return problemFile(fileName, 'unreadable');
}

function problemFile(fileName: string, kind: FileProblemKind): Analysis {
  return { fileName, kind: 'unknown', invoices: [], others: [], problem: { kind, problems: [] } };
}

const PDF_MAGIC = '%PDF-';

/**
 * PDF when "%PDF-" appears in the first KB (as viewers accept), XML by its prolog — but not a web
 * page, which is no XML the tool reads (audit R2-L-06).
 */
export function fileKindOf(bytes: Uint8Array): FileKind {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  if (head.includes(PDF_MAGIC)) return 'pdf';
  if (looksLikeXml(bytes) && !looksLikeHtml(bytes)) return 'xml';
  return 'unknown';
}

type XmlOutcome =
  | { kind: 'invoice'; part: InvoicePart }
  | { kind: 'other'; root: { name: string; namespace: string } }
  | { kind: 'doctype' }
  | { kind: 'tooLarge' }
  | { kind: 'broken'; problems: Problem[] };

const CII_TX = '/rsm:CrossIndustryInvoice/rsm:SupplyChainTradeTransaction';
const CII_SETTLEMENT = `${CII_TX}/ram:ApplicableHeaderTradeSettlement`;

// F36: the fields of ZUGFeRD 2.6 EXTENDED with an amount including VAT (BT-X-619, -621, -625 to
// -630). Not the line total BT-X-330, which also stands in ordinary invoices.
const CII_GROSS = ['IncludedTradeTax', 'ApplicableTradeTax', 'CategoryTradeTax', 'AppliedTradeTax']
  .map((tax) => `${CII_TX}//ram:${tax}/ram:GrandTotalAmount`)
  .join(' | ');

/**
 * F29: for Factur-X EXTENDED the line status, the logistics charges and the financial adjustments
 * its calculation rules use (FeRD Schematron 1.09.2, BR-FXEXT-CO-10 … -16 and -08b). Each line and
 * charge is selected once and read relative to its node: a positional XPath per line
 * (`…LineItem[i]/…`) walks the siblings up to i every time, so 20 000 lines froze the tab for
 * many seconds (audit 2026-11-15, QS-01).
 */
export function extendedAmounts(
  doc: XmlDocument,
  ns: Readonly<Record<string, string>>,
): ExtendedAmounts {
  const text = (node: XmlNode, xpath: string) =>
    (valuesAt(node, `string(${xpath})`, ns)[0] ?? '').trim();
  const lines = doc.find(`${CII_TX}/ram:IncludedSupplyChainTradeLineItem`, { ...ns });
  const logistics = doc.find(`${CII_SETTLEMENT}/ram:SpecifiedLogisticsServiceCharge`, { ...ns });
  return {
    lineStatus: lines.map((line) =>
      text(line, 'ram:AssociatedDocumentLineDocument/ram:LineStatusReasonCode'),
    ),
    logistics: logistics.map((charge) => ({
      amount: text(charge, 'ram:AppliedAmount'),
      category: text(charge, 'ram:AppliedTradeTax/ram:CategoryCode'),
      rate: text(charge, 'ram:AppliedTradeTax/ram:RateApplicablePercent'),
    })),
    adjustments: valuesAt(
      doc,
      `${CII_SETTLEMENT}/ram:SpecifiedFinancialAdjustment/ram:ActualAmount`,
      ns,
    ).map((v) => v.trim()),
  };
}

function readInvoiceXml(origin: string, bytes: Uint8Array, stand: Stand): XmlOutcome {
  const read = readXml(bytes);
  if (!read.ok) {
    if (read.issue === 'doctype') return { kind: 'doctype' };
    if (read.issue === 'tooLarge') return { kind: 'tooLarge' };
    return { kind: 'broken', problems: read.problems };
  }
  const doc = read.doc;
  try {
    const root = rootOf(doc);
    const syntax = syntaxOf(root);
    if (!syntax) return { kind: 'other', root };
    const raw = extractModel(doc, syntax);
    if (!raw) {
      // ZUGFeRD 1.0: no EN 16931 model, only its specification identifier
      const specId = syntax.specIdPath ? valuesAt(doc, syntax.specIdPath, syntax.namespaces) : [];
      return { kind: 'invoice', part: { origin, syntax: syntax.id, header: { 'BT-24': specId } } };
    }
    const model = normalize(raw, { ubl: syntax.id !== 'cii' });
    const header = coreValues(model);
    const schema = schemaCheck(doc, syntax, first(header, 'BT-24'), stand);
    // F29: the FeRD rules of Factur-X 1.09.2 EXTENDED (ZUGFeRD 2.0 EXTENDED keeps BR-CO-14 only)
    const extended =
      syntax.id === 'cii' &&
      profileOf(first(header, 'BT-24')).entry?.ownSchema?.entry === 'facturxExtended'
        ? { ...extendedAmounts(doc, syntax.namespaces), minorUnitTax: stand.minorUnitTax }
        : undefined;
    // R5-L-01: BR-DEX-09 of XRechnung 3.0 with Extension (UBL Invoice) adds the payments of third
    // parties to the amount due, as XRechnung-UBL-validation.xsl 3.0.2 sums
    // ../cac:PrepaidPayment/cbc:PaidAmount from cac:LegalMonetaryTotal
    const thirdPartyPayments =
      syntax.id === 'ubl-invoice' && profileOf(first(header, 'BT-24')).entry?.thirdPartyPayments
        ? valuesAt(doc, '/*/cac:PrepaidPayment/cbc:PaidAmount', syntax.namespaces).map((v) =>
            v.trim(),
          )
        : undefined;
    const gross = syntax.id === 'cii' && valuesAt(doc, CII_GROSS, syntax.namespaces).length > 0;
    return {
      kind: 'invoice',
      part: {
        origin,
        syntax: syntax.id,
        header,
        model,
        ...(gross ? { grossAmounts: true } : {}),
        ...(schema ? { schema } : {}),
        ...(extended ? { extended } : {}),
        ...(thirdPartyPayments ? { thirdPartyPayments } : {}),
      },
    };
  } finally {
    doc.dispose();
  }
}

export async function analyzeFile(
  fileName: string,
  bytes: Uint8Array,
  loadPdfJs: () => Promise<PdfJsLike>,
  standId: StandId = DEFAULT_STAND,
): Promise<Analysis> {
  const stand = STANDS[standId];
  const base = { fileName, invoices: [], others: [] };
  if (bytes.byteLength === 0) {
    return { ...base, kind: 'unknown', problem: { kind: 'empty', problems: [] } };
  }
  const kind = fileKindOf(bytes);

  if (kind === 'xml') {
    const outcome = readInvoiceXml(fileName, bytes, stand);
    switch (outcome.kind) {
      case 'invoice':
        return { ...base, kind, invoices: [outcome.part] };
      case 'other':
        return { ...base, kind, root: outcome.root };
      case 'doctype':
        return { ...base, kind, problem: { kind: 'xmlDoctype', problems: [] } };
      case 'tooLarge':
        return { ...base, kind, problem: { kind: 'tooLarge', problems: [] } };
      case 'broken':
        return { ...base, kind, problem: { kind: 'xmlBroken', problems: outcome.problems } };
    }
  }

  if (kind === 'pdf') {
    const read = await readPdfAttachments(await loadPdfJs(), bytes);
    if (!read.ok) {
      return {
        ...base,
        kind,
        problem: {
          kind: read.issue,
          problems: read.detail ? [{ message: read.detail }] : [],
        },
      };
    }
    const invoices: InvoicePart[] = [];
    const others: OtherPart[] = [];
    for (const attachment of read.attachments) {
      // a web page (e.g. terms as HTML) is no XML, never "broken XML" (audit R2-L-06); nor is an
      // SVG picture such as a logo, also with its DOCTYPE, never "nicht gelesen" (audit R3-L-05)
      if (
        !looksLikeXml(attachment.bytes) ||
        looksLikeHtml(attachment.bytes) ||
        looksLikeSvg(attachment.bytes)
      ) {
        others.push({ origin: attachment.name, kind: 'notXml' });
        continue;
      }
      const outcome = readInvoiceXml(attachment.name, attachment.bytes, stand);
      if (outcome.kind === 'invoice') invoices.push(outcome.part);
      else if (outcome.kind === 'other') {
        others.push({ origin: attachment.name, kind: 'otherXml', root: outcome.root });
      } else if (outcome.kind === 'doctype') {
        others.push({ origin: attachment.name, kind: 'doctypeXml' });
      } else if (outcome.kind === 'tooLarge') {
        // The tool's own limit, no fault of the invoice (audit 2026-11-14, S-05)
        others.push({ origin: attachment.name, kind: 'tooLargeXml' });
      } else {
        others.push({ origin: attachment.name, kind: 'brokenXml', problems: outcome.problems });
      }
    }
    return {
      ...base,
      kind,
      pdf: { pages: read.pages, unreadable: read.unreadable, truncated: read.truncated },
      invoices,
      others,
    };
  }

  return { ...base, kind, problem: { kind: 'unsupportedType', problems: [] } };
}
