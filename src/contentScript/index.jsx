import { createRoot } from 'react-dom/client'
import { bindConsoleTag } from '../utils/console'
import { languageFor } from '../data/languages'
import { pageSource, sentenceAround } from '../utils/context'
import { cleanSelection, looksLikeSentence } from '../utils/text'
import { parseResult } from '../utils/translate'
import DictoPopup from './DictoPopup'
import { t } from '../i18n'
import { failureMessage } from './messages'
import { translateOnDevice } from './onDevice'
import popupStyles from './popup.css?inline'

bindConsoleTag('[dicto]')

const popups = []

// inputs that hold readable text; password and other types are never translated
const textInputTypes = new Set(['text', 'search', 'url', 'email'])

// returns the selected text and where it sits on screen, or null
function readSelection() {
  const field = document.activeElement
  if (field instanceof HTMLInputElement && !textInputTypes.has(field.type)) return null
  // page selections don't include text inside form fields in every browser
  if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
    const { value, selectionStart: start, selectionEnd: end } = field
    const text = value.slice(start, end)
    if (text.trim())
      return {
        text,
        rect: field.getBoundingClientRect(),
        around: { value, start, end },
        element: field,
      }
  }

  const selection = window.getSelection()
  const anchorNode = selection?.anchorNode
  if (!anchorNode || selection.rangeCount === 0) return null
  const rect =
    anchorNode.nodeType !== Node.TEXT_NODE
      ? anchorNode.getBoundingClientRect()
      : selection.getRangeAt(0).getBoundingClientRect()
  const range = selection.getRangeAt(0)
  const element =
    range.startContainer.nodeType === Node.TEXT_NODE
      ? range.startContainer.parentElement
      : range.startContainer
  return { text: selection.toString(), rect, around: textAround(range), element }
}

// the language the page declares nearest the selection, such as a post marked lang="de"
function declaredLanguage(element) {
  const marked = element?.closest?.('[lang]:not([lang=""])')
  return marked?.lang || document.documentElement.lang || undefined
}

const blocks =
  'p, li, td, th, dd, dt, blockquote, h1, h2, h3, h4, h5, h6, figcaption, pre, div, body'

// the text of the block holding a page selection, with the selection's offsets in it
function textAround(range) {
  const start = range.startContainer
  const block = (start.nodeType === Node.TEXT_NODE ? start.parentElement : start)?.closest(blocks)
  if (!block) return null
  const before = document.createRange()
  before.setStart(block, 0)
  before.setEnd(range.startContainer, range.startOffset)
  const offset = before.toString().length
  return { value: block.textContent, start: offset, end: offset + range.toString().length }
}

// where the word was met; nothing for lookups inside Dicto's own pages
function contextOf(around) {
  if (location.href.startsWith(chrome.runtime.getURL(''))) return null
  return {
    sentence: around ? sentenceAround(around.value, around.start, around.end) : null,
    ...pageSource(location, document.title),
  }
}

const doubleShiftDelay = 400
let lastShiftTime = 0

const popupMargin = 8

// capture Esc before page handlers (like the tutorial) so it only closes the popup
window.addEventListener(
  'keydown',
  (event) => {
    if (event.key !== 'Escape' || popups.length === 0) return
    event.stopPropagation()
    lastShiftTime = 0
    removeAllPopups()
  },
  true,
)

// focus moves into the popup after a keyboard lookup, unless the reader is typing
function startLookup(selected, shouldSave, { focus = false } = {}) {
  const selectedText = cleanSelection(selected.text)
  if (!selectedText) {
    console.warn('No text selected for translation.')
    return
  }
  const { rect } = selected

  // store the anchor in page coordinates so later placements survive scrolling
  const popup = showPopup(
    {
      top: rect.top + window.scrollY,
      bottom: rect.bottom + window.scrollY,
      left: rect.left + window.scrollX,
    },
    { focus },
  )
  requestTranslation(popup, {
    type: 'translate',
    text: selectedText,
    // sentences are looked up to be understood; the popup still offers Save
    shouldSave: shouldSave && !looksLikeSentence(selectedText),
    context: contextOf(selected.around),
    pageLanguage: declaredLanguage(selected.element),
  })
}

// the right-click menu asks the frame holding the selection to show its popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type !== 'show') return false
  const selected = readSelection()
  const matches = selected && cleanSelection(selected.text) === message.text
  // if the selection is gone, show the popup at the top of the window
  const corner = new DOMRect(16, 8, 0, 0)
  startLookup(matches ? selected : { text: message.text, rect: corner, around: null }, true)
  sendResponse({ shown: true })
  return false
})

// on double shift, send current selected text to background script
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Shift') {
    lastShiftTime = 0
    return
  }
  if (event.repeat) return

  const now = Date.now()
  if (now - lastShiftTime > doubleShiftDelay) {
    lastShiftTime = now
    return
  }
  lastShiftTime = 0

  const selected = readSelection()
  if (!selected) return
  // Save unless Ctrl/Cmd/Opt is pressed
  const typing = selected.element?.closest?.('input, textarea, [contenteditable]')
  startLookup(selected, !event.ctrlKey && !event.metaKey && !event.altKey, { focus: !typing })
})

// add click event to hide all popups when clicking outside
document.addEventListener('click', (event) => {
  if (popups.length > 0 && !popups.some(({ element }) => element.contains(event.target))) {
    removeAllPopups()
  }
})

function send(message) {
  return new Promise((resolve) => chrome.runtime.sendMessage(message, resolve))
}

// when Google fails, try the browser's own translator before showing the error
async function translateWithoutGoogle(popup, message, response, download = false) {
  const { targetLanguage } = await chrome.storage.local.get(['targetLanguage'])
  const target = targetLanguage || languageFor(navigator.language)
  const result = await translateOnDevice(message.text, target, {
    download,
    language: message.pageLanguage,
  })
  if (!result || result === 'download') {
    popup.render({
      text: message.text,
      error: download ? t('errorNoDeviceLanguage') : failureMessage(response?.reason),
      onRetry: () => requestTranslation(popup, message),
      // the click is what lets the browser download a language model
      onTranslateOnDevice:
        result === 'download'
          ? () => {
              popup.render({ loading: true, text: message.text })
              translateWithoutGoogle(popup, message, response, true)
            }
          : undefined,
      // offline, the word can wait until lookups work again
      onSaveLater:
        message.shouldSave && response?.reason === 'offline'
          ? async () => {
              await send({ type: 'saveLater', text: message.text, context: message.context })
              popup.render({ text: message.text, notice: t('savedForLater') })
            }
          : undefined,
    })
    return
  }
  const saved = message.shouldSave
    ? ((
        await send({
          type: 'save',
          text: message.text,
          translation: result,
          context: message.context,
        })
      )?.saved ?? null)
    : null
  popup.render({
    ...result,
    translation: result,
    text: message.text,
    context: message.context,
    target,
    saved,
  })
}

function requestTranslation(popup, message) {
  popup.render({ loading: true, text: message.text })
  try {
    chrome.runtime.sendMessage(message, (response) => {
      if (response && response.success) {
        const translation = parseResult(response.result)
        popup.render({
          ...translation,
          translation,
          text: message.text,
          context: message.context,
          target: response.target,
          saved: response.saved,
        })
      } else {
        console.error('Failed to send translation request:', response)
        translateWithoutGoogle(popup, message, response)
      }
    })
  } catch (error) {
    console.error('Failed to send translation request:', error)
    popup.render({ text: message.text, error: t('errorUpdated') })
  }
}

function removeAllPopups() {
  popups.splice(0).forEach(({ element, root, observer, returnTo }) => {
    // focus that was in the popup goes back to where the reader was
    if (document.activeElement === element) returnTo?.focus?.({ preventScroll: true })
    observer.disconnect()
    root.unmount()
    element.remove()
  })
}

// keep the popup inside the viewport, flipping above the selection when there is no room below
function placePopup(element, anchor) {
  const { scrollX, scrollY } = window
  // clientWidth/Height leave out scrollbars, unlike innerWidth/Height
  const viewportWidth = document.documentElement.clientWidth || window.innerWidth
  const viewportHeight = document.documentElement.clientHeight || window.innerHeight
  const { width, height } = element.getBoundingClientRect()
  const maxLeft = viewportWidth - width - popupMargin
  const left = Math.max(popupMargin, Math.min(anchor.left - scrollX, maxLeft))

  const below = anchor.bottom - scrollY + popupMargin
  const above = anchor.top - scrollY - height - popupMargin
  const top = below + height > viewportHeight && above >= 0 ? above : below

  element.style.left = `${left + scrollX}px`
  element.style.top = `${top + scrollY}px`
}

function showPopup(anchor, { focus = false } = {}) {
  removeAllPopups()
  const returnTo = document.activeElement

  const rootElement = document.createElement('div')
  rootElement.className = 'dicto-container'
  Object.assign(rootElement.style, {
    maxWidth: '320px',
    zIndex: '2147483647',
    position: 'absolute',
  })
  document.body.appendChild(rootElement)

  // Render the React component in Shadow DOM
  const shadowRoot = rootElement.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = popupStyles
  const shadowContainer = document.createElement('div')
  // screen readers announce the result when it replaces "Translating…"
  shadowContainer.setAttribute('aria-live', 'polite')
  // Dicto's own words read in its interface direction, not the page's
  shadowContainer.setAttribute('dir', chrome.i18n?.getMessage?.('@@bidi_dir') || 'ltr')
  shadowRoot.append(style, shadowContainer)

  const root = createRoot(shadowContainer)
  const observer = new ResizeObserver(() => placePopup(rootElement, anchor))
  observer.observe(rootElement)

  const popup = { element: rootElement, root, observer, returnTo }
  let focused = !focus
  popups.push(popup)
  placePopup(rootElement, anchor)

  return {
    render(props) {
      // ignore late responses for a popup that was already closed
      if (!popups.includes(popup)) return
      root.render(<DictoPopup {...props} onClose={removeAllPopups} />)
      if (focused || props.loading || props.error) return
      focused = true
      setTimeout(() => {
        // the reader may have moved on to a field or link while the lookup ran
        if (document.activeElement !== returnTo) return
        shadowRoot.querySelector('[role="dialog"]')?.focus({ preventScroll: true })
      })
    },
  }
}
