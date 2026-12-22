import { useState } from 'react'
import { languageName, languageOptions } from '../data/languages'
import { checkDeepLKey, deeplOrigins, deeplTarget } from '../background/deepl'
import { resetProgress, setSetting } from './storage'

function Row({ title, description, children }) {
  return (
    <div className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h3 className="font-medium">{title}</h3>
        <p className="text-sm text-muted">{description}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

const control =
  'rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none'

export default function SettingsTab({
  targetLanguage,
  voice,
  autoSpeak,
  newPerDay,
  dailyGoal,
  translationEngine,
  deeplKey,
  deeplTargets,
  deeplUsage,
}) {
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetDone, setResetDone] = useState(false)

  return (
    <section className="mx-auto max-w-2xl divide-y divide-line rounded-2xl border border-line bg-surface px-6">
      <Row title="Translate to" description="The language translations and reviews are shown in.">
        <select
          className={control}
          value={targetLanguage}
          onChange={(e) => setSetting('targetLanguage', e.target.value)}
          aria-label="Translate to"
        >
          {languageOptions().map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </Row>

      <DeepLSettings
        engine={translationEngine}
        savedKey={deeplKey}
        targets={deeplTargets}
        usage={deeplUsage}
        targetLanguage={targetLanguage}
      />

      <Row title="Voice" description="Google sounds more natural; the browser voice works offline.">
        <div
          className="flex rounded-lg border border-line p-0.5"
          role="radiogroup"
          aria-label="Voice"
        >
          {[
            ['google', 'Google'],
            ['browser', 'Browser'],
          ].map(([value, label]) => (
            <button
              key={value}
              role="radio"
              aria-checked={voice === value}
              className={`rounded-md px-3 py-1.5 text-sm ${
                voice === value ? 'bg-accent text-surface' : 'text-muted hover:text-ink'
              }`}
              onClick={() => setSetting('voice', value)}
            >
              {label}
            </button>
          ))}
        </div>
      </Row>

      <Row
        title="Speak words automatically"
        description="Play each word when its review card appears."
      >
        <button
          role="switch"
          aria-checked={autoSpeak}
          aria-label="Speak words automatically"
          className={`relative h-6 w-11 rounded-full transition-colors ${
            autoSpeak ? 'bg-accent' : 'bg-surface-2 ring-1 ring-inset ring-line'
          }`}
          onClick={() => setSetting('autoSpeak', !autoSpeak)}
        >
          <span
            className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full shadow transition-transform ${
              autoSpeak ? 'translate-x-5 bg-surface' : 'bg-muted'
            }`}
          />
        </button>
      </Row>

      <Row
        title="New words per day"
        description="How many unseen words enter your reviews each day."
      >
        <input
          type="number"
          min="1"
          max="200"
          className={`${control} w-24`}
          value={newPerDay}
          onChange={(e) => {
            const value = Math.round(Number(e.target.value))
            if (value >= 1 && value <= 200) setSetting('newPerDay', value)
          }}
          aria-label="New words per day"
        />
      </Row>

      <Row
        title="Daily review goal"
        description="Reviews to aim for each day, to work through a backlog bit by bit. 0 means no goal."
      >
        <input
          type="number"
          min="0"
          max="1000"
          className={`${control} w-24`}
          value={dailyGoal}
          onChange={(e) => {
            const value = Math.round(Number(e.target.value))
            if (value >= 0 && value <= 1000) setSetting('dailyGoal', value)
          }}
          aria-label="Daily review goal"
        />
      </Row>

      <Row title="Tutorial" description="See the quick guide to Dicto again.">
        <button
          className={`${control} hover:bg-surface-2`}
          onClick={() => setSetting('tutorialSeen', false)}
        >
          Show tutorial
        </button>
      </Row>

      <Row
        title="Reset review progress"
        description="Keeps your words but schedules them all as new again."
      >
        {resetDone ? (
          <span className="text-sm text-good">Progress reset</span>
        ) : confirmReset ? (
          <div className="flex gap-2">
            <button
              className={`${control} hover:bg-surface-2`}
              onClick={() => setConfirmReset(false)}
            >
              Cancel
            </button>
            <button
              className="rounded-lg bg-again px-3 py-2 text-sm font-medium text-surface"
              onClick={async () => {
                await resetProgress(newPerDay)
                setConfirmReset(false)
                setResetDone(true)
              }}
            >
              Reset all
            </button>
          </div>
        ) : (
          <button
            className={`${control} text-again hover:bg-again/10`}
            onClick={() => setConfirmReset(true)}
          >
            Reset…
          </button>
        )}
      </Row>
    </section>
  )
}

const engines = [
  ['google', 'Google'],
  ['deepl', 'DeepL'],
]

function DeepLSettings({ engine, savedKey, targets, usage, targetLanguage }) {
  const [choice, setChoice] = useState(engine)
  const [key, setKey] = useState(savedKey)
  const [status, setStatus] = useState(null)
  const [busy, setBusy] = useState(false)

  const choose = (value) => {
    setChoice(value)
    setStatus(null)
    // switching back to DeepL with a working key needs no new check
    if (value === 'google' || savedKey) setSetting('translationEngine', value)
  }

  const save = async () => {
    setBusy(true)
    setStatus(null)
    try {
      // asked right after the click, which the browser requires for a permission prompt
      if (!(await chrome.permissions.request({ origins: deeplOrigins }))) {
        throw new Error('Dicto needs permission to reach DeepL')
      }
      const checked = await checkDeepLKey(key)
      await chrome.storage.local.set({
        translationEngine: 'deepl',
        deeplKey: key.trim(),
        deeplTargets: checked.targets,
        deeplUsage: { used: checked.used, limit: checked.limit },
      })
    } catch (error) {
      setStatus(error.message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setKey('')
    setChoice('google')
    await chrome.storage.local.set({ translationEngine: 'google', deeplKey: '', deeplTargets: [] })
    await chrome.permissions.remove({ origins: deeplOrigins }).catch(() => {})
  }

  const unsupported = savedKey && choice === 'deepl' && !deeplTarget(targetLanguage, targets ?? [])

  return (
    <Row
      title="Translations by"
      description="DeepL needs your own API key. Google still supplies definitions and examples."
    >
      <div className="flex flex-col items-start gap-2 sm:items-end">
        <div
          className="flex rounded-lg border border-line p-0.5"
          role="radiogroup"
          aria-label="Translations by"
        >
          {engines.map(([value, label]) => (
            <button
              key={value}
              role="radio"
              aria-checked={choice === value}
              className={`rounded-md px-3 py-1.5 text-sm ${
                choice === value ? 'bg-accent text-surface' : 'text-muted hover:text-ink'
              }`}
              onClick={() => choose(value)}
            >
              {label}
            </button>
          ))}
        </div>

        {choice === 'deepl' && (
          <div className="flex w-full flex-col gap-2 sm:w-72">
            <div className="flex gap-2">
              <input
                type="password"
                className={`${control} min-w-0 flex-1`}
                placeholder="DeepL API key"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                aria-label="DeepL API key"
                autoComplete="off"
              />
              <button
                className={`${control} hover:bg-surface-2`}
                disabled={busy || !key.trim()}
                onClick={save}
              >
                {busy ? 'Checking…' : 'Save key'}
              </button>
            </div>
            {status && <p className="text-sm text-again">{status}</p>}
            {!status && savedKey && usage && (
              <p className="text-sm text-muted">
                {usage.used.toLocaleString()} of {usage.limit.toLocaleString()} characters used this
                month
              </p>
            )}
            {unsupported && (
              <p className="text-sm text-hard">
                DeepL doesn't translate into {languageName(targetLanguage)}, so Google is used.
              </p>
            )}
            {savedKey && (
              <button
                className="self-start text-sm text-muted hover:text-again sm:self-end"
                onClick={remove}
              >
                Remove key
              </button>
            )}
          </div>
        )}
      </div>
    </Row>
  )
}
