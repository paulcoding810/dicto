import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import DictoPopup from './DictoPopup'

const translation = { trans: 'tình cờ', orig: 'serendipity', src: 'en' }
const day = 864e5
let root

function render(props) {
  root = createRoot(document.body.appendChild(document.createElement('div')))
  act(() => root.render(<DictoPopup {...translation} translation={translation} {...props} />))
}

async function clickButton(label) {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent === label)
  await act(async () => button.click())
}

beforeEach(() => {
  chrome.runtime.sendMessage.mockImplementation((message, callback) =>
    callback({ success: true, saved: { isNew: true, due: Date.now() + day } }),
  )
})

afterEach(() => {
  act(() => root.unmount())
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

it('shows the language pair and when a new word will first be reviewed', () => {
  render({ text: 'serendipity', target: 'vi', saved: { isNew: true, due: Date.now() + day } })
  expect(document.body.textContent).toContain('en → vi')
  expect(document.body.textContent).toContain('Saved · first review in 1d')
})

it('removes a newly saved word on Undo and can save it again', async () => {
  render({ text: 'serendipity', saved: { isNew: true, due: Date.now() + day } })

  await clickButton('Undo')
  expect(chrome.runtime.sendMessage).toHaveBeenLastCalledWith(
    { type: 'unsave', text: 'serendipity' },
    expect.any(Function),
  )
  expect(document.body.textContent).toContain('Not saved')

  await clickButton('Save')
  expect(chrome.runtime.sendMessage).toHaveBeenLastCalledWith(
    { type: 'save', text: 'serendipity', translation },
    expect.any(Function),
  )
  expect(document.body.textContent).toContain('Saved · first review in')
})

it('does not offer Undo for a word that was already saved', () => {
  render({ text: 'serendipity', saved: { isNew: false, due: Date.now() + 3 * day } })
  expect(document.body.textContent).toContain('In your words · review in 3d')
  expect(document.body.textContent).not.toContain('Undo')
})
