import { useState } from 'react'
import { formatDuration } from '../utils/srs'

// Google examples only use <b> tags; render them without injecting HTML
function renderBold(text) {
  return text
    .split(/(<b>.*?<\/b>)/g)
    .map((part, i) =>
      part.startsWith('<b>') ? <b key={i}>{part.slice(3, -4)}</b> : part.replace(/<[^>]*>/g, ''),
    )
}

function send(message) {
  return new Promise((resolve) => chrome.runtime.sendMessage(message, resolve))
}

function speakWithBrowser(text, lang) {
  if (!window.speechSynthesis) return
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = lang
  if (lang.startsWith('en')) {
    const voice = speechSynthesis
      .getVoices()
      .find((v) => v.voiceURI.startsWith('urn:moz-tts:osx:com.apple.voice.compact.en-US'))
    if (voice) utterance.voice = voice
  }
  speechSynthesis.speak(utterance)
}

export async function speak(text, lang = 'en-US') {
  const { voice = 'google' } = await chrome.storage.local.get(['voice'])
  if (voice === 'google') {
    const response = await send({ type: 'tts', text, src: lang })
    if (response?.success) {
      try {
        return await new Audio(response.result).play()
      } catch (error) {
        console.error('Error playing audio:', error)
      }
    }
  }
  speakWithBrowser(text, lang)
}

const iconButton =
  'inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent'

function handle(callback) {
  return (e) => {
    e.preventDefault()
    e.stopPropagation()
    callback()
  }
}

export function SpeakerButton({ text, lang, className = '', title = 'Listen' }) {
  return (
    <button
      className={`${iconButton} ${className}`}
      onClick={handle(() => speak(text, lang))}
      title={title}
      aria-label={`Listen to ${text}`}
    >
      <svg
        viewBox="0 0 24 24"
        className="h-4 w-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="M11 5 6 9H3v6h3l5 4V5Z" strokeLinejoin="round" />
        <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" strokeLinecap="round" />
      </svg>
    </button>
  )
}

function CloseButton({ onClose }) {
  return (
    <button className={iconButton} onClick={handle(onClose)} title="Close (Esc)" aria-label="Close">
      <svg
        viewBox="0 0 24 24"
        className="h-4 w-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
      </svg>
    </button>
  )
}

const shell =
  'w-80 max-w-full overflow-hidden rounded-xl border border-line bg-surface font-sans text-sm leading-normal text-ink shadow-pop'

function StatusCard({
  onClose,
  onRetry,
  onTranslateOnDevice,
  tone = 'text-muted',
  spinner = false,
  children,
}) {
  return (
    <div className={`${shell} flex items-center gap-3 px-4 py-3`} role="status">
      {spinner && (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" />
      )}
      <span className={`flex-1 ${tone}`}>{children}</span>
      {onTranslateOnDevice && (
        <button
          className="cursor-pointer whitespace-nowrap rounded border-0 bg-transparent px-1.5 py-0.5 text-xs font-semibold text-accent hover:bg-accent-soft"
          onClick={handle(onTranslateOnDevice)}
          title="Download the browser's translator once, then translate without Google"
        >
          Translate on device
        </button>
      )}
      {onRetry && (
        <button
          className="cursor-pointer rounded border-0 bg-transparent px-1.5 py-0.5 text-xs font-semibold text-accent hover:bg-accent-soft"
          onClick={handle(onRetry)}
        >
          Retry
        </button>
      )}
      {onClose && <CloseButton onClose={onClose} />}
    </div>
  )
}

function SaveFooter({ text, translation, context, saved: initialSaved }) {
  const [saved, setSaved] = useState(initialSaved)
  const [busy, setBusy] = useState(false)
  const [beforeForgot, setBeforeForgot] = useState(null)

  const run = async (message, next) => {
    setBusy(true)
    const response = await send(message)
    setBusy(false)
    if (response?.success) setSaved(next(response))
  }

  const linkButton =
    'cursor-pointer rounded border-0 bg-transparent px-1.5 py-0.5 text-xs font-semibold text-accent hover:bg-accent-soft disabled:opacity-50'

  let label
  let action = null
  if (saved?.isNew) {
    label = `Saved · first review in ${formatDuration(saved.due - Date.now())}`
    action = (
      <button
        className={linkButton}
        disabled={busy}
        onClick={handle(() => run({ type: 'unsave', text }, () => null))}
      >
        Undo
      </button>
    )
  } else if (saved?.forgotten) {
    label = `Back in your reviews in ${formatDuration(saved.due - Date.now())}`
    action = (
      <button
        className={linkButton}
        disabled={busy}
        onClick={handle(() =>
          run({ type: 'setCard', text, srs: beforeForgot.srs }, () => beforeForgot.saved),
        )}
      >
        Undo
      </button>
    )
  } else if (saved) {
    const wait = saved.due - Date.now()
    label =
      wait > 0 ? `In your words · review in ${formatDuration(wait)}` : 'In your words · due now'
    if (saved.reviewed) {
      action = (
        <button
          className={linkButton}
          disabled={busy}
          title="Bring this word back into your reviews"
          onClick={handle(() =>
            run({ type: 'forgot', text }, (response) => {
              setBeforeForgot({ srs: response.previous, saved })
              return response.saved
            }),
          )}
        >
          Forgot it
        </button>
      )
    }
  } else {
    label = 'Not saved'
    action = (
      <button
        className={linkButton}
        disabled={busy}
        onClick={handle(() =>
          run({ type: 'save', text, translation, context }, (response) => response.saved),
        )}
      >
        Save
      </button>
    )
  }

  return (
    <div className="flex items-center justify-between gap-2 border-t border-line bg-surface-2/60 px-4 py-2 text-xs text-muted">
      <span>{label}</span>
      {action}
    </div>
  )
}

export default function DictoPopup({
  trans,
  orig,
  dict,
  translit,
  examples,
  definitions,
  src = 'en-US',
  target,
  engine,
  text,
  translation,
  context,
  saved,
  variant = 'popup',
  loading = false,
  onDevice = false,
  error,
  onRetry,
  onTranslateOnDevice,
  onClose,
}) {
  const isCard = variant === 'card'
  const hasMore = Boolean(definitions?.length || examples?.length)
  const [expanded, setExpanded] = useState(isCard)

  if (loading) {
    return (
      <StatusCard onClose={onClose} spinner>
        Translating…
      </StatusCard>
    )
  }
  if (error) {
    return (
      <StatusCard
        onClose={onClose}
        onRetry={onRetry}
        onTranslateOnDevice={onTranslateOnDevice}
        tone="text-again"
      >
        {error}
      </StatusCard>
    )
  }

  return (
    <div className={isCard ? 'text-sm text-ink' : shell}>
      {!isCard && (
        <header className="flex items-start gap-2 px-4 pt-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1">
              <h3 className="m-0 truncate text-base font-semibold">{orig}</h3>
              {orig && <SpeakerButton text={orig} lang={src} />}
            </div>
            {translit && <p className="m-0 text-xs text-muted">/{translit}/</p>}
          </div>
          {target && (
            <span className="mt-1 whitespace-nowrap rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
              {src.split('-')[0]} → {target}
              {engine === 'deepl' && ' · DeepL'}
            </span>
          )}
          {onClose && <CloseButton onClose={onClose} />}
        </header>
      )}

      <div className={`${isCard ? '' : 'max-h-80 overflow-y-auto px-4 pb-3 pt-2'}`}>
        <p className="m-0 text-lg font-medium text-accent">{trans}</p>
        {onDevice && (
          <p className="m-0 mt-1 text-xs text-muted">
            Translated on this device because Google wasn't reachable.
          </p>
        )}

        {dict?.length > 0 && (
          <ul className="m-0 mt-2 list-none space-y-1.5 p-0">
            {dict.map((entry, index) => (
              <li key={index} className="flex items-baseline gap-2">
                {entry.pos && (
                  <span className="shrink-0 rounded bg-accent-soft px-1.5 py-px text-[11px] font-semibold text-accent">
                    {entry.pos}
                  </span>
                )}
                <span className="text-muted">{entry.terms?.join(', ')}</span>
              </li>
            ))}
          </ul>
        )}

        {hasMore && !expanded && (
          <button
            className="mt-2 cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-accent hover:underline"
            onClick={handle(() => setExpanded(true))}
          >
            Definitions & examples ›
          </button>
        )}

        {expanded && definitions?.length > 0 && (
          <section className="mt-3">
            <h4 className="m-0 mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
              Definitions
            </h4>
            <ol className="m-0 space-y-2 pl-5">
              {definitions.map((def, index) => (
                <li key={index}>
                  <span>{def.gloss}</span>
                  {def.example && <p className="m-0 mt-0.5 italic text-muted">“{def.example}”</p>}
                  {def.synonyms?.length > 0 && (
                    <p className="m-0 mt-0.5 text-xs text-muted">
                      <span className="font-semibold">Similar:</span> {def.synonyms.join(', ')}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}

        {expanded && examples?.length > 0 && (
          <section className="mt-3">
            <h4 className="m-0 mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
              Examples
            </h4>
            <ul className="m-0 space-y-1 pl-5 text-muted">
              {examples.map((ex, index) => (
                <li key={index}>{renderBold(ex)}</li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {!isCard && text && (
        <SaveFooter context={context} text={text} translation={translation} saved={saved} />
      )}
    </div>
  )
}
