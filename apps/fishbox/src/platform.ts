/**
 * Thin bridge to the desktop shell. In a normal browser (dev preview, Playwright QA) every call
 * falls back to a web equivalent so the same frontend runs in both.
 */
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { OverlaySettings } from '@fishbox/behavior'

export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

export interface HitCircle {
  x: number
  y: number
  r: number
}

const STORAGE_KEY = 'fishbox.settings'

export async function loadSettings(): Promise<unknown> {
  try {
    const raw = isDesktop
      ? await invoke<string | null>('load_settings')
      : localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch (err) {
    console.error('loading settings failed; using defaults', err)
    return null
  }
}

export async function storeSettings(settings: OverlaySettings): Promise<void> {
  const json = JSON.stringify(settings)
  try {
    if (isDesktop) await invoke('store_settings', { json })
    else localStorage.setItem(STORAGE_KEY, json)
  } catch (err) {
    console.error('saving settings failed', err)
  }
}

/** Tell the shell where creatures are; elsewhere clicks pass through to the desktop. */
export function setHitShapes(shapes: HitCircle[]): void {
  if (!isDesktop) return
  invoke('set_hit_shapes', { shapes }).catch((err) => console.error('set_hit_shapes failed', err))
}

export function syncMenu(settings: OverlaySettings): void {
  if (!isDesktop) return
  invoke('sync_menu_state', { settings }).catch((err) =>
    console.error('sync_menu_state failed', err),
  )
}

export function quitNow(): void {
  if (isDesktop) void invoke('quit_now')
}

/** Cursor position in CSS px. On desktop it arrives from the shell even while clicks pass through. */
export function onCursor(cb: (x: number, y: number) => void, onLeave: () => void): void {
  if (isDesktop) {
    void listen<{ x: number; y: number }>('cursor', (e) => cb(e.payload.x, e.payload.y))
    return
  }
  addEventListener('pointermove', (e) => cb(e.clientX, e.clientY))
  document.documentElement.addEventListener('pointerleave', onLeave)
}

export function onTray(cb: (id: string) => void): void {
  if (isDesktop) void listen<string>('tray', (e) => cb(e.payload))
}

/** Height in CSS px between the taskbar's top edge and the bottom of the overlay window. */
export async function taskbarInset(): Promise<number> {
  if (!isDesktop) return 0
  try {
    const layout = await invoke<{ height: number; groundY: number }>('get_desktop_layout')
    return Math.max(0, layout.height - layout.groundY)
  } catch (err) {
    console.error('get_desktop_layout failed', err)
    return 0
  }
}
