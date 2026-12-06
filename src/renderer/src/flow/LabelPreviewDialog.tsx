import { useState } from 'react'
import { Panel1, Panel2 } from '@/labels/LabelPanels'
import { saveLabelPdf } from '@/labels/savePdf'
import { DButton, Dialog as KDialog, PrintIcon } from '@/kroll/primitives'
import type { PrintJob } from './state'

interface Props {
  job: PrintJob
  onClose: () => void
  /** Report a translation issue on this label before it prints (PRD 1). */
  onReport: () => void
  onPrint: () => void
}

/**
 * The labels before printing (Labels F2, Ctrl+L), Kroll's "Preview Label Printing Action". After
 * printing there is no pop-up: the labels print and the status bar says so, as in Kroll today.
 */
export function LabelPreviewDialog({ job, onClose, onReport, onPrint }: Props) {
  const [saved, setSaved] = useState<string | null>(null)
  return (
    <KDialog
      title={`Label Preview — Rx:${job.rx}`}
      onClose={onClose}
      width={920}
      testId="label-preview"
      footer={
        <>
          {job.translation && <DButton onClick={onReport} testId="btn-preview-report">Report a translation issue</DButton>}
          <span style={{ flex: 1 }} />
          {saved && <span className="k-hint k-saved">Saved to {saved}</span>}
          <DButton onClick={() => void saveLabelPdf(job).then((p) => p && setSaved(p))} testId="btn-preview-pdf">Save label PDF</DButton>
          <DButton onClick={onClose} testId="btn-preview-close">Close</DButton>
          <DButton primary onClick={onPrint} testId="btn-preview-print"><PrintIcon />Print labels</DButton>
        </>
      }
    >
      <div className="k-preview-panels">
        <figure>
          <figcaption>Panel 1 — front</figcaption>
          <div className="k-preview-frame"><Panel1 job={job} /></div>
        </figure>
        {job.translation && (
          <figure>
            <figcaption>Panel 2 — under the peel</figcaption>
            <div className="k-preview-frame"><Panel2 job={job} /></div>
          </figure>
        )}
      </div>
    </KDialog>
  )
}
