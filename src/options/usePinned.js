import { useEffect, useState } from 'react'

// whether Dicto's icon, and so its due count, is on the toolbar; null when the browser can't tell
export function usePinned() {
  const [pinned, setPinned] = useState(null)
  useEffect(() => {
    const check = () =>
      globalThis.chrome?.action
        ?.getUserSettings?.()
        .then((settings) => setPinned(settings.isOnToolbar))
        .catch(() => {})
    check()
    // the reader may pin it from the browser menu and come back
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [])
  return pinned
}
