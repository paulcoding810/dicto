import { t } from '../i18n'
import { useEffect, useState } from 'react'
import '../contentScript'
import '../index.css'
import { dueItems } from '../utils/srs'
import { goalLeft } from '../utils/stats'
import ReviewTab from './ReviewTab'
import SettingsTab from './SettingsTab'
import { useStorage } from './storage'
import Tutorial from './Tutorial'
import { usePinned } from './usePinned'
import WordsTab from './WordsTab'

const tabs = ['review', 'words', 'settings']
const tabLabels = { review: 'tabReview', words: 'tabWords', settings: 'tabSettings' }

function initialTab() {
  const hash = location.hash.slice(1)
  return tabs.includes(hash) ? hash : null
}

export default function App() {
  const pinned = usePinned()
  const storage = useStorage()
  const [tab, setTab] = useState(initialTab)

  // like the toolbar badge, count only up to the daily goal
  const due = storage
    ? Math.min(
        dueItems(storage.history, Date.now(), storage.newPerDay).length,
        goalLeft(storage.dailyGoal, storage.reviewLog, Date.now()),
      )
    : 0

  // open on Review when something is due, otherwise on the word list
  useEffect(() => {
    if (storage && !tab) setTab(due > 0 ? 'review' : 'words')
  }, [storage, tab, due])

  const go = (name) => {
    setTab(name)
    history.replaceState(null, '', `#${name}`)
  }

  const counts = { review: due, words: storage?.history.length }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line bg-surface/80 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-3 py-3 sm:gap-4 sm:px-4">
          <div className="flex items-center gap-2 font-semibold">
            <img src="/img/logo-32.png" alt="Dicto" className="h-6 w-6" />
            {/* the name gives way to the tabs on phone-width windows */}
            <span className="hidden sm:inline" aria-hidden="true">
              Dicto
            </span>
          </div>
          <nav className="ml-auto flex gap-1">
            {tabs.map((name) => (
              <button
                key={name}
                aria-current={tab === name ? 'page' : undefined}
                className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium sm:px-3 ${
                  tab === name ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'
                }`}
                onClick={() => go(name)}
              >
                {t(tabLabels[name])}
                {counts[name] > 0 && (
                  <span
                    className={`rounded-full px-1.5 text-[11px] ${
                      name === 'review' ? 'bg-accent text-surface' : 'bg-surface-2 text-muted'
                    }`}
                  >
                    {counts[name]}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {storage && (
        <main className="px-4 py-6">
          {tab === 'review' && pinned === false && (
            <p className="mx-auto mb-4 max-w-xl rounded-lg bg-surface-2 px-3 py-2 text-center text-sm text-muted">
              {t('pinHint')}
            </p>
          )}
          {tab === 'review' && (
            <ReviewTab
              history={storage.history}
              newPerDay={storage.newPerDay}
              autoSpeak={storage.autoSpeak}
              reviewLog={storage.reviewLog}
              dailyGoal={storage.dailyGoal}
              onBrowse={() => go('words')}
              onSettings={() => go('settings')}
            />
          )}
          {tab === 'words' && (
            <WordsTab
              history={storage.history}
              newPerDay={storage.newPerDay}
              lastBackup={storage.lastBackup}
              backupSnoozed={storage.backupSnoozed}
              pendingLookups={storage.pendingLookups}
              skippedLookups={storage.skippedLookups}
            />
          )}
          {tab === 'settings' && <SettingsTab {...storage} />}
          <Tutorial
            open={!storage.tutorialSeen}
            targetLanguage={storage.targetLanguage}
            pinned={pinned}
          />
        </main>
      )}
    </div>
  )
}
