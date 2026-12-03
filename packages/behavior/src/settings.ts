/** FIshbox overlay settings, saved as JSON in the app data folder. */
export interface OverlaySettings {
  version: 1
  count: number
  /** 'mix' or a colour preset id */
  color: string
  /** 0 = candy-solid … 1 = very clear */
  clarity: number
  paused: boolean
  hideOnFullscreen: boolean
}

export const COUNT_CHOICES = [1, 3, 5, 8, 10] as const
export const CLARITY_CHOICES = [0.2, 0.5, 0.7, 0.9] as const

export const DEFAULT_SETTINGS: OverlaySettings = {
  version: 1,
  count: 5,
  color: 'mix',
  clarity: 0.7,
  paused: false,
  hideOnFullscreen: true,
}

/**
 * Accept anything (a corrupted or older file) and return valid settings; unknown or broken
 * fields fall back to defaults.
 */
export function normalizeSettings(raw: unknown, colorIds: readonly string[]): OverlaySettings {
  const s: Record<string, unknown> =
    typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const num = (v: unknown, min: number, max: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
  const color =
    typeof s.color === 'string' && (s.color === 'mix' || colorIds.includes(s.color))
      ? s.color
      : 'mix'
  return {
    version: 1,
    count: Math.round(num(s.count, 1, 10, DEFAULT_SETTINGS.count)),
    color,
    clarity: num(s.clarity, 0, 1, DEFAULT_SETTINGS.clarity),
    paused: typeof s.paused === 'boolean' ? s.paused : DEFAULT_SETTINGS.paused,
    hideOnFullscreen:
      typeof s.hideOnFullscreen === 'boolean'
        ? s.hideOnFullscreen
        : DEFAULT_SETTINGS.hideOnFullscreen,
  }
}

/** Parse a tray menu command id like "count-8", "color-mint", "clarity-50", "pause". */
export type TrayCommand =
  | { kind: 'count'; value: number }
  | { kind: 'color'; value: string }
  | { kind: 'clarity'; value: number }
  | { kind: 'pause'; value: boolean }
  | { kind: 'fshide'; value: boolean }
  | { kind: 'quit' }

export function parseTrayCommand(id: string): TrayCommand | null {
  const [head, arg] = id.split(/-(.*)/s, 2) as [string, string | undefined]
  switch (head) {
    case 'count': {
      const n = Number(arg)
      return (COUNT_CHOICES as readonly number[]).includes(n) ? { kind: 'count', value: n } : null
    }
    case 'color':
      return arg ? { kind: 'color', value: arg } : null
    case 'clarity': {
      const n = Number(arg) / 100
      return (CLARITY_CHOICES as readonly number[]).includes(n)
        ? { kind: 'clarity', value: n }
        : null
    }
    case 'pause':
      return arg === 'on' || arg === 'off' ? { kind: 'pause', value: arg === 'on' } : null
    case 'fshide':
      return arg === 'on' || arg === 'off' ? { kind: 'fshide', value: arg === 'on' } : null
    case 'quit':
      return arg === undefined ? { kind: 'quit' } : null
    default:
      return null
  }
}
