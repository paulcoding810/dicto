import { createRoot } from 'react-dom/client'
import { bindConsoleTag } from '../utils/console'
import { languageFor } from '../data/languages'
import { cleanSelection } from '../utils/text'
import { parseResult } from '../utils/translate'
import DictoPopup from './DictoPopup'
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
    const text = field.value.slice(field.selectionStart, field.selectionEnd)
    if (text.trim()) return { text, rect: field.getBoundingClientRect() }
  }

  const selection = window.getSelection()
  const anchorNode = selection?.anchorNode
  if (!anchorNode || selection.rangeCount === 0) return null
  const rect =
    anchorNode.nodeType !== Node.TEXT_NODE
      ? anchorNode.getBoundingClientRect()
      : selection.getRangeAt(0).getBoundingClientRect()
  return { text: selection.toString(), rect }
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

  const selectedText = cleanSelection(selected.text)
  if (!selectedText) {
    console.warn('No text selected for translation.')
    return
  }
  const { rect } = selected

  // store the anchor in page coordinates so later placements survive scrolling
  const popup = showPopup({
    top: rect.top + window.scrollY,
    bottom: rect.bottom + window.scrollY,
    left: rect.left + window.scrollX,
  })
  requestTranslation(popup, {
    type: 'translate',
    text: selectedText,
    shouldSave: !event.ctrlKey && !event.metaKey && !event.altKey, // Save unless Ctrl/Cmd/Opt is pressed
  })
})

// add click event to hide all popups when clicking outside
document.addEventListener('click', (event) => {
  if (popups.length > 0 && !popups.some(({ element }) => element.contains(event.target))) {
    removeAllPopups()
  }
})

const failureMessages = {
  offline: "You're offline. Check your connection, then retry.",
  'rate-limited': 'Google is limiting requests. Wait a minute, then retry.',
  google: "Google couldn't translate this right now.",
}

function send(message) {
  return new Promise((resolve) => chrome.runtime.sendMessage(message, resolve))
}

// when Google fails, try the browser's own translator before showing the error
async function translateWithoutGoogle(popup, message, response, download = false) {
  const { targetLanguage } = await chrome.storage.local.get(['targetLanguage'])
  const target = targetLanguage || languageFor(navigator.language)
  const result = await translateOnDevice(message.text, target, { download })
  if (!result || result === 'download') {
    popup.render({
      error: download
        ? "This language can't be translated on this device."
        : (failureMessages[response?.reason] ?? "Couldn't translate this right now."),
      onRetry: () => requestTranslation(popup, message),
      // the click is what lets the browser download a language model
      onTranslateOnDevice:
        result === 'download'
          ? () => {
              popup.render({ loading: true })
              translateWithoutGoogle(popup, message, response, true)
            }
          : undefined,
    })
    return
  }
  const saved = message.shouldSave
    ? ((await send({ type: 'save', text: message.text, translation: result }))?.saved ?? null)
    : null
  popup.render({ ...result, translation: result, text: message.text, target, saved })
}

function requestTranslation(popup, message) {
  popup.render({ loading: true })
  try {
    chrome.runtime.sendMessage(message, (response) => {
      if (response && response.success) {
        const translation = parseResult(response.result)
        popup.render({
          ...translation,
          translation,
          text: message.text,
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
    popup.render({ error: 'Dicto was updated. Reload this page to keep translating.' })
  }
}

function removeAllPopups() {
  popups.splice(0).forEach(({ element, root, observer }) => {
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

function showPopup(anchor) {
  removeAllPopups()

  const rootElement = document.createElement('div')
  rootElement.className = 'dicto-container'
  Object.assign(rootElement.style, {
    maxWidth: '20rem',
    zIndex: '9999',
    position: 'absolute',
  })
  document.body.appendChild(rootElement)

  // Render the React component in Shadow DOM
  const shadowRoot = rootElement.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = popupStyles
  const shadowContainer = document.createElement('div')
  shadowRoot.append(style, shadowContainer)

  const root = createRoot(shadowContainer)
  const observer = new ResizeObserver(() => placePopup(rootElement, anchor))
  observer.observe(rootElement)

  const popup = { element: rootElement, root, observer }
  popups.push(popup)
  placePopup(rootElement, anchor)

  return {
    render(props) {
      // ignore late responses for a popup that was already closed
      if (!popups.includes(popup)) return
      root.render(<DictoPopup {...props} onClose={removeAllPopups} />)
    },
  }
}
