import { provider } from '@/data/demoProvider'
import { languageByCode } from '@/data/languages'
import { fillDose, forForm } from '@/data/phrasebook'
import type { Candidate, LanguageCode } from '@/data/types'
import { DButton, Dialog as KDialog, DialogRow, PrintIcon } from '@/kroll/primitives'
import type { Action, Dialog } from './state'

interface Props {
  dialog: Dialog
  /** Where printing goes: the 3D print view, or straight to the printer inside Kroll. */
  printView: '3d' | 'inline'
  language: LanguageCode
  sigEntered: string
  /** The English-only pop-ups' request box. */
  requestTranslation: boolean
  dispatch: (action: Action) => void
}

/** Who answers for what (hi-fi B3, the liability split): on the Verified badge, not as a paragraph. */
export const RESPONSIBILITY = 'You confirm the English matches the prescription. The translation comes from the verified phrase library.'

export function VerifiedBadge() {
  return <span className="k-badge is-ok" title={RESPONSIBILITY} data-testid="responsibility-note">Verified</span>
}

function Translation({ text, language, size }: { text: string; language: LanguageCode; size: number }) {
  const lang = languageByCode(language)
  return (
    <span className="k-translation" lang={language} dir={lang.rtl ? 'rtl' : 'ltr'} style={{ fontSize: size, textAlign: lang.rtl ? 'right' : 'left' }}>
      {text}
    </span>
  )
}

function InstructionEntered({ sig }: { sig: string }) {
  return (
    <DialogRow label="Instruction entered">
      <div className="k-dfield">
        <span className="k-strong">{sig}</span>
      </div>
    </DialogRow>
  )
}

function RequestBox({ label, checked, dispatch }: { label: string; checked: boolean; dispatch: (action: Action) => void }) {
  return (
    <label className="k-check" title="Sent through Kroll’s existing support channel.">
      <input type="checkbox" checked={checked} onChange={() => dispatch({ type: 'toggleRequest' })} data-testid="request-translation" />
      <span>{label}</span>
    </label>
  )
}

/**
 * The translation pop-ups. An exact match opens none: it shows on Fill Rx and prints with the
 * translation. Footers: Back to Rx on the left, then the alternative, then the primary action.
 */
export function TranslatedSigDialog({ dialog, printView, language, sigEntered, requestTranslation, dispatch }: Props) {
  const lang = languageByCode(language)
  const close = (): void => dispatch({ type: 'closeDialog' })
  const back = <DButton onClick={close} testId="btn-back" className="k-dbtn-back">← Back to Rx</DButton>
  const render = (c: Candidate): string => provider.render(c.sig, lang, c.dose, c.form) ?? ''
  const english = (c: Candidate): string => fillDose(forForm(c.sig.english, c.form ?? 'capsule'), c.dose)
  const printEnglish = (): void => dispatch({ type: 'print', englishOnly: true, view: printView })

  switch (dialog.kind) {
    case 'closest': {
      const c = dialog.candidate
      return (
        <KDialog title={`Closest standard instruction — ${lang.name}`} onClose={close} width={600} testId="dialog-closest"
          footer={<>
            {back}
            <span style={{ flex: 1 }} />
            <DButton danger onClick={() => dispatch({ type: 'notThisOne' })} testId="btn-not-this-one">✗ Not this one</DButton>
            <DButton primary onClick={() => dispatch({ type: 'confirm', candidate: c })} testId="btn-use-sig">✓ Use this instruction</DButton>
          </>}>
          <InstructionEntered sig={sigEntered} />
          <DialogRow label="Closest standard instruction">
            <div className="k-dfield">
              <span>{english(c)}</span>
              <span className="k-match is-muted">{Math.round(c.confidence * 100)}%</span>
            </div>
          </DialogRow>
          <DialogRow label={lang.name}>
            <div className="k-dfield"><Translation text={render(c)} language={language} size={15} /><VerifiedBadge /></div>
          </DialogRow>
          <span className="k-dnote">Not an exact match. Use it only if it gives the same directions as the prescription.</span>
        </KDialog>
      )
    }
    case 'cannotTranslate':
      return (
        <KDialog title={`No standard instruction — ${lang.name}`} onClose={close} width={520} testId="dialog-cannot"
          footer={<>{back}<span style={{ flex: 1 }} /><DButton primary onClick={printEnglish} testId="btn-print-english"><PrintIcon />Print with directions in English</DButton></>}>
          <InstructionEntered sig={sigEntered} />
          <span className="k-dnote">The directions print in English. Warnings still print in {lang.name}.</span>
          <RequestBox label={`Request a ${lang.name} translation of this instruction`} checked={requestTranslation} dispatch={dispatch} />
        </KDialog>
      )
    case 'paused': {
      const c = dialog.candidate
      return (
        <KDialog title={`Paused — ${lang.name}`} onClose={close} width={560} testId="dialog-paused"
          footer={<>{back}<span style={{ flex: 1 }} /><DButton primary onClick={printEnglish} testId="btn-print-english"><PrintIcon />Print with directions in English</DButton></>}>
          <DialogRow label="Standard instruction">
            <div className="k-dfield">
              <span>{english(c)}</span>
              <span className="k-badge is-warn">Paused</span>
            </div>
          </DialogRow>
          <span className="k-alert" role="alert">Paused by TELUS while translators re-check it. Directions print in English.</span>
        </KDialog>
      )
    }
    case 'notYetTranslatable':
      return (
        <KDialog title={`${lang.name} — not available yet`} onClose={close} width={480} testId="dialog-not-yet"
          footer={<>{back}<span style={{ flex: 1 }} /><DButton primary onClick={printEnglish} testId="btn-print-english"><PrintIcon />Print English label</DButton></>}>
          <span className="k-alert" role="alert">{lang.name} isn’t available yet. The label prints in English.</span>
          <RequestBox label={`Log that this patient needs ${lang.name} labels`} checked={requestTranslation} dispatch={dispatch} />
        </KDialog>
      )
  }
}
