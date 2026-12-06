import type { CSSProperties, ReactNode } from 'react'
import peelTab from '@/assets/final/peel-tab.svg'
import { patientName, RX, RX_WARNINGS } from '@/data/demo'
import { languageByCode } from '@/data/languages'
import type { PrintJob } from '@/flow/state'
import { DESIGN_HEIGHT, DESIGN_WIDTH, scaleOf, vialById } from './vials'
import './labels.css'

/**
 * The label is drawn once at the 16 dram size (Figma "C3 - Revision Final", 432 × 190). Other vials
 * print the same layout scaled to their label width: the outer box takes the real size, so
 * measuring it (PDF page size, rasterising) gives the printed size.
 */
function Sized({ job, className, panel, children }: { job: PrintJob; className: string; panel: '1' | '2'; children: ReactNode }) {
  const v = vialById(job.vial)
  const zoom = scaleOf(v)
  return (
    <div className={`lbl ${className}`} data-panel={panel} data-vial={v.id} style={{ width: v.width }}>
      <div className="lbl-inner" style={{ zoom, width: DESIGN_WIDTH, minHeight: DESIGN_HEIGHT } as CSSProperties}>
        {children}
      </div>
    </div>
  )
}

/**
 * Panel 1, the English front label: the prescription block on the left (pharmacy, Rx and patient,
 * prescriber and date, quantity and drug, expiry, DIN and refills, then the directions), the
 * auxiliary warnings on the right, and, with a translation underneath, the peel tab.
 */
export function Panel1({ job }: { job: PrintJob }) {
  const t = job.translation
  const strings = t ? languageByCode(t.language).label : undefined
  const chromeInEnglish = job.englishLines.includes('chrome')
  const d = job.details
  return (
    <Sized job={job} className="lbl-front" panel="1">
      <div className="lbl-body">
        <div className="lbl-rx">
          <p className="lbl-pharmacy">{`${RX.pharmacy}   ${RX.pharmacyPhone}`}</p>
          <p className="lbl-address">{RX.pharmacyAddress}</p>
          <div className="lbl-row">
            <span className="lbl-hl lbl-rxno">Rx:{job.rx}</span>
            <span className="lbl-name">{patientName(d)}</span>
          </div>
          <div className="lbl-row">
            <span className="lbl-doctor">{d.doctor}</span>
            <span className="lbl-date">{job.date}</span>
          </div>
          <div className="lbl-row is-start lbl-drugrow">
            <span>{`${d.quantity} ${job.form === 'tablet' ? 'TAB' : RX.form}`}</span>
            <b className="lbl-drug">{`${d.brand}  ${d.strength}`}</b>
          </div>
          <div className="lbl-row">
            <span className="lbl-generic">{`${d.generic} ${d.strength}`}</span>
            <span className="lbl-expiry">Expiry:{job.expiry}</span>
          </div>
          <div className="lbl-row">
            <span className="lbl-din">{`DIN:  ${RX.din}  ${RX.manufacturer}`}</span>
            <span className="lbl-hl lbl-refills">Refills: {d.refills}</span>
          </div>
          <p className="lbl-directions" data-testid="label-english-sig">{job.englishSig}</p>
        </div>
        <div className="lbl-aux" data-testid="label-warnings">
          {RX.warnings.map((w, i) => (
            <p key={w} className={i === 0 && t ? 'is-under-peel' : undefined}>{w}</p>
          ))}
        </div>
      </div>
      {t && strings && (
        <div className="lbl-peel" aria-label="Peel tab">
          <img src={peelTab} width={73.7071} height={73.7071} alt="" />
          <span>
            {!chromeInEnglish && <span lang={t.language}>{strings.peel}</span>}
            <span>Peel</span>
          </span>
        </div>
      )}
    </Sized>
  )
}

/**
 * Panel 2, the under-panel in the patient's language, revealed when panel 1 is peeled: the
 * directions, the standard English under them, then the warnings, numbered as on the front.
 */
export function Panel2({ job }: { job: PrintJob }) {
  const t = job.translation
  if (!t) return null
  const language = languageByCode(t.language)
  const strings = language.label!
  const chromeInEnglish = job.englishLines.includes('chrome')
  const dir = language.rtl ? 'rtl' : 'ltr'
  const translated = RX_WARNINGS[t.language] ?? []
  // Flagged, paused or with no verified sentence: the directions print in English; the rest stays translated.
  const directionsInEnglish = job.englishLines.includes('directions')
  return (
    <Sized job={job} className="lbl-back" panel="2">
      <div className="lbl-back-head" dir={dir}>
        <span className="lbl-back-title" lang={chromeInEnglish ? 'en' : t.language}>{chromeInEnglish ? 'Instructions' : strings.header}</span>
        <span className="lbl-back-tag" dir="ltr">{strings.tag}</span>
      </div>
      <div className="lbl-back-body">
        {directionsInEnglish ? (
          <p className="lbl-back-directions is-english" lang="en" dir="ltr" data-testid="label-translated-sig">{t.gloss}</p>
        ) : (
          <>
            <p className="lbl-back-directions" lang={t.language} dir={dir} data-testid="label-translated-sig">{t.text}</p>
            <p className="lbl-gloss">{t.gloss}</p>
          </>
        )}
        <div className="lbl-divider" />
        <ol className="lbl-back-warnings" data-testid="label-translated-warnings">
          {RX.warnings.map((english, i) => {
            // A flagged or paused warning, or one with no translation, prints in English.
            const inEnglish = job.englishLines.includes(`warning-${i + 1}`) || !translated[i]
            return (
              <li key={english} lang={inEnglish ? 'en' : t.language} dir={inEnglish ? 'ltr' : dir} className={inEnglish ? 'is-english' : undefined}>
                <span>{i + 1}.</span>
                <span>{inEnglish ? english : translated[i]}</span>
              </li>
            )
          })}
        </ol>
      </div>
    </Sized>
  )
}
