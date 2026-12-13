import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyzeFile } from '../../src/io/analyze';
import type { PdfJsLike } from '../../src/io/pdf';
import { valuesOf, groupsOf } from '../../src/logic/model';
import { STAND_IDS } from '../../src/logic/stand';
import type { StandId } from '../../src/logic/stand';

// The two states of the rules (stand.ts): what Factur-X 1.10.0 allows and 1.09.2 refuses, on the
// official CEN example with the changes made here.
const EXAMPLE = readFileSync(
  join(import.meta.dirname, '..', 'fixtures', 'offiziell', 'cen', 'CII_example1.xml'),
  'utf8',
);
const noPdfJs = (): Promise<PdfJsLike> => Promise.reject(new Error('no PDF here'));

async function part(xml: string, stand?: StandId) {
  const analysis = await analyzeFile('a.xml', new TextEncoder().encode(xml), noPdfJs, stand);
  const [invoice] = analysis.invoices;
  if (!invoice) throw new Error('no invoice recognised');
  return invoice;
}

const withoutDelivery = EXAMPLE.replace(
  /<ram:ApplicableHeaderTradeDelivery\b[\s\S]*?<\/ram:ApplicableHeaderTradeDelivery>|<ram:ApplicableHeaderTradeDelivery\s*\/>/,
  '',
);
// a second net price with a type code (EXTENDED 1.10.0), written before the price of BT-146
const twoPrices = EXAMPLE.replace(
  'urn:cen.eu:en16931:2017<',
  'urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended<',
).replace(
  '<ram:NetPriceProductTradePrice>',
  '<ram:NetPriceProductTradePrice><ram:TypeCode>AAK</ram:TypeCode><ram:ChargeAmount>11.84</ram:ChargeAmount></ram:NetPriceProductTradePrice><ram:NetPriceProductTradePrice>',
);

describe('the two states of the rules', () => {
  it('has changed the example as meant', () => {
    expect(withoutDelivery).not.toBe(EXAMPLE);
    expect(withoutDelivery).not.toContain('ApplicableHeaderTradeDelivery');
    expect(twoPrices).toContain('>AAK<');
    expect(twoPrices).toContain('factur-x.eu:1p0:extended');
  });

  it.each([
    ['heute', 'Factur-X 1.09.2 EN16931 (FeRD)'],
    ['ab2027', 'Factur-X 1.10.0 EN16931 (FeRD)'],
  ] as const)('accepts the unchanged example, state %s, against %s', async (stand, schema) => {
    expect((await part(EXAMPLE, stand)).schema).toMatchObject({ schema, count: 0 });
  });

  it('checks by today without a chosen state', async () => {
    expect((await part(EXAMPLE)).schema?.schema).toBe('Factur-X 1.09.2 EN16931 (FeRD)');
    expect(STAND_IDS[0]).toBe('heute');
  });

  it('allows missing delivery data only from 2027', async () => {
    expect((await part(withoutDelivery, 'heute')).schema?.count).toBeGreaterThan(0);
    expect((await part(withoutDelivery, 'ab2027')).schema?.count).toBe(0);
  });

  it('allows a second price with a type code only from 2027, and reads BT-146 without it', async () => {
    expect((await part(twoPrices, 'heute')).schema?.count).toBeGreaterThan(0);
    const invoice = await part(twoPrices, 'ab2027');
    expect(invoice.schema?.problems).toEqual([]);
    const [line] = invoice.model ? groupsOf(invoice.model, 'BG-25') : [];
    expect(line && valuesOf(line, 'BG-29/BT-146').map((v) => v.value)).toEqual(['9.95']);
    expect(invoice.extended?.minorUnitTax).toBe(true);
  });
});
