import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import loadConfig from 'postcss-load-config'
import { expect, it } from 'vitest'

// pages often set html { font-size: 62.5% }, which would shrink rem sizes in the popup
it('sizes the popup in pixels so the page root font size cannot scale it', async () => {
  const file = resolve('src/contentScript/popup.css')
  const { plugins } = await loadConfig({}, resolve('.'))
  // Vite names the file as the content script imports it
  const { css } = await postcss(plugins).process(readFileSync(file, 'utf8'), {
    from: `${file}?inline`,
  })

  expect(css).not.toMatch(/\d\s*rem\b/)
  expect(css).toMatch(/\.w-80\s*{\s*width:\s*320px/)
  expect(css).toMatch(/\.text-sm\s*{\s*font-size:\s*14px/)
})

it('keeps rem in the app pages, which own their root font size', async () => {
  const from = resolve('src/index.css')
  const { plugins } = await loadConfig({}, resolve('.'))
  const { css } = await postcss(plugins).process(readFileSync(from, 'utf8'), { from })
  expect(css).toMatch(/\d\s*rem\b/)
})
