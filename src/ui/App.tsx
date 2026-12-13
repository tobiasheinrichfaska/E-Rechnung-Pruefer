import { useEffect, useRef, useState } from 'react';
import { APP_NAME, APP_VERSION } from '../appInfo';
import { APP_CONFIG } from '../config';
import { canRemember, loadAccess, saveAccess } from '../io/accessStore';
import { MAX_FILE_BYTES, analyzeFile, tooLargeFile, unreadableFile } from '../io/analyze';
import { loadPdfJs } from '../io/pdfjs';
import { accessGateNeeded, accessToken } from '../logic/accessGate';
import type { Analysis } from '../logic/analysis';
import { checkPflichtangaben } from '../logic/check';
import { germanMoment } from '../logic/dates';
import { DEFAULT_STAND } from '../logic/stand';
import type { StandId } from '../logic/stand';
import { TEXTS, fill } from '../logic/texts';
import { differingLine, pflichtModel, rulesOf, verdictOf, xmlCounts } from '../logic/verdict';
import { resultText } from '../logic/zusammenfassung';
import type { Verdict } from '../logic/verdict';
import { AccessGate } from './AccessGate';
import { DropZone } from './DropZone';
import { Footer } from './Footer';
import { Line, ResultView } from './ResultView';
import { StandWahl } from './StandWahl';

/** The one short sentence a screen reader announces (never the whole result). */
function announcement(state: State): string {
  switch (state.step) {
    case 'idle':
      return '';
    case 'checking':
      return fill(TEXTS.announceChecking, { name: state.fileName });
    case 'done':
      return fill(TEXTS.announceResult, { headline: state.verdict.headline });
    case 'failed':
      return TEXTS.announceFailed;
  }
}

/** G-6: "Maßgeblich … XML" only where there is a picture to compare with: a PDF */
function noticeText(state: State): string {
  return state.step === 'done' && state.analysis.kind === 'pdf' && xmlCounts(state.verdict)
    ? TEXTS.fixedNotice
    : TEXTS.fixedNoticeGeneral;
}

type Done = Extract<State, { step: 'done' }>;

/** G-4: the result as text for a mail to the Kanzlei, with what the page shows (audit QU-07) */
function textOf(state: Done): string {
  const comparison = state.verdict.comparison;
  const [first] = comparison?.same === false ? [] : state.verdict.invoices;
  const model = first ? pflichtModel(first) : undefined;
  const pflicht = model ? checkPflichtangaben(model) : undefined;
  return resultText({
    fileName: state.analysis.fileName,
    stand: TEXTS.standName[state.stand],
    ...germanMoment(state.checkedAt),
    verdict: state.verdict,
    differing:
      comparison && !comparison.same
        ? differingLine(state.analysis.invoices, comparison.differing)
        : undefined,
    mode: pflicht?.modeText,
    pflicht: pflicht?.summary,
    rules: first ? rulesOf(first)?.summary : undefined,
    notice: noticeText(state),
    version: APP_VERSION,
  });
}

/** Into the clipboard; where the Clipboard API is missing or refused, the classic way. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.className = 'visually-hidden';
    document.body.append(area);
    area.select();
    const done = document.execCommand('copy');
    area.remove();
    return done;
  }
}

type State =
  | { step: 'idle' }
  | { step: 'checking'; fileName: string }
  | {
      step: 'done';
      analysis: Analysis;
      verdict: Verdict;
      checkedAt: Date;
      count: number;
      stand: StandId;
    }
  | { step: 'failed'; fileName: string; message: string };

/**
 * The hosted copy first asks the access notice of the local configuration (Tobias 2026-11-15);
 * without a notice, on file:// or once it is remembered, the tool opens at once.
 */
export function App() {
  const notice = APP_CONFIG.accessNotice;
  const [gateOpen, setGateOpen] = useState(() =>
    accessGateNeeded({ notice, protocol: location.protocol, remembered: loadAccess }),
  );
  // The notice and its focused „Weiter“ are gone once confirmed: the tool takes the focus then
  const [confirmed, setConfirmed] = useState(false);
  // „Antwort für die Zukunft merken“ only where the browser can keep it (audit R3-U-12)
  const [rememberable] = useState(canRemember);

  // While the notice is open nothing of the tool runs; a file dropped on the page must not make
  // the browser leave it and open the file either
  useEffect(() => {
    if (!gateOpen) return;
    const refuse = (event: DragEvent) => event.preventDefault();
    window.addEventListener('dragover', refuse);
    window.addEventListener('drop', refuse);
    return () => {
      window.removeEventListener('dragover', refuse);
      window.removeEventListener('drop', refuse);
    };
  }, [gateOpen]);

  if (gateOpen && notice !== undefined) {
    return (
      <main className="page">
        <h1>{APP_NAME}</h1>
        <AccessGate
          notice={notice}
          canRemember={rememberable}
          onConfirm={(remember) => {
            if (remember) saveAccess(accessToken(notice));
            setConfirmed(true);
            setGateOpen(false);
          }}
        />
        <Footer />
      </main>
    );
  }
  return <Checker focusTitle={confirmed} />;
}

/** `focusTitle`: the access notice was just confirmed, so the focus starts at the title. */
function Checker({ focusTitle = false }: { focusTitle?: boolean }) {
  const [state, setState] = useState<State>({ step: 'idle' });
  // G-4: the outcome of "Ergebnis als Text kopieren", said in the status line
  const [copied, setCopied] = useState<boolean | undefined>(undefined);

  // Which state of the rules applies; not stored, every visit starts with today's (storage rule)
  const [stand, setStand] = useState<StandId>(DEFAULT_STAND);
  // The file of the result, checked again when the state is switched
  const last = useRef<{ file: File; count: number }>(undefined);

  const [pageDrag, setPageDrag] = useState(false);
  const dragEnd = useRef<ReturnType<typeof setTimeout>>(undefined);

  const check = async (file: File, count = 1, chosen: StandId = stand) => {
    last.current = { file, count };
    setCopied(undefined);
    const done = (analysis: Analysis) =>
      setState({
        step: 'done',
        analysis,
        verdict: verdictOf(analysis),
        checkedAt: new Date(),
        count,
        stand: chosen,
      });
    if (file.size > MAX_FILE_BYTES) {
      // Decided by the size alone, without reading the file into memory (audit 2026-11-14, S-04)
      done(tooLargeFile(file.name));
      return;
    }
    setState({ step: 'checking', fileName: file.name });
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      // A dropped folder or a file moved meanwhile: the browser cannot read it (audit A-03)
      done(unreadableFile(file.name));
      return;
    }
    try {
      done(await analyzeFile(file.name, bytes, loadPdfJs, chosen));
    } catch (error) {
      // Never swallow: an unexpected error is shown with its message.
      setState({
        step: 'failed',
        fileName: file.name,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const busy = state.step === 'checking';
  const result = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);

  // After „Weiter“ the focused button is gone and the focus would fall back to the page: a screen
  // reader starts at the tool's title and reads on from there (audit QU-06, as U-04)
  useEffect(() => {
    if (focusTitle) title.current?.focus();
  }, [focusTitle]);

  // Keyboard and screen-reader users land on the result; the button they used was disabled
  // during the check, so the focus would otherwise fall back to the page (audit 2026-11-14, U-04)
  useEffect(() => {
    if (document.activeElement?.closest('.stand-wahl')) return;
    if (state.step === 'done' || state.step === 'failed') {
      result.current?.querySelector<HTMLElement>('[data-testid="headline"]')?.focus();
    }
  }, [state]);

  // On paper everything counts: closed sections (positions, further rules, technical messages) are
  // opened for printing and closed again afterwards (audit Bedienung, E-02)
  useEffect(() => {
    let opened: HTMLDetailsElement[] = [];
    const beforePrint = () => {
      opened = [...document.querySelectorAll<HTMLDetailsElement>('details:not([open])')];
      for (const details of opened) details.open = true;
    };
    const afterPrint = () => {
      for (const details of opened) details.open = false;
      opened = [];
    };
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);
    return () => {
      window.removeEventListener('beforeprint', beforePrint);
      window.removeEventListener('afterprint', afterPrint);
    };
  }, []);

  // A file dropped next to the drop zone would make the browser leave the app and open the file:
  // the whole page takes it (audit 2026-11-14, U-05). The drop zone handles its own drops.
  useEffect(() => {
    // dragover repeats while a file is over the page; when it stops, the drag has left or ended,
    // and the drop zone stops inviting (audit Bedienung, A-10)
    const onDragOver = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      setPageDrag(true);
      clearTimeout(dragEnd.current);
      dragEnd.current = setTimeout(() => setPageDrag(false), 200);
    };
    const onDrop = (event: DragEvent) => {
      setPageDrag(false);
      if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      const files = event.dataTransfer.files;
      const file = files[0];
      if (file && !busy) void check(file, files.length);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  });

  return (
    <main className="page">
      <h1 ref={title} tabIndex={-1}>
        {APP_NAME}
      </h1>
      {/* G-6: what the tool shows — only before a result, the result itself says the rest */}
      {state.step !== 'done' && (
        <div className="lead">
          {/* QU-10: on a phone without "ziehen", as the drop zone's title (G-5, app.css) */}
          <p>
            <span className="title-wide">{TEXTS.introLeadText}</span>
            <span className="title-narrow">{TEXTS.introLeadTextPhone}</span>
          </p>
          <p>{TEXTS.introLead}</p>
          <ul>
            {TEXTS.introPoints.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </div>
      )}

      <StandWahl
        stand={stand}
        disabled={busy}
        onChange={(chosen) => {
          setStand(chosen);
          if (last.current) void check(last.current.file, last.current.count, chosen);
        }}
      />

      <DropZone
        onFile={(file, count) => void check(file, count)}
        disabled={busy}
        pageDrag={pageDrag}
        compact={state.step === 'done'}
      />

      {/* Always present, so screen readers announce changes; only a short sentence goes in
          (audit 2026-11-14, U-04) */}
      <p className="visually-hidden" role="status" data-testid="announce">
        {copied === undefined ? announcement(state) : copied ? TEXTS.copied : TEXTS.copyFailed}
      </p>
      {state.step === 'checking' && <p className="status">„{state.fileName}“ wird geprüft …</p>}
      <div ref={result}>
        {state.step === 'done' && (
          <>
            <p className="status">
              {fill(TEXTS.checkedFile, {
                name: state.analysis.fileName,
                ...germanMoment(state.checkedAt),
              })}
            </p>
            <p className="status" data-testid="checked-stand">
              {fill(TEXTS.checkedStand, { stand: TEXTS.standName[state.stand] })}
            </p>
            {state.count > 1 && (
              <p className="hint" data-testid="only-first">
                {fill(TEXTS.onlyFirstFile, { count: state.count })}
              </p>
            )}
            <ResultView
              analysis={state.analysis}
              verdict={state.verdict}
              notice={
                <p className="notice" data-testid="fixed-notice">
                  {noticeText(state)}
                </p>
              }
              actions={
                <div className="result-actions">
                  <button type="button" onClick={() => window.print()}>
                    {TEXTS.printResult}
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText(textOf(state)).then(setCopied)}
                  >
                    {TEXTS.copyResult}
                  </button>
                  {copied !== undefined && (
                    <span className="muted" data-testid="copy-result">
                      {copied ? TEXTS.copied : TEXTS.copyFailed}
                    </span>
                  )}
                </div>
              }
            />
          </>
        )}
        {state.step === 'failed' && (
          <div className="verdict tone-bad" data-testid="verdict">
            <h2 data-testid="headline" tabIndex={-1}>
              {TEXTS.failedHeadline}
            </h2>
            <p>{fill(TEXTS.failedWhy, { name: state.fileName })}</p>
            <p>{TEXTS.failedAgain}</p>
            {/* the message itself last and marked as English (audit QU-14, as Z-04) */}
            {state.message && (
              <p>
                <Line text={fill(TEXTS.problemMessage, { message: state.message })} />
              </p>
            )}
          </div>
        )}
      </div>

      {/* After a result the notice stands right under the result box (G-6, ResultView) */}
      {state.step !== 'done' && (
        <p className="notice" data-testid="fixed-notice">
          {noticeText(state)}
        </p>
      )}
      <Footer />
    </main>
  );
}
