import { describe, expect, it } from 'vitest'
import { directionsPhraseId } from '@/data/audit'
import { stateAt, tourById } from '@/demo/tours'
import { detailsOf, initialState, krollSigText, reducer, type FlowState } from '@/flow/state'

const run = (state: FlowState, ...actions: Parameters<typeof reducer>[1][]): FlowState => actions.reduce(reducer, state)

describe('fill flow', () => {
  it('expands Kroll codes for the English label and keeps free text as typed', () => {
    expect(krollSigText('*1C')).toBe('TAKE 1 CAPSULE ONCE A DAY')
    expect(krollSigText('2 BID')).toBe('TAKE 2 CAPSULES TWICE A DAY')
    expect(krollSigText('2 CAP PO BID')).toBe('TAKE 2 CAPSULES TWICE A DAY')
    expect(krollSigText('1 cap qhs prn dizziness')).toBe('1 CAP QHS PRN DIZZINESS')
    expect(krollSigText('1C PO BID')).toBe('TAKE 1 CAPSULE TWICE A DAY')
    expect(krollSigText('1T PO BID')).toBe('TAKE 1 TABLET TWICE A DAY')
  })

  it('prints what was edited on screen, and the reset puts it back', () => {
    const edited = run({ ...initialState, screen: 'fill' }, { type: 'edit', changes: { lastName: 'Chen', doctor: 'Dr. Lee' } }, { type: 'print', englishOnly: true, view: 'inline' })
    expect(edited.job?.details.lastName).toBe('Chen')
    expect(edited.job?.details.doctor).toBe('Dr. Lee')
    expect(Object.keys(edited.edits)).toHaveLength(2)
    expect(detailsOf(run(edited, { type: 'resetEdits' })).lastName).toBe('Leung')
    // Typing a field back to its original value isn't an edit.
    expect(run(edited, { type: 'edit', changes: { lastName: 'Leung' } }).edits).toEqual({ doctor: 'Dr. Lee' })
  })

  it('keeps edits while stepping through a walkthrough, and drops them on restart', () => {
    const edited = run(initialState, { type: 'edit', changes: { firstName: 'May' } })
    expect(run(edited, { type: 'load', state: { ...initialState, screen: 'fill' } }).edits).toEqual({ firstName: 'May' })
    expect(run(edited, { type: 'reset' }).edits).toEqual({})
  })

  it('walks Ms. Leung from intake to a translated label', () => {
    const tour = tourById('leung')!
    const end = stateAt(tour, 5, { view: '3d' })
    expect(detailsOf(end).lastName).toBe('Leung')
    expect(detailsOf(end).firstName).toBe('Mei')
    expect(detailsOf(end).age).toBe('72 years')
    expect(detailsOf(end).city).toBe('Markham')
    expect(end.language).toBe('zh-Hans')
    expect(end.job?.englishSig).toBe('TAKE 1 CAPSULE TWICE A DAY')
    expect(end.job?.translation?.text).toBe('每日两次，每次1粒，口服')
  })

  it('swaps the dose form when the sig is for tablets', () => {
    const printed = run({ ...initialState, screen: 'fill', language: 'zh-Hans', sigInput: '1T PO BID' }, { type: 'submitSig' }, { type: 'print', englishOnly: false, view: '3d' })
    expect(printed.job?.form).toBe('tablet')
    expect(printed.job?.translation?.text).toBe('每日两次，每次1片，口服')
    expect(printed.job?.translation?.gloss).toBe('TAKE 1 TABLET BY MOUTH TWICE DAILY')
  })

  it('exact match: no pop-up, shown on Fill Rx, prints both panels', () => {
    const confirmed = run({ ...initialState, screen: 'fill' }, { type: 'submitSig' })
    expect(confirmed.dialog).toBeNull()
    expect(confirmed.confirmed).toMatchObject({ match: 'exact', text: '每天 1 次，每次 1 粒胶囊' })
    const printed = run(confirmed, { type: 'print', englishOnly: false, view: '3d' })
    expect(printed.screen).toBe('print')
    expect(printed.job?.englishSig).toBe('TAKE 1 CAPSULE ONCE A DAY')
    expect(printed.job?.translation?.gloss).toBe('TAKE 1 CAPSULE BY MOUTH ONCE DAILY')
  })

  it('closest → not this one → no standard instruction → directions in English; Ctrl+Z steps back', () => {
    let s = run({ ...initialState, screen: 'fill', sigInput: '1 CAP DAILY FOR ANEMIA' }, { type: 'submitSig' })
    expect(s.dialog?.kind).toBe('closest')
    s = run(s, { type: 'notThisOne' })
    expect(s.dialog?.kind).toBe('cannotTranslate')
    expect(run(s, { type: 'undo' }).dialog?.kind).toBe('closest')
    s = run(s, { type: 'print', englishOnly: true, view: '3d' })
    // Report p. 9: only that line prints in English; the warnings and headings stay translated.
    expect(s.job?.translation).toMatchObject({ language: 'zh-Hans', gloss: '1 CAP DAILY FOR ANEMIA' })
    expect(s.job?.englishLines).toEqual(['directions'])
    expect(s.job?.englishSig).toBe('1 CAP DAILY FOR ANEMIA')
    expect(s.audit.at(-1)!.match).toBe('directions-english')
    expect(s.receipts.at(-1)!.phraseIds).not.toContain('')
  })

  it('a closest instruction, once used, shows on Fill Rx; ✕ or Ctrl+Z brings the pop-up back', () => {
    const s = run({ ...initialState, screen: 'fill', sigInput: '1 CAP QHS PRN DIZZINESS', learned: {} }, { type: 'submitSig' })
    if (s.dialog?.kind !== 'closest') throw new Error('expected closest')
    const used = run(s, { type: 'confirm', candidate: s.dialog.candidate })
    expect(used.dialog).toBeNull()
    expect(used.confirmed?.match).toBe('closest-confirmed')
    const undone = run(used, { type: 'undo' })
    expect(undone.confirmed).toBeNull()
    expect(undone.dialog?.kind).toBe('closest')
    const exact = run({ ...initialState, screen: 'fill', sigInput: 'BID' }, { type: 'submitSig' }, { type: 'undo' })
    expect([exact.confirmed, exact.dialog]).toEqual([null, null])
  })

  it('English patients skip the pop-up', () => {
    const s = run({ ...initialState, screen: 'fill', language: 'en' }, { type: 'submitSig' })
    expect(s.dialog).toBeNull()
  })
})

describe('labels inside Kroll', () => {
  it('prints with no pop-up when the 3D view is off: the status bar says so', () => {
    const s = run({ ...initialState, screen: 'fill', language: 'pa' }, { type: 'submitSig' }, { type: 'print', englishOnly: true, view: 'inline' })
    expect(s.screen).toBe('fill')
    expect(s.preview).toBeNull()
    expect(s.printed).toBe('Rx 1000051 filled · English label printed')
    const zh = run({ ...initialState, screen: 'fill', sigInput: 'BID' }, { type: 'submitSig' }, { type: 'print', englishOnly: false, view: 'inline' })
    expect(zh.printed).toBe('Rx 1000051 filled · labels printed in English and Chinese (Simplified)')
    expect(run(zh, { type: 'setSig', sig: 'TID' }).printed).toBeNull()
    expect(s.job?.translation).toBeNull()
  })

  it('previews on request, with the translation once one is confirmed, and can hand off to 3D', () => {
    let s = run({ ...initialState, screen: 'fill' }, { type: 'previewLabels' })
    expect(s.preview).toBe('requested')
    expect(s.job?.translation).toBeNull()
    s = run(s, { type: 'closePreview' }, { type: 'submitSig' }, { type: 'previewLabels' })
    expect(s.job?.translation?.language).toBe('zh-Hans')
    s = run(s, { type: 'show3d' })
    expect(s.screen).toBe('print')
    expect(s.preview).toBeNull()
  })
})

describe('hi-fi B3: liability record and translation requests', () => {
  it('records the verified phrase and the pharmacist who confirmed the English', () => {
    const exact = run({ ...initialState, screen: 'fill' }, { type: 'setSig', sig: 'DAILY' }, { type: 'submitSig' })
    expect(exact.confirmed?.match).toBe('exact')
    const printed = run(exact, { type: 'print', englishOnly: false, view: 'inline' })
    expect(printed.job?.record).toMatchObject({ kind: 'translated', language: 'Chinese (Simplified)', trace: printed.job?.trace, version: 'v2026.11', confirmedBy: 'RPh J. Lee', receipt: 'sent' })
    expect(printed.requests).toHaveLength(3)
  })

  it('logs a request when a sig prints in English only, unless the box is unticked', () => {
    const notYet = run({ ...initialState, screen: 'fill', language: 'pa' }, { type: 'submitSig' })
    expect(notYet.dialog?.kind).toBe('notYetTranslatable')
    expect(notYet.requestTranslation).toBe(true)
    const logged = run(notYet, { type: 'print', englishOnly: true, view: 'inline' })
    expect(logged.requests.at(-1)).toMatchObject({ id: 'TR-0042', language: 'Punjabi', sig: 'Whole language', status: 'Pending' })
    expect(logged.job?.record).toEqual({ kind: 'request', id: 'TR-0042', directionsInEnglish: false })

    const skipped = run(notYet, { type: 'toggleRequest' }, { type: 'print', englishOnly: true, view: 'inline' })
    expect(skipped.requests).toHaveLength(3)
    expect(skipped.job?.record).toBeNull()
  })

  it('names the instruction when a known language has no standard instruction for it', () => {
    const cannot = run({ ...initialState, screen: 'fill', sigInput: '1 cap daily for anemia' }, { type: 'submitSig' }, { type: 'notThisOne' })
    expect(cannot.dialog?.kind).toBe('cannotTranslate')
    const logged = run(cannot, { type: 'print', englishOnly: true, view: 'inline' })
    expect(logged.requests.at(-1)).toMatchObject({ language: 'Chinese (Simplified)', sig: '1 CAP DAILY FOR ANEMIA' })
  })

  it('replays a walkthrough step exactly: the pharmacy log is the walkthrough’s, not free play’s', () => {
    const logged = run({ ...initialState, screen: 'fill', language: 'pa' }, { type: 'submitSig' }, { type: 'print', englishOnly: true, view: 'inline' })
    expect(run(logged, { type: 'load', state: initialState }).requests).toHaveLength(3)
  })
})

describe('remembered matches', () => {
  const fill: FlowState = { ...initialState, screen: 'fill', language: 'zh-Hans' }
  const closest = (s: FlowState) => {
    if (s.dialog?.kind !== 'closest') throw new Error(`expected closest, got ${s.dialog?.kind}`)
    return s.dialog.candidate
  }

  it('learns a closest match once it prints, and skips the pop-up next time (any case or spacing)', () => {
    let s = run({ ...fill, sigInput: '1 CAP DAILY FOR ANEMIA' }, { type: 'submitSig' })
    s = run(s, { type: 'confirm', candidate: closest(s) }, { type: 'print', englishOnly: false, view: 'inline' })
    const first = s.audit[s.audit.length - 1]
    expect(first.match).toBe('closest-confirmed')
    expect(s.learned['1 CAP DAILY FOR ANEMIA']?.trace).toBe(first.trace)

    const again = run({ ...s, preview: null, job: null, sigInput: '  1 cap  daily for anemia ' }, { type: 'submitSig' })
    expect(again.dialog).toBeNull()
    expect(again.confirmed?.match).toBe('remembered')
    expect(again.confirmed?.text).toBe(s.job?.translation?.text)
    expect(again.audit).toHaveLength(s.audit.length) // nothing printed yet

    const printed = run(again, { type: 'print', englishOnly: false, view: 'inline' })
    const entry = printed.audit[printed.audit.length - 1]
    expect(entry.match).toBe('remembered')
    expect(entry.rememberedFrom).toBe(first.trace)
    expect(printed.job?.record?.kind === 'translated' && printed.job.record.confirmedBy).toContain(first.trace)
  })

  it('learns nothing when the pharmacist backs out, and never stores exact matches', () => {
    let s = run({ ...fill, sigInput: '1 CAP DAILY FOR ANEMIA' }, { type: 'submitSig' })
    s = run(s, { type: 'confirm', candidate: closest(s) }, { type: 'go', screen: 'patient' })
    expect(s.learned['1 CAP DAILY FOR ANEMIA']).toBeUndefined()
    const done = run({ ...fill, sigInput: '1C PO BID' }, { type: 'submitSig' }, { type: 'print', englishOnly: false, view: 'inline' })
    expect(Object.keys(done.learned)).toEqual(Object.keys(initialState.learned))
  })

  it('reuses the seeded match from a fresh start, and "Not this one?" brings the pop-up back', () => {
    const s = run({ ...fill, sigInput: '1 CAP QHS PRN DIZZINESS' }, { type: 'submitSig' })
    expect(s.dialog).toBeNull()
    expect(s.confirmed?.sig.code).toBe('QHS PRN')
    expect(s.audit.some((e) => e.trace === s.confirmed?.learned?.trace && e.match === 'closest-confirmed')).toBe(true)
    const forgot = run(s, { type: 'forgetMatch' })
    expect(forgot.confirmed).toBeNull()
    expect(forgot.dialog?.kind).toBe('closest')
    expect(forgot.learned['1 CAP QHS PRN DIZZINESS']).toBeUndefined()
  })

  it('a paused sentence still stops a remembered match', () => {
    const s = run({ ...fill, sigInput: '1 CAP QHS PRN DIZZINESS', paused: [directionsPhraseId('QHS PRN', 'zh-Hans')] }, { type: 'submitSig' })
    expect(s.dialog?.kind).toBe('paused')
    expect(s.confirmed).toBeNull()
  })
})
