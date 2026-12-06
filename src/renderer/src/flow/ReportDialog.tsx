import { useState } from 'react'
import { ISSUE_TYPES, NOTICED_BY, SEVERITY_TEXT, severityOf, type Taken } from '@/data/audit'
import { languageByCode } from '@/data/languages'
import { DButton, Dialog as KDialog, DialogRow, PrintIcon } from '@/kroll/primitives'
import { outcomeOf, shortTime } from './RxHistoryDialog'
import { type Action, allLinesChecked, type FlowState, reportLines } from './state'

const TAKEN: { id: Taken; label: string }[] = [
  { id: 'yes', label: 'Yes' },
  { id: 'no', label: 'No' },
  { id: 'unknown', label: 'Unknown' },
]

const STATUS_TEXT = { received: 'Received by TELUS', paused: 'Paused by TELUS for every pharmacy · translators re-checking', fixed: 'Fixed in a Kroll update', noChange: 'No change to the library' } as const

/**
 * PRD 1: report a translation issue. From the preview before printing, a printed label, the Rx
 * history, or a phone call (Rx number lookup). The pharmacist checks lines by their English, never a
 * phrase ID; severity is computed from the issue type, never chosen.
 */
export function ReportDialog({ state, printView, dispatch }: { state: FlowState; printView: '3d' | 'inline'; dispatch: (a: Action) => void }) {
  const r = state.report!
  const set = (changes: Partial<typeof r>): void => dispatch({ type: 'report', changes })
  const close = (): void => dispatch({ type: 'closeReport' })
  const [lookupRx, setLookupRx] = useState(r.rx)
  const entry = r.trace ? state.audit.find((e) => e.trace === r.trace) : undefined
  const language = languageByCode(entry?.language ?? state.job?.translation?.language ?? state.language)
  const lines = reportLines(state)
  const beforePrint = r.trace === null

  if (r.step === 'lookup') {
    const prints = state.audit.filter((e) => e.rx === r.rx && e.lines.length > 0).sort((a, b) => b.printedAt.localeCompare(a.printedAt))
    return (
      <KDialog title="Report a translation issue" onClose={close} width={640} testId="dialog-report"
        footer={<>
          <DButton onClick={close} testId="btn-report-cancel">Cancel</DButton>
          <DButton primary onClick={() => r.trace && dispatch({ type: 'reportStep', step: 'line' })} testId="btn-report-next">Next</DButton>
        </>}>
        <form className="k-dialog-row" onSubmit={(e) => { e.preventDefault(); set({ rx: lookupRx.trim(), trace: null }) }}>
          <span className="k-dlabel">Rx number</span>
          <input className="k-input" placeholder="Rx number from the label" value={lookupRx} onChange={(e) => setLookupRx(e.target.value)} data-testid="report-rx" autoFocus />
          <DButton onClick={() => set({ rx: lookupRx.trim(), trace: null })} testId="btn-report-find">Find</DButton>
        </form>
        {prints.length === 0 ? (
          <span className="k-dnote">No translated prints for Rx {r.rx}.</span>
        ) : (
          <table className="k-table is-selectable">
            <thead>
              <tr>{['Fill', 'Printed', 'Patient', 'Language', 'Library', 'Outcome'].map((c) => <th key={c}>{c}</th>)}</tr>
            </thead>
            <tbody>
              {prints.map((e) => (
                <tr key={e.trace} className={e.trace === r.trace ? 'is-selected' : ''} onClick={() => set({ trace: e.trace })} data-testid={`report-print-${e.trace}`}>
                  <td>{e.fill}</td>
                  <td>{shortTime(e.printedAt)}</td>
                  <td>{e.patient}</td>
                  <td>{languageByCode(e.language).name}</td>
                  <td>{e.libraryVersion}</td>
                  <td>{outcomeOf(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </KDialog>
    )
  }

  if (r.step === 'line') {
    const all = allLinesChecked(lines, r.lines)
    const toggle = (key: string): void => set({ lines: r.lines.includes(key) ? r.lines.filter((k) => k !== key) : [...r.lines, key] })
    return (
      <KDialog title={beforePrint ? 'Report a translation issue — which lines?' : `Report a translation issue — Rx ${r.rx}, ${entry ? shortTime(entry.printedAt) : ''}`} onClose={close} width={720} testId="dialog-report"
        footer={<>
          {r.origin === 'lookup' && <DButton onClick={() => dispatch({ type: 'reportStep', step: 'lookup' })} testId="btn-report-back" className="k-dbtn-back">← Back</DButton>}
          <span style={{ flex: 1 }} />
          <DButton onClick={close} testId="btn-report-cancel">Cancel</DButton>
          <DButton primary disabled={r.lines.length === 0} onClick={() => r.lines.length && dispatch({ type: 'reportStep', step: 'form' })} testId="btn-report-next">Next</DButton>
        </>}>
        <div className="k-lines" role="group" aria-label="Lines">
          {lines.map((l) => (
            <LineCheck key={l.key} id={l.key} checked={r.lines.includes(l.key)} onToggle={() => toggle(l.key)} english={l.english} text={l.text} lang={language.code} rtl={language.rtl} />
          ))}
          <LineCheck id="all" checked={all} onToggle={() => set({ lines: all ? [] : lines.map((l) => l.key) })} english="All lines" className="k-line-all" />
        </div>
      </KDialog>
    )
  }

  if (r.step === 'form') {
    const severity = r.type ? severityOf(r.type) : undefined
    const ready = r.type && r.noticedBy && (beforePrint || r.taken)
    return (
      <KDialog title="Report a translation issue — what’s wrong?" onClose={close} width={640} testId="dialog-report"
        footer={<>
          <DButton onClick={() => dispatch({ type: 'reportStep', step: 'line' })} testId="btn-report-back" className="k-dbtn-back">← Back</DButton>
          <span style={{ flex: 1 }} />
          <DButton onClick={close} testId="btn-report-cancel">Cancel</DButton>
          <DButton primary disabled={!ready} onClick={() => ready && dispatch({ type: 'submitReport' })} testId="btn-report-submit">✓ Submit report</DButton>
        </>}>
        <span className="k-hint" data-testid="report-lines-picked">{allLinesChecked(lines, r.lines) ? 'All lines' : lines.filter((l) => r.lines.includes(l.key)).map((l) => l.english).join(' · ')}</span>
        <fieldset className="k-fieldset">
          <legend>Issue</legend>
          {ISSUE_TYPES.map((t) => (
            <label key={t.id} className="k-check" data-testid={`issue-${t.id}`}>
              <input type="radio" name="issue" checked={r.type === t.id} onChange={() => set({ type: t.id })} />
              <span><b>{t.label}</b>{t.id === 'wrongPhrase' && <> <span className="k-hint">{t.detail}</span></>}</span>
            </label>
          ))}
        </fieldset>
        <div className="k-form-cols">
          <fieldset className="k-fieldset">
            <legend>Who noticed it</legend>
            {NOTICED_BY.map((n) => (
              <label key={n.id} className="k-check" data-testid={`noticed-${n.id}`}>
                <input type="radio" name="noticed" checked={r.noticedBy === n.id} onChange={() => set({ noticedBy: n.id })} />
                <span>{n.label}</span>
              </label>
            ))}
          </fieldset>
          {!beforePrint && (
            <fieldset className="k-fieldset">
              <legend>Medication taken since?</legend>
              {TAKEN.map((t) => (
                <label key={t.id} className="k-check" data-testid={`taken-${t.id}`}>
                  <input type="radio" name="taken" checked={r.taken === t.id} onChange={() => set({ taken: t.id })} />
                  <span>{t.label}</span>
                </label>
              ))}
            </fieldset>
          )}
        </div>
        <label className="k-note">
          <span>Note (optional)</span>
          <textarea value={r.note} onChange={(e) => set({ note: e.target.value })} rows={2} placeholder="No patient details" data-testid="report-note" />
        </label>
        {r.type && (
          <div className={'k-severity is-s' + (severity ?? 0)} data-testid="report-severity">
            {severity ? (
              <>
                <b>{SEVERITY_TEXT[severity].title}</b>
                <span>{SEVERITY_TEXT[severity].response}</span>
              </>
            ) : (
              <>
                <b>Pharmacy error · no change to the library</b>
                <span>Logged as a usability signal. The phrase isn’t paused, because the translation itself is right.</span>
              </>
            )}
          </div>
        )}
      </KDialog>
    )
  }

  // Done: report number, status, and what to do now.
  const report = state.reports.find((x) => x.id === r.reportId)!
  // Every line checked: English only. Otherwise the checked lines print in English and the rest
  // stays translated (report p. 9).
  const wholeLabel = allLinesChecked(lines, r.lines)
  const directions = r.lines.length === 1 && r.lines[0] === 'directions'
  const one = r.lines.length === 1
  const job = r.trace ? state.jobs[r.trace] : state.job
  const patient = job?.details
  const contact = report.taken === 'yes'
  const aims = report.taken === 'yes' || report.severity === 1
  return (
    <KDialog title={`Report ${report.id} submitted`} onClose={close} width={640} testId="dialog-report-done"
      footer={<>
        {/* One primary action, last: English only for the whole label, otherwise the flagged line in English. */}
        <DButton onClick={close} testId="btn-report-close">{beforePrint || r.trace ? 'Close' : '✓ Done'}</DButton>
        {beforePrint ? (
          wholeLabel ? (
            <DButton primary onClick={() => dispatch({ type: 'printFlagged', englishOnly: true, view: printView })} testId="btn-print-english-only"><PrintIcon />Print English only</DButton>
          ) : (
            <>
              <DButton onClick={() => dispatch({ type: 'printFlagged', englishOnly: true, view: printView })} testId="btn-print-english-only"><PrintIcon />Print English only</DButton>
              <DButton primary onClick={() => dispatch({ type: 'printFlagged', englishOnly: false, view: printView })} testId="btn-print-flagged"><PrintIcon />{directions ? 'Print with directions in English' : one ? 'Print with this line in English' : 'Print with these lines in English'}</DButton>
            </>
          )
        ) : (
          r.trace &&
          (wholeLabel ? (
            <DButton primary onClick={() => dispatch({ type: 'reprint', trace: r.trace!, englishOnly: true, view: printView })} testId="btn-reprint-english"><PrintIcon />English-only reprint</DButton>
          ) : (
            <>
              <DButton onClick={() => dispatch({ type: 'reprint', trace: r.trace!, englishOnly: true, view: printView })} testId="btn-reprint-english"><PrintIcon />English-only reprint</DButton>
              <DButton primary onClick={() => dispatch({ type: 'reprint', trace: r.trace!, englishOnly: false, view: printView })} testId="btn-reprint-corrected"><PrintIcon />Corrected reprint</DButton>
            </>
          ))
        )}
      </>}>
      <div className={'k-severity is-s' + (report.severity ?? 0)}>
        <b>{report.severity ? SEVERITY_TEXT[report.severity].title : 'Pharmacy error · no change to the library'}</b>
        <span>{report.severity ? SEVERITY_TEXT[report.severity].response : 'Logged as a usability signal; the phrase stays in use.'}</span>
      </div>
      <ol className="k-timeline" data-testid="report-timeline">
        {report.timeline.map((t) => (
          <li key={t.status}>
            <b>{STATUS_TEXT[t.status]}</b> <span className="k-hint">{shortTime(t.at)}</span>
          </li>
        ))}
        {!report.timeline.some((t) => t.status === 'fixed' || t.status === 'noChange') && <li className="is-pending">Both TELUS translators re-check it within one business day. Kroll updates this when the fix ships.</li>}
      </ol>
      {beforePrint && (
        <span className="k-dnote" data-testid="report-print-note">
          {wholeLabel
            ? 'Every line was flagged, so it prints in English only.'
            : directions
              ? 'The directions print in English; the warnings and headings stay translated.'
              : 'The flagged lines print in English; the rest stays translated.'}
        </span>
      )}
      {!beforePrint && (
        <span className="k-dnote">
          {wholeLabel
            ? 'Every line was flagged, so a reprint is English only.'
            : 'A corrected reprint prints the flagged lines in English and keeps the rest translated. It is a new log entry.'}
        </span>
      )}
      {contact && patient && (
        <div className="k-callout" data-testid="report-contact">
          <b>Contact the patient</b>
          <span>
            The medication was taken since this label printed. Call {patient.salutation} {patient.lastName} ({patient.phoneLabel}: {patient.phone}) to check the dose taken and explain the correction.
          </span>
        </div>
      )}
      {aims && (
        <div className="k-callout is-warning" data-testid="report-aims">
          <b>Incident reporting</b>
          <span>This may be a medication incident. The pharmacy must report it to the College of Pharmacists through AIMS. Kroll doesn’t file it for you.</span>
        </div>
      )}
    </KDialog>
  )
}

function LineCheck({ id, checked, onToggle, english, text, lang, rtl, className }: { id: string; checked: boolean; onToggle: () => void; english: string; text?: string; lang?: string; rtl?: boolean; className?: string }) {
  return (
    <label className={'k-choice k-line' + (checked ? ' is-selected' : '') + (className ? ` ${className}` : '')} data-testid={`line-${id}`}>
      <input type="checkbox" checked={checked} onChange={onToggle} />
      <span className="k-en">{english}</span>
      {text && <span className="k-tr" lang={lang} dir={rtl ? 'rtl' : 'ltr'}>{text}</span>}
    </label>
  )
}
