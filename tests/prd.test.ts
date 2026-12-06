import { describe, expect, it } from 'vitest'
import { callbackList, fingerprint, severityOf, verifyEntry } from '@/data/audit'
import { initialState, reducer, type FlowState } from '@/flow/state'

type A = Parameters<typeof reducer>[1]
const run = (state: FlowState, ...actions: A[]): FlowState => actions.reduce(reducer, state)
const fill = { ...initialState, screen: 'fill' as const }

/** Ms. Leung, 1C PO BID: an exact match, so no pop-up; printed in Chinese. */
function printBid(state: FlowState = fill): FlowState {
  const s = run(state, { type: 'setSig', sig: '1C PO BID' }, { type: 'submitSig' })
  if (s.confirmed?.match !== 'exact') throw new Error(`expected an exact match, got ${s.dialog?.kind}`)
  return run(s, { type: 'print', englishOnly: false, view: 'inline' })
}

describe('PRD 2: audit log', () => {
  it('logs every print once, with a trace code, lines, and a receipt that carries no patient data', () => {
    const s = printBid()
    const entry = s.audit.at(-1)!
    expect(s.audit).toHaveLength(initialState.audit.length + 1)
    expect(entry.trace).toMatch(/^[2-9A-Z]{3}-[2-9A-Z]{3}$/)
    expect(entry.trace).not.toContain('1000051')
    // Figma C3: warnings are English stickers, so the label translates only the directions and its headings.
    expect(entry.lines.map((l) => l.key)).toEqual(['directions', 'warning-1', 'warning-2', 'warning-3', 'warning-4', 'warning-5', 'chrome'])
    expect(entry.lines[1].phraseId).toBe('ZH-WARN-01-001')
    expect(entry.lines[0].phraseId).toBe('ZH-BID-001')
    expect(entry.fill).toBe(3)
    const receipt = s.receipts.at(-1)!
    expect(receipt).toMatchObject({ trace: entry.trace, status: 'sent', fingerprint: entry.fingerprint })
    expect(JSON.stringify(receipt)).not.toMatch(/Leung|1000051|1C PO BID/)
  })

  it('fingerprints the whole entry: any edit changes it, and verification catches it', () => {
    const s = printBid()
    const entry = s.audit.at(-1)!
    const receipt = s.receipts.at(-1)
    expect(verifyEntry(entry, receipt)).toBe(true)
    expect(fingerprint({ ...entry, sigTyped: '2C PO BID' })).not.toBe(entry.fingerprint)
    expect(verifyEntry({ ...entry, lines: entry.lines.slice(1) }, receipt)).toBe(false)
  })

  it('queues receipts offline and sends them when the connection returns', () => {
    const offline = printBid(run(fill, { type: 'setOnline', online: false }))
    expect(offline.receipts.at(-1)!.status).toBe('queued')
    expect(offline.job?.record).toMatchObject({ receipt: 'queued' })
    expect(run(offline, { type: 'setOnline', online: true }).receipts.at(-1)!.status).toBe('sent')
  })

  it('finds every print of a prescription by Rx number, including earlier fills', () => {
    const s = run(printBid(), { type: 'openRxHistory', rx: '1000051' })
    expect(s.audit.filter((e) => e.rx === s.rxHistory!.rx)).toHaveLength(3)
    const verified = run(s, { type: 'rxHistory', changes: { selected: 'P7C-9KD', view: 'entry' } }, { type: 'verifyEntry' })
    expect(verified.rxHistory!.verified).toBe(true)
  })
})

describe('PRD 1: reporting', () => {
  it('computes severity from the issue type', () => {
    expect(severityOf('meaning')).toBe(1)
    expect(severityOf('missing')).toBe(1)
    expect(severityOf('unreadable')).toBe(2)
    expect(severityOf('unclear')).toBe(2)
    expect(severityOf('formatting')).toBe(3)
    expect(severityOf('wrongPhrase')).toBeNull()
  })

  it('before printing: flagged headings print in English, the directions stay translated', () => {
    const s = run(fill, { type: 'setSig', sig: '1C PO BID' }, { type: 'submitSig' })
    const previewed = run(s, { type: 'previewLabels' }, { type: 'startReport', origin: 'preview' })
    const done = run(
      previewed,
      { type: 'report', changes: { lines: ['chrome'], type: 'unclear', noticedBy: 'technician' } },
      { type: 'submitReport' },
    )
    expect(done.reports.at(-1)).toMatchObject({ severity: 2, beforePrint: true })
    expect(done.paused).toEqual([])
    const printed = run(done, { type: 'printFlagged', englishOnly: false, view: 'inline' })
    expect(printed.job?.translation).not.toBeNull()
    expect(printed.job?.englishLines).toEqual(['chrome'])
    expect(printed.audit.at(-1)!.linesInEnglish).toEqual(['chrome'])
  })

  it('before printing: flagged directions print in English, the warnings stay translated, and TELUS pauses the sentence', () => {
    const s = run(fill, { type: 'setSig', sig: '1C PO BID' }, { type: 'submitSig' })
    const reported = run(
      s,
      { type: 'previewLabels' },
      { type: 'startReport', origin: 'preview' },
      { type: 'report', changes: { lines: ['directions'], type: 'meaning', noticedBy: 'technician' } },
      { type: 'submitReport' },
    )
    // Report p. 9: staff report it, TELUS pauses it everywhere, then the translators re-check it.
    expect(reported.paused).toEqual(['ZH-BID-001'])
    expect(reported.reports.at(-1)!.timeline.map((t) => t.status)).toEqual(['received', 'paused'])
    const done = run(reported, { type: 'printFlagged', englishOnly: false, view: 'inline' })
    expect(done.job?.translation?.language).toBe('zh-Hans')
    expect(done.job?.englishLines).toContain('directions')
    expect(done.job?.englishLines).not.toContain('warning-1')
    expect(run(reported, { type: 'printFlagged', englishOnly: true, view: 'inline' }).job?.translation).toBeNull()
  })

  it('checked lines print in English; every line checked prints English only', () => {
    const s = run(fill, { type: 'setSig', sig: '1C PO BID' }, { type: 'submitSig' }, { type: 'previewLabels' }, { type: 'startReport', origin: 'preview' })
    const two = run(
      s,
      { type: 'report', changes: { lines: ['warning-1', 'chrome'], type: 'unclear', noticedBy: 'technician' } },
      { type: 'submitReport' },
    )
    expect(two.reports.at(-1)).toMatchObject({ lines: ['warning-1', 'chrome'], phraseIds: ['ZH-WARN-01-001', 'ZH-CHROME-001'] })
    expect(run(two, { type: 'printFlagged', englishOnly: false, view: 'inline' }).job?.englishLines).toEqual(['warning-1', 'chrome'])
    const all = ['directions', 'warning-1', 'warning-2', 'warning-3', 'warning-4', 'warning-5', 'chrome']
    const done = run(
      s,
      { type: 'report', changes: { lines: all, type: 'unreadable', noticedBy: 'technician' } },
      { type: 'submitReport' },
      { type: 'printFlagged', englishOnly: false, view: 'inline' },
    )
    expect(done.job?.translation).toBeNull()
  })

  it('a phone call days later: a severity 1 report pauses the sentence, and the reprint is a new entry', () => {
    const s = run(
      fill,
      { type: 'startReport', origin: 'lookup' },
      { type: 'report', changes: { rx: '1000048', trace: 'W3R-6TB' } },
      { type: 'reportStep', step: 'line' },
      { type: 'report', changes: { lines: ['directions'], type: 'missing', noticedBy: 'caregiver', taken: 'yes' } },
      { type: 'submitReport' },
    )
    expect(s.reports.at(-1)).toMatchObject({ severity: 1, taken: 'yes', phraseIds: ['ZH-DAILY-CF-001'] })
    expect(s.reports.at(-1)!.timeline.map((t) => t.status)).toEqual(['received', 'paused'])
    expect(s.paused).toEqual(['ZH-DAILY-CF-001'])
    expect(s.notice).toBeNull()
    expect(s.report?.step).toBe('done')
    expect(callbackList(s.audit, 'ZH-DAILY-CF-001').map((e) => e.trace)).toEqual(['W3R-6TB'])
    const reprinted = run(s, { type: 'reprint', trace: 'W3R-6TB', englishOnly: false, view: 'inline' })
    const entry = reprinted.audit.at(-1)!
    expect(entry.corrects).toBe('W3R-6TB')
    expect(reprinted.job?.translation).not.toBeNull()
    expect(entry.linesInEnglish).toContain('directions')
    expect(run(s, { type: 'reprint', trace: 'W3R-6TB', englishOnly: true, view: 'inline' }).job?.translation).toBeNull()
    expect(reprinted.audit.find((e) => e.trace === 'W3R-6TB')!.linesInEnglish).toEqual([])
  })

  it('a paused headings phrase prints in English automatically on every later label', () => {
    const paused = { ...fill, paused: ['ZH-CHROME-001'] }
    expect(printBid(paused).job?.englishLines).toEqual(['chrome'])
  })

  it('wrong English phrase picked is a pharmacy error and pauses nothing', () => {
    const s = run(
      fill,
      { type: 'startReport', origin: 'history', trace: 'P7C-9KD' },
      { type: 'report', changes: { lines: ['directions'], type: 'wrongPhrase', noticedBy: 'pharmacist', taken: 'no' } },
      { type: 'submitReport' },
    )
    expect(s.reports.at(-1)!.severity).toBeNull()
    expect(s.reports.at(-1)!.timeline.map((t) => t.status)).toEqual(['received', 'noChange'])
    expect(s.paused).toEqual([])
  })

  it('less serious reports pause nothing', () => {
    const s = run(
      fill,
      { type: 'startReport', origin: 'history', trace: 'P7C-9KD' },
      { type: 'report', changes: { lines: ['directions'], type: 'unclear', noticedBy: 'pharmacist', taken: 'no' } },
      { type: 'submitReport' },
    )
    expect(s.reports.at(-1)!.severity).toBe(2)
    expect(s.paused).toEqual([])
  })

  it('TELUS pauses a reported sentence: the directions print in English here until the fix ships', () => {
    const s = run(fill, { type: 'simulateExternalReport' })
    expect(s.notice).toMatchObject({ kind: 'paused', elsewhere: true })
    const again = run(s, { type: 'closeNotice' }, { type: 'setSig', sig: '1C PO BID' }, { type: 'submitSig' })
    expect(again.dialog?.kind).toBe('paused')
    const printed = run(again, { type: 'print', englishOnly: true, view: 'inline' })
    expect(printed.job?.englishLines).toEqual(['directions'])
    expect(printed.job?.translation?.language).toBe('zh-Hans')
    expect(printed.audit.at(-1)!.match).toBe('directions-english')
    const fixed = run(again, { type: 'closeDialog' }, { type: 'simulateFix' })
    expect(fixed.libraryVersion).toBe('v2026.12')
    expect(fixed.reports.at(-1)!.timeline.at(-1)!.status).toBe('fixed')
    expect(run(fixed, { type: 'closeNotice' }, { type: 'submitSig' }).confirmed?.match).toBe('exact')
  })
})

describe('Figma C3 revision final: one label, scaled per vial', () => {
  it('suggests a vial from the quantity and form, and the pharmacist can pick another', async () => {
    const { suggestVial, vialById } = await import('@/labels/vials')
    expect(suggestVial('30', 'capsule')).toBe('16')
    expect(suggestVial('30', 'tablet')).toBe('13')
    expect(suggestVial('90', 'capsule')).toBe('40')
    expect(suggestVial('', 'capsule')).toBe('16')
    const { inchesOf, scaleOf } = await import('@/labels/vials')
    expect(vialById('16')).toMatchObject({ width: 432 })
    expect(scaleOf(vialById('16'))).toBe(1)
    expect(inchesOf(vialById('16'))).toBe('3″ × 1.32″')
    expect(scaleOf(vialById('6'))).toBeCloseTo(2 / 3)
    const s = printBid()
    expect(s.job?.vial).toBe('16')
    const picked = run(fill, { type: 'setVial', vial: '30' }, { type: 'setSig', sig: '1C PO BID' }, { type: 'previewLabels' })
    expect(picked.job?.vial).toBe('30')
    expect(run(picked, { type: 'setVial', vial: '6' }).job?.vial).toBe('6')
  })

  it('lists each numbered warning as its own line, translated where the team has wording', async () => {
    const { labelLines } = await import('@/data/audit')
    const base = { sigCode: 'BID', text: '每日两次', gloss: 'TAKE 1 CAPSULE BY MOUTH TWICE DAILY' }
    const zh = labelLines({ ...base, language: 'zh-Hans' })
    expect(zh.filter((l) => l.kind === 'warning')).toHaveLength(5)
    expect(zh.find((l) => l.key === 'warning-3')).toMatchObject({ text: '本药可能使尿液或粪便变色。', english: 'May cause discoloration of the urine or feces.' })
    expect(zh.at(-1)).toMatchObject({ key: 'chrome', text: '用药说明 · 撕开' })
  })
})
