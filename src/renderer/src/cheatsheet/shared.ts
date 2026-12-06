import { provider } from '@/data/demoProvider'
import { languageByCode } from '@/data/languages'
import { fillDose, KROLL_EXPANSIONS, PHRASEBOOK } from '@/data/phrasebook'
import type { LanguageCode, TranslationResult, VerifiedSig } from '@/data/types'

/** The demo patient's language; free-text examples run in it. */
export const DEMO_LANGUAGE: LanguageCode = 'zh-Hans'
/** Launch languages, in the order the sheet shows them. */
export const LAUNCH: LanguageCode[] = ['zh-Hans', 'hi']

export type Outcome = TranslationResult['kind'] | 'paused' | 'remembered'
export type Tone = 'ok' | 'near' | 'guide' | 'stop'

/** Each translation outcome, in the order a pharmacist can meet them. */
export const OUTCOMES: { kind: Outcome; label: string; frame: string; tone: Tone; meaning: string; via?: string }[] = [
  { kind: 'exact', label: 'Exact match', frame: 'Fill Rx', tone: 'ok', meaning: 'A verified sentence for the sig code. No pop-up: Fill Rx shows it, and F12 prints both labels.' },
  { kind: 'closest', label: 'Closest standard instruction', frame: 'B7', tone: 'near', meaning: 'Free text close to a standard instruction. Use it only if it gives the same directions. Ctrl+Z undoes it.' },
  { kind: 'cannotTranslate', label: 'No standard instruction', frame: 'B10', tone: 'stop', meaning: 'Nothing standard fits. The directions print in English, the warnings stay translated, and a translation request is logged.', via: 'Closest → Not this one' },
  { kind: 'notYetTranslatable', label: 'Not yet translatable', frame: 'B4t', tone: 'stop', meaning: 'The patient’s language has no verified sentences yet.' },
  { kind: 'remembered', label: 'Matched before', frame: 'Fill Rx', tone: 'ok', meaning: 'Free text this pharmacy matched and printed before. No pop-up: it shows on Fill Rx, and F12 prints.' },
  { kind: 'paused', label: 'Paused', frame: 'E6', tone: 'stop', meaning: 'TELUS paused the sentence after a report while its translators re-check it. The directions print in English until the fix ships.', via: 'Simulate → Another pharmacy reports a sentence, then 1C PO BID' },
]

/** Kroll offers one closest instruction, never a list; with none close enough, there's no standard instruction. */
export const outcome = (kind: Outcome) => {
  const shown = kind === 'candidates' ? 'closest' : kind === 'noVerified' ? 'cannotTranslate' : kind
  return OUTCOMES.find((o) => o.kind === shown)!
}

/** Codes grouped by what they mean, so lists scan by intent rather than alphabet. */
export const GROUPS: { title: string; codes: string[] }[] = [
  { title: 'Times a day', codes: ['DAILY', 'BID', 'TID', 'QID'] },
  { title: 'Time of day', codes: ['QAM', 'QPM', 'QHS'] },
  { title: 'Every few hours', codes: ['Q4H', 'Q6H', 'Q8H', 'Q12H', 'Q4-6H PRN'] },
  { title: 'As needed', codes: ['PRN', 'DAILY PRN', 'QHS PRN', 'QHS PRN SLP'] },
  { title: 'With meals', codes: ['AC', 'PC', 'CF', 'DAILY CF', 'BID CF'] },
]

/** Every code in its group, with whatever isn't grouped above under Other. */
export function groupedCodes(): { title: string; sigs: VerifiedSig[] }[] {
  const byCode = new Map(PHRASEBOOK.map((s) => [s.code, s]))
  const grouped = new Set(GROUPS.flatMap((g) => g.codes))
  const all = [...GROUPS, { title: 'Other', codes: PHRASEBOOK.map((s) => s.code).filter((c) => !grouped.has(c)) }]
  return all.map((g) => ({ title: g.title, sigs: g.codes.map((c) => byCode.get(c)).filter((s): s is VerifiedSig => !!s) }))
}

export const sentence = (sig: VerifiedSig, language: LanguageCode, dose = '1', form: 'capsule' | 'tablet' = 'capsule'): string =>
  provider.render(sig, languageByCode(language), dose, form) ?? '—'
export const english = (sig: VerifiedSig): string => fillDose(KROLL_EXPANSIONS[sig.code] ?? sig.english.toUpperCase(), '1')
export const sigByCode = (code: string): VerifiedSig | undefined => PHRASEBOOK.find((s) => s.code === code)
