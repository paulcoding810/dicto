import { useState } from 'react'
import { tl } from '../data/languages'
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

export default function SettingsTab({ targetLanguage, voice, autoSpeak, newPerDay }) {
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
          {Object.entries(tl).map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </Row>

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
