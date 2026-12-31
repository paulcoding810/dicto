import { tx } from '../tx'
import { highlight } from '../utils/context'

// the sentence a word was met in, with the word marked, and optionally the page it was on
export default function Context({ context, word, showSource = true, className = '' }) {
  if (!context?.sentence && !(showSource && context?.url)) return null
  return (
    <div className={className}>
      {context.sentence && (
        <p className="italic text-muted">
          {/* a sentence in Arabic or Hebrew keeps its own direction and quote marks */}
          <q dir="auto">
            {highlight(context.sentence, word).map((part, index) =>
              part.match ? (
                <mark key={index} className="rounded bg-accent-soft px-0.5 not-italic text-accent">
                  {part.text}
                </mark>
              ) : (
                part.text
              ),
            )}
          </q>
        </p>
      )}
      {showSource && context.url && (
        <p className="mt-1 truncate text-xs text-muted">
          {tx(
            'contextFrom',
            <a
              href={context.url}
              target="_blank"
              rel="noreferrer"
              className="text-accent hover:underline"
              title={context.url}
            >
              {context.title || new URL(context.url).hostname}
            </a>,
          )}
        </p>
      )}
    </div>
  )
}
