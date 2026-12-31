import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Lookup from './Lookup'

const result = { sentences: [{ trans: 'bến cảng', orig: 'harbour' }], src: 'en' }
let root

async function render(search) {
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(<Lookup search={search} />))
}
const text = () => document.body.textContent

beforeEach(() => {
  chrome.runtime.sendMessage.mockImplementation((message, callback) =>
    callback(
      message.type === 'translate'
        ? {
            success: true,
            result,
            target: 'vi',
            saved: { isNew: true, reviewed: false, due: Date.now() + 864e5 },
          }
        : { success: true },
    ),
  )
})

afterEach(() => {
  act(() => root.unmount())
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

it('translates and saves the text the menu sent, with the page it came from', async () => {
  await render('?text=harbour&title=A%20PDF&url=https%3A%2F%2Fexample.com%2Fa.pdf')

  expect(chrome.runtime.sendMessage.mock.calls[0][0]).toEqual({
    type: 'translate',
    text: 'harbour',
    shouldSave: true,
    context: { sentence: null, title: 'A PDF', url: 'https://example.com/a.pdf' },
  })
  expect(text()).toContain('bến cảng')
  expect(text()).toContain('Saved')
})

it('does not save a whole sentence sent from the menu', async () => {
  const sentence = 'Although the government insisted the reforms were necessary, critics disagreed.'
  await render(`?text=${encodeURIComponent(sentence)}`)
  expect(chrome.runtime.sendMessage.mock.calls[0][0]).toMatchObject({ shouldSave: false })
})

it('explains a failure and retries', async () => {
  chrome.runtime.sendMessage.mockImplementationOnce((message, callback) =>
    callback({ success: false, reason: 'offline' }),
  )
  await render('?text=harbour')
  expect(text()).toContain("You're offline")

  await act(async () =>
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Retry').click(),
  )
  expect(text()).toContain('bến cảng')
})

it('closes with Esc, as its close button says', async () => {
  const close = vi.spyOn(window, 'close').mockImplementation(() => {})
  await render('?text=harbour')
  await act(async () =>
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  )
  expect(close).toHaveBeenCalled()
})
