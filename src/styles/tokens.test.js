import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// vitest blanks CSS imports, so read the file itself
const css = readFileSync('src/styles/tokens.css', 'utf8')

// WCAG 2 contrast for the colors Dicto draws text with, in both themes
const [light, dark] = css
  .split('@media')
  .map((block) =>
    Object.fromEntries(
      [...block.matchAll(/--([\w-]+):\s*(\d+) (\d+) (\d+);/g)].map(([, name, ...rgb]) => [
        name,
        rgb.map(Number),
      ]),
    ),
  )

const luminance = (rgb) =>
  rgb
    .map((c) => c / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0)

const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// a tinted chip background such as bg-hard/15 drawn over the surface
const tint = (color, alpha, base) => color.map((c, i) => c * alpha + base[i] * (1 - alpha))

describe.each([
  ['light', light],
  ['dark', dark],
])('%s theme', (_, t) => {
  it.each(['ink', 'muted', 'accent', 'again', 'hard', 'good', 'easy'])(
    '%s text is readable on the surface',
    (name) => {
      expect(contrast(t[name], t.surface)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(t[name], t['surface-2'])).toBeGreaterThanOrEqual(4.5)
    },
  )

  it.each(['hard', 'good'])('%s chips are readable', (name) => {
    expect(contrast(t[name], tint(t[name], 0.15, t.surface))).toBeGreaterThanOrEqual(4.5)
  })

  it('accent chips and buttons are readable', () => {
    expect(contrast(t.accent, t['accent-soft'])).toBeGreaterThanOrEqual(4.5)
    expect(contrast(t.surface, t.accent)).toBeGreaterThanOrEqual(4.5)
  })
})
