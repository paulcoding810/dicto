const longestWord = 100

// a Dicto export gives saved words (items); a plain list or bare JSON gives words to look up
export function readWordFile(text) {
  const content = text.replace(/^\uFEFF/, '')
  const items = []
  const words = []
  const seen = new Set()
  const addWord = (word, meaning) => {
    const clean = word?.trim().replace(/^["']|["']$/g, '')
    if (!clean || clean.length > longestWord || seen.has(clean.toLowerCase())) return
    seen.add(clean.toLowerCase())
    words.push(meaning?.trim() ? { text: clean, meaning: meaning.trim() } : { text: clean })
  }

  let list = null
  try {
    list = JSON.parse(content)
  } catch {
    // not JSON, so a plain list
  }
  if (Array.isArray(list)) {
    for (const entry of list) {
      if (typeof entry === 'string') addWord(entry)
      else if (entry?.text && entry.translation) items.push(entry)
      else if (entry?.text) addWord(entry.text, entry.meaning)
    }
    return { items, words }
  }

  for (const line of content.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    const separator = ['\t', ';', ','].find((mark) => line.includes(mark))
    const at = separator ? line.indexOf(separator) : -1
    addWord(at === -1 ? line : line.slice(0, at), at === -1 ? undefined : line.slice(at + 1))
  }
  return { items, words }
}
