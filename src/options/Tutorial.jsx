import { useEffect } from 'react'
import { setSetting } from './storage'

const steps = [
  ['Select a word, press Shift twice', 'A popup shows the translation, definitions and examples.'],
  ['It saves itself', 'Every word you look up is saved. Hold Ctrl, Cmd or Opt to skip saving.'],
  ['Review a little each day', 'The number on the Dicto icon shows words due for review.'],
  [
    'Rate how well you knew it',
    'Words you find easy come back less often; hard ones come back soon.',
  ],
]

export default function Tutorial({ open }) {
  const close = () => setSetting('tutorialSeen', true)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e) => e.key === 'Escape' && close()
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div
        className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-pop"
        role="dialog"
        aria-labelledby="tutorial-title"
      >
        <h2 id="tutorial-title" className="text-xl font-semibold">
          Welcome to Dicto
        </h2>
        <p className="mt-1 text-sm text-muted">Look words up as you read, then make them stick.</p>
        <ol className="mt-5 space-y-4">
          {steps.map(([title, text], i) => (
            <li key={title} className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent">
                {i + 1}
              </span>
              <div>
                <p className="font-medium">{title}</p>
                <p className="text-sm text-muted">{text}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-5 rounded-lg bg-surface-2 p-3 text-sm">
          Try it now: select <strong>serendipity</strong> and press Shift twice.
        </p>
        <button
          className="mt-5 w-full rounded-xl bg-accent py-2.5 font-semibold text-surface hover:opacity-90"
          onClick={close}
        >
          Got it
        </button>
      </div>
    </div>
  )
}
