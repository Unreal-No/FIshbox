import { z } from 'zod'

/**
 * Creature document v1 (see docs/MASTER_SPEC.md §4).
 * Numbers outside their range are clamped; unknown keys are rejected.
 * Only the jellyfish archetype is implemented; manta and frill fish are planned (M3).
 */

const ranged = (min: number, max: number, fallback: number) =>
  z
    .number()
    .finite()
    .transform((v) => Math.min(max, Math.max(min, v)))
    .default(fallback)

const intRanged = (min: number, max: number, fallback: number) =>
  z
    .number()
    .finite()
    .transform((v) => Math.round(Math.min(max, Math.max(min, v))))
    .default(fallback)

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color must be #rrggbb')

const partBase = {
  id: z.string().min(1).max(64),
  parent: z.string().min(1).max(64).nullable().default(null),
  material: z.string().min(1).max(64),
  visible: z.boolean().default(true),
  locked: z.boolean().default(false),
}

export const BellPart = z
  .object({
    ...partBase,
    type: z.literal('bell'),
    params: z
      .object({
        radius: ranged(0.4, 2, 1),
        /** height as a fraction of radius */
        height: ranged(0.4, 1.2, 0.82),
        canals: intRanged(0, 16, 8),
        flare: ranged(0, 0.2, 0.08),
      })
      .strict()
      .default({}),
  })
  .strict()

export const TentaclesPart = z
  .object({
    ...partBase,
    type: z.literal('tentacles'),
    params: z
      .object({
        count: intRanged(0, 32, 14),
        length: ranged(1, 6, 4),
        thickness: ranged(0.005, 0.06, 0.045),
      })
      .strict()
      .default({}),
  })
  .strict()

export const OralArmsPart = z
  .object({
    ...partBase,
    type: z.literal('oralArms'),
    params: z
      .object({
        count: intRanged(0, 8, 4),
        length: ranged(0.5, 4, 2.4),
        width: ranged(0.03, 0.3, 0.15),
        frill: ranged(0, 1, 0.6),
      })
      .strict()
      .default({}),
  })
  .strict()

export const GonadsPart = z
  .object({
    ...partBase,
    type: z.literal('gonads'),
    params: z
      .object({
        count: intRanged(0, 6, 4),
        size: ranged(0.05, 0.4, 0.2),
      })
      .strict()
      .default({}),
  })
  .strict()

export const Part = z.discriminatedUnion('type', [
  BellPart,
  TentaclesPart,
  OralArmsPart,
  GonadsPart,
])

export const Material = z
  .object({
    base: hex,
    deep: hex,
    clarity: ranged(0, 1, 0.7),
  })
  .strict()

export const Motion = z
  .object({
    pulsePeriod: ranged(1, 4, 2.2),
    pulseStrength: ranged(0.1, 0.5, 0.36),
    waveAmp: ranged(0, 0.4, 0.24),
    tiltMax: ranged(0.1, 1, 0.45),
  })
  .strict()

export const STYLES = ['candy-jelly'] as const
export const PLANNED_STYLES = ['glass-jelly', 'vinyl-toy', 'glow-frill'] as const

export const CreatureDocument = z
  .object({
    schema: z.literal('fishbox.creature'),
    version: z.literal(1),
    id: z.string().min(1).max(64),
    name: z.string().max(80).default(''),
    archetype: z.literal('jellyfish'),
    seed: z.number().int().nonnegative(),
    style: z.enum(STYLES).default('candy-jelly'),
    parts: z.array(Part).max(64),
    materials: z.record(z.string().min(1).max(64), Material),
    motion: Motion.default({}),
  })
  .strict()
  .superRefine((doc, ctx) => {
    const ids = new Set<string>()
    for (const [i, part] of doc.parts.entries()) {
      if (ids.has(part.id))
        ctx.addIssue({ code: 'custom', path: ['parts', i, 'id'], message: 'duplicate part id' })
      ids.add(part.id)
      if (!(part.material in doc.materials))
        ctx.addIssue({
          code: 'custom',
          path: ['parts', i, 'material'],
          message: `unknown material "${part.material}"`,
        })
    }
    for (const [i, part] of doc.parts.entries()) {
      if (part.parent !== null && !ids.has(part.parent))
        ctx.addIssue({
          code: 'custom',
          path: ['parts', i, 'parent'],
          message: `unknown parent "${part.parent}"`,
        })
    }
    if (doc.parts.filter((p) => p.type === 'bell').length !== 1)
      ctx.addIssue({
        code: 'custom',
        path: ['parts'],
        message: 'a jellyfish needs exactly one bell',
      })
  })

export type CreatureDocument = z.output<typeof CreatureDocument>
export type CreatureInput = z.input<typeof CreatureDocument>
export type Part = z.output<typeof Part>
export type Material = z.output<typeof Material>
export type Motion = z.output<typeof Motion>

export type ParseResult = { ok: true; doc: CreatureDocument } | { ok: false; errors: string[] }

/** Validate untrusted JSON (files, AI output). Never throws. */
export function parseCreature(input: unknown): ParseResult {
  const result = CreatureDocument.safeParse(input)
  if (result.success) return { ok: true, doc: result.data }
  return {
    ok: false,
    errors: result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
  }
}

export function partOf<T extends Part['type']>(
  doc: CreatureDocument,
  type: T,
): Extract<Part, { type: T }> | undefined {
  return doc.parts.find((p): p is Extract<Part, { type: T }> => p.type === type)
}
