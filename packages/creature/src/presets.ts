import { CreatureDocument, type CreatureInput } from './schema'

export interface ColorPreset {
  id: string
  name: string
  base: string
  deep: string
}

/** Candy Jelly palette (draft D1). Names are shown in the Thai UI. */
export const COLOR_PRESETS: readonly ColorPreset[] = [
  { id: 'blue', name: 'ฟ้าคราม', base: '#62bdff', deep: '#1a3a9c' },
  { id: 'pink', name: 'ชมพูลูกอม', base: '#ff92cb', deep: '#922873' },
  { id: 'mint', name: 'มิ้นต์', base: '#72f0c9', deep: '#0f6f62' },
  { id: 'violet', name: 'ม่วง', base: '#bda4ff', deep: '#462a9a' },
  { id: 'peach', name: 'พีช', base: '#ffb67c', deep: '#a3402a' },
]

export function presetById(id: string): ColorPreset {
  return COLOR_PRESETS.find((p) => p.id === id) ?? COLOR_PRESETS[0]!
}

/** A complete, valid jellyfish document with default proportions. */
export function defaultJellyfish(
  seed: number,
  color: ColorPreset,
  clarity = 0.7,
): CreatureDocument {
  const input: CreatureInput = {
    schema: 'fishbox.creature',
    version: 1,
    id: `jelly-${seed}`,
    name: color.name,
    archetype: 'jellyfish',
    seed,
    parts: [
      { id: 'bell', type: 'bell', material: 'body' },
      { id: 'gonads', type: 'gonads', parent: 'bell', material: 'organs' },
      { id: 'arms', type: 'oralArms', parent: 'bell', material: 'arms' },
      { id: 'tentacles', type: 'tentacles', parent: 'bell', material: 'tentacles' },
    ],
    materials: {
      body: { base: color.base, deep: color.deep, clarity },
      organs: { base: color.base, deep: color.base, clarity },
      arms: { base: color.base, deep: color.deep, clarity },
      tentacles: { base: color.base, deep: color.deep, clarity },
    },
  }
  return CreatureDocument.parse(input)
}
