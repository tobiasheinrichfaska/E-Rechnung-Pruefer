import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { analyzeFile } from '../../src/io/analyze';
import type { PdfJsLike } from '../../src/io/pdf';
import { checkPflichtangaben } from '../../src/logic/check';
import { rulesOf, verdictOf } from '../../src/logic/verdict';

// The official FeRD ZUGFeRD 2.5.2 sample invoices may not be redistributed (AWV copyright), so they
// live only in the gitignored tests/fixtures/lokal/ferd/. Where the folder is missing these tests
// are SKIPPED — and a skipped test is not a pass (report it as such). Each sample: MINIMUM and
// BASIC WL "keine E-Rechnung", all others recognised; no problem against the schema of its profile
// (F28: each Factur-X profile its own FeRD schema, XRECHNUNG CII D16B as KoSIT); Pflichtangaben
// built; no possible irregularity in the amounts (EXTENDED by the FeRD rules, F29).
// Both FeRD packages: 2.5.2 (`ferd/`, today's state) and 2.6 (`ferd-2.6/`, state from 2027). The
// samples of 2.5.2 must also pass the newer state, which is meant to stay compatible.
const folder = (name: string) => {
  const url = new URL(`../fixtures/lokal/${name}/`, import.meta.url);
  return decodeURIComponent(url.pathname.replace(/^\/([A-Za-z]:)/, '$1'));
};

function pdfs(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'attachments' ? [] : pdfs(path);
    return name.endsWith('_fx.pdf') ? [path] : [];
  });
}

const load = () => Promise.resolve(pdfjs as unknown as PdfJsLike);

describe.each([
  { samples: 'ferd', stand: 'heute', version: '1.09.2' },
  { samples: 'ferd', stand: 'ab2027', version: '1.10.0' },
  { samples: 'ferd-2.6', stand: 'ab2027', version: '1.10.0' },
] as const)('FeRD samples $samples, state $stand (local only)', ({ samples, stand, version }) => {
  const root = folder(samples);
  const present = existsSync(root);
  const files = present ? pdfs(root).map((path) => path.slice(root.length)) : [];
  if (!present) {
    it.skip('the private sample folder is missing', () => undefined);
    return;
  }

  it('finds the samples', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it.each(files)('%s', async (file) => {
    const analysis = await analyzeFile(
      file,
      new Uint8Array(readFileSync(join(root, file))),
      load,
      stand,
    );
    const verdict = verdictOf(analysis);
    expect(analysis.problem).toBeUndefined();
    expect(analysis.invoices).toHaveLength(1);
    // Steps 2a/2b: valid against the schema of its profile
    const schema = analysis.invoices[0]?.schema;
    expect(schema?.checked).toBe(true);
    // F28: each profile against its own FeRD schema (XRECHNUNG: CII D16B, as KoSIT)
    const own: Record<string, string> = {
      '0': `Factur-X ${version} MINIMUM (FeRD)`,
      '1': `Factur-X ${version} BASIC WL (FeRD)`,
      '2': `Factur-X ${version} BASIC (FeRD)`,
      '3': `Factur-X ${version} EN16931 (FeRD)`,
      '4': `Factur-X ${version} EXTENDED (FeRD)`,
      '5': 'UN/CEFACT CII D16B',
    };
    expect({ file, schema: schema?.schema }).toEqual({ file, schema: own[file[0] ?? ''] });
    expect({ file, problems: schema?.problems.slice(0, 3) ?? [] }).toEqual({ file, problems: [] });
    if (/^[01]\. /.test(file)) {
      // MINIMUM and BASIC WL: no e-invoice (BMF 15.10.2024 Rn. 25, 30)
      expect(verdict.tone).toBe('bad');
      expect(verdict.headline).toMatch(
        /^PDF mit Rechnungsdaten, Profil (MINIMUM|BASIC WL): keine E-Rechnung/,
      );
    } else {
      // an e-invoice; a hint on the Pflichtangaben may make it yellow (F22, e.g. X16)
      expect(verdict.tone).not.toBe('bad');
      expect(verdict.headline).toMatch(/^E-Rechnung erkannt/);
      const model = analysis.invoices[0]?.model;
      expect(model).toBeDefined();
      if (model) checkPflichtangaben(model);
      // Step 3a: no possible irregularity in the official samples; EXTENDED by the FeRD rules
      // (F29: BR-FXEXT-…, logistics charges in X11/X19, GROUP/INFORMATION lines) and BR-CO-14
      const first = verdict.invoices[0];
      if (file.startsWith('4. ') && first) {
        const ids = rulesOf(first)?.results.map((r) => r.id) ?? [];
        expect(ids).toEqual(
          expect.arrayContaining([
            'BR-FXEXT-CO-10',
            'BR-FXEXT-CO-13',
            'BR-CO-14',
            'BR-FXEXT-CO-15',
          ]),
        );
        expect(ids.some((id) => id.startsWith('BR-CO-') && id !== 'BR-CO-14')).toBe(false);
      }
      expect({ file, auffaellig: first ? (rulesOf(first)?.auffaellig ?? []) : [] }).toEqual({
        file,
        auffaellig: [],
      });
    }
  });
});
