import { useEffect, useState } from 'react'
import DictoPopup from '../contentScript/DictoPopup'
import { failureMessage } from '../contentScript/messages'
import { looksLikeSentence } from '../utils/text'
import { parseResult } from '../utils/translate'

// the result window for the right-click menu on pages Dicto can't draw on, such as PDFs
export default function Lookup({ search = location.search }) {
  const params = new URLSearchParams(search)
  const text = params.get('text') ?? ''
  const context = params.get('url')
    ? { sentence: null, title: params.get('title') ?? '', url: params.get('url') }
    : null
  const [state, setState] = useState({ loading: true })

  const translate = () => {
    setState({ loading: true })
    chrome.runtime.sendMessage(
      { type: 'translate', text, shouldSave: !looksLikeSentence(text), context },
      (response) => {
        if (response?.success) {
          const translation = parseResult(response.result)
          setState({ ...translation, translation, target: response.target, saved: response.saved })
        } else {
          setState({
            error: failureMessage(response?.reason),
            onRetry: translate,
          })
        }
      },
    )
  }

  useEffect(translate, [])

  useEffect(() => {
    const onKeyDown = (event) => event.key === 'Escape' && window.close()
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <main className="flex min-h-screen items-start justify-center p-4">
      <DictoPopup {...state} text={text} context={context} onClose={() => window.close()} />
    </main>
  )
}
