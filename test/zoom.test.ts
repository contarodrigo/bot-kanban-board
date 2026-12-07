// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { boardZoom, stepZoom } from '../src/core/merge'
import { preferenceKeys } from '../src/core/startup-preferences'

afterEach(() => {
  document.body.replaceChildren()
  document.documentElement.style.removeProperty('--board-zoom')
  vi.unstubAllGlobals()
})

describe('board zoom', () => {
  it('clamps to 70–150 in steps of 10 with 100 by default', () => {
    expect([boardZoom(), boardZoom('x'), boardZoom(42), boardZoom(500), boardZoom(114)]).toEqual([
      100, 100, 70, 150, 110,
    ])
    expect([stepZoom(140, 1), stepZoom(150, 1), stepZoom(80, -1), stepZoom(70, -1)]).toEqual([150, 150, 70, 70])
  })

  it('zooms in and out from Settings › Display, stops at the limits, resets and persists', async () => {
    const store = new Map<string, unknown>([[preferenceKeys(false).merge, { zoom: 140 }]])
    vi.stubGlobal('orca', {
      storage: {
        get: async (key: string) => store.get(key) ?? null,
        set: async (key: string, value: unknown) => void store.set(key, JSON.parse(JSON.stringify(value))),
      },
      plugin: { request: vi.fn() },
    })
    vi.resetModules()
    const { readMergeSettings, settings, applyZoom } = await import('../editor/settings')
    const loaded = await readMergeSettings(false)
    expect(loaded.prefs.zoom).toBe(140)
    applyZoom(loaded.prefs.zoom)
    expect(document.documentElement.style.getPropertyValue('--board-zoom')).toBe('1.4')

    const gear = settings(loaded.prefs, loaded.save, () => [])
    document.body.append(gear)
    gear.click()
    const control = (label: string) => document.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!
    const shown = () => document.querySelector('.zoomv')!.textContent
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
    expect(document.querySelector('.settings')!.textContent).toContain('Zoom')
    expect(shown()).toBe('140%')

    control('Zoom in').click()
    expect(shown()).toBe('150%')
    expect(control('Zoom in').disabled).toBe(true)
    control('Zoom in').click()
    expect(shown()).toBe('150%')
    expect(document.documentElement.style.getPropertyValue('--board-zoom')).toBe('1.5')

    for (let i = 0; i < 10; i++) control('Zoom out').click()
    expect(shown()).toBe('70%')
    expect(control('Zoom out').disabled).toBe(true)
    expect(document.documentElement.style.getPropertyValue('--board-zoom')).toBe('0.7')
    await flush()
    expect(store.get(preferenceKeys(false).merge)).toMatchObject({ zoom: 70 })

    control('Reset zoom').click()
    expect(shown()).toBe('100%')
    expect(control('Reset zoom').disabled).toBe(true)
    control('Zoom out').click()
    await flush()
    const reopened = await readMergeSettings(false)
    expect(reopened.prefs.zoom).toBe(90)
  })
})
