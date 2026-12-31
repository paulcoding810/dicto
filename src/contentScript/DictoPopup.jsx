import { useMemo, useState } from 'react'
import { languageOptions } from '../data/languages'
import { t } from '../i18n'
import { formatDuration } from '../utils/srs'
import { parseResult } from '../utils/translate'
import { failureMessage } from './messages'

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

export function SpeakerButton({ text, lang, className = '', title = t('listen') }) {
  return (
    <button
      className={`${iconButton} ${className}`}
      onClick={handle(() => speak(text, lang))}
      title={title}
      aria-label={t('listenTo', text)}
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
    <button
      className={iconButton}
      onClick={handle(onClose)}
      title={t('closeEsc')}
      aria-label={t('close')}
    >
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
  word,
  onClose,
  onRetry,
  onTranslateOnDevice,
  onSaveLater,
  tone = 'text-muted',
  spinner = false,
  children,
}) {
  const action =
    'cursor-pointer whitespace-nowrap rounded border-0 bg-transparent px-1.5 py-0.5 text-xs font-semibold text-accent hover:bg-accent-soft'
  return (
    <div className={`${shell} px-4 py-3`} role="status">
      <div className="flex items-start gap-3">
        {spinner && (
          <span className="mt-0.5 h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-line border-t-accent" />
        )}
        <div className="min-w-0 flex-1">
          {word && <p className="m-0 truncate font-semibold">{word}</p>}
          <p className={`m-0 ${tone}`}>{children}</p>
        </div>
        {onClose && <CloseButton onClose={onClose} />}
      </div>
      {(onTranslateOnDevice || onRetry || onSaveLater) && (
        <div className="mt-2 flex flex-wrap justify-end gap-2" data-actions>
          {onSaveLater && (
            <button className={action} onClick={handle(onSaveLater)}>
              {t('saveForLater')}
            </button>
          )}
          {onTranslateOnDevice && (
            <button
              className={action}
              onClick={handle(onTranslateOnDevice)}
              title={t('translateOnDeviceTitle')}
            >
              {t('translateOnDevice')}
            </button>
          )}
          {onRetry && (
            <button className={action} onClick={handle(onRetry)}>
              {t('retry')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function SaveFooter({ text, translation, context, meaning, saved: initialSaved }) {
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
    label = t('savedFirstReview', formatDuration(saved.due - Date.now()))
    action = (
      <button
        className={linkButton}
        disabled={busy}
        onClick={handle(() => run({ type: 'unsave', text }, () => null))}
      >
        {t('undo')}
      </button>
    )
  } else if (saved?.forgotten) {
    label = t('backInReviews', formatDuration(saved.due - Date.now()))
    action = (
      <button
        className={linkButton}
        disabled={busy}
        onClick={handle(() =>
          run({ type: 'setCard', text, srs: beforeForgot.srs }, () => beforeForgot.saved),
        )}
      >
        {t('undo')}
      </button>
    )
  } else if (saved) {
    const wait = saved.due - Date.now()
    label = wait > 0 ? t('inYourWordsReviewIn', formatDuration(wait)) : t('inYourWordsDueNow')
    if (saved.reviewed) {
      action = (
        <button
          className={linkButton}
          disabled={busy}
          title={t('forgotItTitle')}
          onClick={handle(() =>
            run({ type: 'forgot', text }, (response) => {
              setBeforeForgot({ srs: response.previous, saved })
              return response.saved
            }),
          )}
        >
          {t('forgotIt')}
        </button>
      )
    }
  } else {
    label = t('notSaved')
    action = (
      <button
        className={linkButton}
        disabled={busy}
        onClick={handle(() =>
          run(
            { type: 'save', text, translation, context, ...(meaning && { meaning }) },
            (response) => response.saved,
          ),
        )}
      >
        {t('save')}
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

// the source language as a small label that opens a list of languages
function SourcePicker({ src, onPick }) {
  const options = useMemo(() => languageOptions(), [])
  const known = options.some(([code]) => code === src)
  return (
    <span
      className="relative cursor-pointer rounded px-0.5 underline decoration-dotted underline-offset-2 focus-within:outline focus-within:outline-2 focus-within:outline-accent hover:bg-line hover:text-ink"
      title={t('wordLanguage')}
    >
      {src.split('-')[0]} ▾
      <select
        aria-label={t('wordLanguage')}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        value={src}
        onChange={(e) => onPick(e.target.value)}
      >
        {!known && <option value={src}>{src}</option>}
        {options.map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </span>
  )
}

// the popup, translated again from a language the reader picked
export default function DictoPopup(props) {
  const [picked, setPicked] = useState(null)
  // undefined until the reader picks, so a saved meaning arriving after loading still shows
  const [choice, setChoice] = useState(undefined)
  const chosen = choice !== undefined ? choice : (props.meaning ?? props.saved?.meaning ?? null)

  // picking the chosen meaning again goes back to Google's translation
  const choose = (term) => {
    const next = term === chosen ? null : term
    setChoice(next)
    send({ type: 'setMeaning', text: props.text, meaning: next })
  }

  const pick = async (source) => {
    setPicked({ loading: true })
    const response = await send({ type: 'retranslate', text: props.text, source })
    if (!response?.success) {
      setPicked({ error: failureMessage(response?.reason), onRetry: () => pick(source) })
      return
    }
    const translation = parseResult(response.result)
    // a meaning of the word in another language no longer applies
    const listed = translation.dict?.some((entry) => entry.terms?.includes(chosen))
    if (chosen && !listed) setChoice(null)
    setPicked({ ...translation, translation, target: response.target, onDevice: false })
  }

  return (
    <PopupContent
      {...props}
      {...picked}
      chosen={chosen}
      onChoose={props.text ? choose : undefined}
      onPickSource={props.text ? pick : undefined}
    />
  )
}

function PopupContent({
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
  chosen,
  onChoose,
  variant = 'popup',
  loading = false,
  onDevice = false,
  error,
  onRetry,
  onTranslateOnDevice,
  onSaveLater,
  notice,
  onPickSource,
  onClose,
}) {
  const isCard = variant === 'card'
  const hasMore = Boolean(definitions?.length || examples?.length)
  const [expanded, setExpanded] = useState(isCard)
  if (loading) {
    return (
      <StatusCard word={text} onClose={onClose} spinner>
        {t('translating')}
      </StatusCard>
    )
  }
  if (notice) {
    return (
      <StatusCard word={text} onClose={onClose}>
        {notice}
      </StatusCard>
    )
  }
  if (error) {
    return (
      <StatusCard
        word={text}
        onClose={onClose}
        onRetry={onRetry}
        onTranslateOnDevice={onTranslateOnDevice}
        onSaveLater={onSaveLater}
        tone="text-again"
      >
        {error}
      </StatusCard>
    )
  }

  return (
    <div
      className={isCard ? 'text-sm text-ink' : `${shell} outline-none`}
      {...(!isCard && {
        role: 'dialog',
        'aria-label': t('popupLabel', orig || text),
        tabIndex: -1,
      })}
    >
      {!isCard && (
        <header className="flex items-start gap-2 px-4 pt-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1">
              <h3 className="m-0 truncate text-base font-semibold" dir="auto">
                {orig}
              </h3>
              {orig && <SpeakerButton text={orig} lang={src} />}
            </div>
            {translit && <p className="m-0 text-xs text-muted">/{translit}/</p>}
          </div>
          {target && (
            <span className="mt-1 whitespace-nowrap rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
              {onPickSource && !onDevice ? (
                <SourcePicker src={src} onPick={onPickSource} />
              ) : (
                src.split('-')[0]
              )}{' '}
              → {target}
              {engine === 'deepl' && ' · DeepL'}
            </span>
          )}
          {onClose && <CloseButton onClose={onClose} />}
        </header>
      )}

      <div className={`${isCard ? '' : 'max-h-80 overflow-y-auto px-4 pb-3 pt-2'}`}>
        <p className="m-0 text-lg font-medium text-accent" dir="auto">
          {chosen ?? trans}
        </p>
        {onDevice && <p className="m-0 mt-1 text-xs text-muted">{t('translatedOnDevice')}</p>}

        {dict?.length > 0 && (
          <ul className="m-0 mt-2 list-none space-y-1.5 p-0">
            {dict.map((entry, index) => (
              <li key={index} className="flex items-baseline gap-2">
                {entry.pos && (
                  <span className="shrink-0 rounded bg-accent-soft px-1.5 py-px text-[11px] font-semibold text-accent">
                    {entry.pos}
                  </span>
                )}
                <span className="text-muted">
                  {entry.terms?.map((term, termIndex) => (
                    <span key={term}>
                      {termIndex > 0 && ', '}
                      {onChoose ? (
                        <button
                          className={`cursor-pointer rounded border-0 bg-transparent p-0 underline decoration-dotted underline-offset-2 hover:text-accent hover:decoration-solid ${term === chosen ? 'font-semibold text-accent' : 'text-muted'}`}
                          title={t('learnThisMeaning')}
                          aria-pressed={term === chosen}
                          dir="auto"
                          onClick={handle(() => onChoose(term))}
                        >
                          {term}
                        </button>
                      ) : (
                        term
                      )}
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}

        {hasMore && !expanded && (
          <button
            className="mt-2 cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-accent hover:underline"
            onClick={handle(() => setExpanded(true))}
          >
            {t('definitionsAndExamples')}
          </button>
        )}

        {expanded && definitions?.length > 0 && (
          <section className="mt-3">
            <h4 className="m-0 mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
              {t('definitions')}
            </h4>
            <ol className="m-0 space-y-2 pl-5">
              {definitions.map((def, index) => (
                <li key={index}>
                  <span>{def.gloss}</span>
                  {def.example && <p className="m-0 mt-0.5 italic text-muted">“{def.example}”</p>}
                  {def.synonyms?.length > 0 && (
                    <p className="m-0 mt-0.5 text-xs text-muted">
                      <span className="font-semibold">{t('similar')}</span>{' '}
                      {def.synonyms.join(', ')}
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
              {t('examples')}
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
        <SaveFooter
          context={context}
          text={text}
          translation={translation}
          meaning={chosen}
          saved={saved}
        />
      )}
    </div>
  )
}
