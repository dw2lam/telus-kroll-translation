import type { DoseForm } from '@/data/phrasebook'

export type VialId = '6' | '13' | '16' | '20' | '30' | '40'

/** Label stock prints at 144 px to the inch, the Figma labels' scale. */
export const PX_PER_INCH = 144

/**
 * The revised final label (Figma "C3 - Revision Final") is drawn once, for the 16 dram vial, at
 * 432 × 190. Other vials print the same layout scaled to their label width.
 */
export const DESIGN_WIDTH = 432
export const DESIGN_HEIGHT = 190

/** One vial size and the label width it takes. */
export interface Vial {
  id: VialId
  name: string
  /** Approximate capacity. */
  ml: string
  /** Label width in px at 144 to the inch. */
  width: number
}

export const VIALS: Vial[] = [
  { id: '6', name: '6 dram', ml: '~22 mL', width: 288 },
  { id: '13', name: '13 dram', ml: '~48 mL', width: 360 },
  { id: '16', name: '16 dram', ml: '~59 mL', width: 432 },
  { id: '20', name: '20 dram', ml: '~74 mL', width: 504 },
  { id: '30', name: '30 dram', ml: '~110 mL', width: 576 },
  { id: '40', name: '40–60 dram', ml: '~148–220 mL', width: 576 },
]

/** How much the 16 dram design is scaled for this vial. */
export const scaleOf = (v: Vial): number => v.width / DESIGN_WIDTH

/** The label stock in inches, e.g. `3″ × 1.32″`. */
export function inchesOf(v: Vial): string {
  const fmt = (px: number): string => String(Math.round((px / PX_PER_INCH) * 100) / 100)
  return `${fmt(v.width)}″ × ${fmt(DESIGN_HEIGHT * scaleOf(v))}″`
}

export const vialById = (id: VialId | undefined): Vial => VIALS.find((v) => v.id === id) ?? VIALS[2]

/**
 * The vial Kroll suggests for a quantity, following the low-fidelity size notes: capsules take
 * more room than tablets. The pharmacist can always pick another size.
 */
export function suggestVial(quantity: string, form: DoseForm): VialId {
  const n = Number.parseInt(quantity, 10)
  if (!Number.isFinite(n) || n <= 0) return '16'
  const steps: [number, VialId][] =
    form === 'tablet'
      ? [[12, '6'], [30, '13'], [60, '20'], [90, '30']]
      : [[8, '6'], [30, '16'], [45, '20'], [60, '30']]
  return steps.find(([max]) => n <= max)?.[1] ?? '40'
}
