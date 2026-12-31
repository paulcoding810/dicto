import { t } from '../i18n'
import { useEffect, useState } from 'react'
import { languageName, languageOptions } from '../data/languages'
import { checkDeepLKey, deeplOrigins, deeplTarget } from '../background/deepl'
import { formatDuration } from '../utils/srs'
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

// a number typed freely, saved on Enter or on leaving the field when it is in range
function NumberSetting({ setting, value, min, max, label }) {
  const [draft, setDraft] = useState(String(value))
  const [editing, setEditing] = useState(false)
  const commit = () => {
    const number = Number(draft)
    if (draft.trim() !== '' && Number.isInteger(number) && number >= min && number <= max) {
      if (number !== value) setSetting(setting, number)
    } else {
      setDraft(String(value))
    }
  }
  return (
    <input
      type="number"
      min={min}
      max={max}
      className={`${control} w-24`}
      value={editing ? draft : String(value)}
      onFocus={() => {
        setDraft(String(value))
        setEditing(true)
      }}
      onChange={(e) => {
        setEditing(true)
        setDraft(e.target.value)
      }}
      onBlur={() => {
        commit()
        setEditing(false)
      }}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
      aria-label={label}
    />
  )
}

const key =
  'whitespace-nowrap rounded border border-line bg-surface-2 px-1.5 py-0.5 font-sans text-xs'

function Shortcuts() {
  // the browser may have changed or removed the suggested shortcut for opening Dicto
  const [open, setOpen] = useState(null)
  useEffect(() => {
    chrome.commands
      ?.getAll()
      .then((commands) =>
        setOpen(
          (commands.find((c) => c.name === '_execute_action')?.shortcut ?? '').replace(
            'MacCtrl',
            'Ctrl',
          ),
        ),
      )
  }, [])

  const rows = [
    [t('shortcutDoubleShift'), t('shortcutTranslate')],
    [t('shortcutModifier'), t('shortcutTranslateNoSave')],
    [t('shortcutRightClick'), t('shortcutRightClickText')],
    ...(open == null ? [] : [[open || t('shortcutNotSet'), t('shortcutOpen')]]),
    ['Space · 1–4 · Z · R', t('shortcutReview')],
  ]
  return (
    <div className="py-5">
      <h3 className="font-medium">{t('settingShortcuts')}</h3>
      <dl className="mt-3 grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2 text-sm">
        {rows.map(([keys, action]) => (
          <div key={action} className="contents">
            <dt>
              <kbd className={key}>{keys}</kbd>
            </dt>
            <dd className="m-0 text-muted">{action}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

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
  deeplFailure,
}) {
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetDone, setResetDone] = useState(false)

  return (
    <section className="mx-auto max-w-2xl divide-y divide-line rounded-2xl border border-line bg-surface px-6">
      <Row title={t('settingTranslateTo')} description={t('settingTranslateToText')}>
        <select
          className={control}
          value={targetLanguage}
          onChange={(e) => setSetting('targetLanguage', e.target.value)}
          aria-label={t('settingTranslateTo')}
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
        failure={deeplFailure}
        targetLanguage={targetLanguage}
      />

      <Row title={t('settingVoice')} description={t('settingVoiceText')}>
        <div
          className="flex rounded-lg border border-line p-0.5"
          role="radiogroup"
          aria-label={t('settingVoice')}
        >
          {[
            ['google', 'Google'],
            ['browser', t('voiceBrowser')],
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

      <Row title={t('settingAutoSpeak')} description={t('settingAutoSpeakText')}>
        <button
          role="switch"
          aria-checked={autoSpeak}
          aria-label={t('settingAutoSpeak')}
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

      <Row title={t('settingNewPerDay')} description={t('settingNewPerDayText')}>
        <NumberSetting
          setting="newPerDay"
          value={newPerDay}
          min={1}
          max={200}
          label={t('settingNewPerDay')}
        />
      </Row>

      <Row title={t('settingDailyGoal')} description={t('settingDailyGoalText')}>
        <NumberSetting
          setting="dailyGoal"
          value={dailyGoal}
          min={0}
          max={1000}
          label={t('settingDailyGoal')}
        />
      </Row>

      <Shortcuts />

      <Row title={t('settingTutorial')} description={t('settingTutorialText')}>
        <button
          className={`${control} hover:bg-surface-2`}
          onClick={() => setSetting('tutorialSeen', false)}
        >
          {t('showTutorial')}
        </button>
      </Row>

      <Row title={t('settingReset')} description={t('settingResetText')}>
        {resetDone ? (
          <span className="text-sm text-good">{t('progressReset')}</span>
        ) : confirmReset ? (
          <div className="flex gap-2">
            <button
              className={`${control} hover:bg-surface-2`}
              onClick={() => setConfirmReset(false)}
            >
              {t('cancel')}
            </button>
            <button
              className="rounded-lg bg-again px-3 py-2 text-sm font-medium text-surface"
              onClick={async () => {
                await resetProgress(newPerDay)
                setConfirmReset(false)
                setResetDone(true)
              }}
            >
              {t('resetAll')}
            </button>
          </div>
        ) : (
          <button
            className={`${control} text-again hover:bg-again/10`}
            onClick={() => setConfirmReset(true)}
          >
            {t('resetEllipsis')}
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

function DeepLSettings({ engine, savedKey, targets, usage, failure, targetLanguage }) {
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
        throw new Error(t('deeplNeedsPermission'))
      }
      const checked = await checkDeepLKey(key)
      await chrome.storage.local.set({
        translationEngine: 'deepl',
        deeplKey: key.trim(),
        deeplTargets: checked.targets,
        deeplUsage: { used: checked.used, limit: checked.limit },
        deeplFailure: null,
      })
    } catch (error) {
      setStatus(error.code ? t(error.code, error.status) : error.message)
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
    <Row title={t('settingTranslationsBy')} description={t('settingTranslationsByText')}>
      <div className="flex flex-col items-start gap-2 sm:items-end">
        <div
          className="flex rounded-lg border border-line p-0.5"
          role="radiogroup"
          aria-label={t('settingTranslationsBy')}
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
                placeholder={t('deeplKeyLabel')}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                aria-label={t('deeplKeyLabel')}
                autoComplete="off"
              />
              <button
                className={`${control} hover:bg-surface-2`}
                disabled={busy || !key.trim()}
                onClick={save}
              >
                {busy ? t('checking') : t('saveKey')}
              </button>
            </div>
            {status && <p className="text-sm text-again">{status}</p>}
            {!status && engine === 'deepl' && failure && (
              <p className="text-sm text-again">
                {t(
                  'deeplStopped',
                  formatDuration(Date.now() - failure.at),
                  t(failure.code, failure.status),
                )}
              </p>
            )}
            {!status && savedKey && usage && (
              <p className="text-sm text-muted">
                {t('deeplUsage', usage.used.toLocaleString(), usage.limit.toLocaleString())}
              </p>
            )}
            {unsupported && (
              <p className="text-sm text-hard">
                {t('deeplUnsupported', languageName(targetLanguage))}
              </p>
            )}
            {savedKey && (
              <button
                className="self-start text-sm text-muted hover:text-again sm:self-end"
                onClick={remove}
              >
                {t('removeKey')}
              </button>
            )}
          </div>
        )}
      </div>
    </Row>
  )
}
