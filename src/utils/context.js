const maxLength = 240

const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' })

// the sentence around text[start, end), or null when the selection already is the whole sentence
export function sentenceAround(text, start, end) {
  // a line break ends a sentence too, as in lists and headings
  const lineStart = text.lastIndexOf('\n', start - 1) + 1
  const lineEnd = text.indexOf('\n', end) === -1 ? text.length : text.indexOf('\n', end)
  const line = text.slice(lineStart, lineEnd)

  let sentence = line
  let offset = 0
  for (const segment of segmenter.segment(line)) {
    const segmentEnd = segment.index + segment.segment.length
    if (segment.index <= start - lineStart && start - lineStart < segmentEnd) {
      // a selection running past this segment takes the following ones too
      const last = [...segmenter.segment(line)].find(
        (next) =>
          next.index < end - lineStart && end - lineStart <= next.index + next.segment.length,
      )
      sentence = line.slice(segment.index, last ? last.index + last.segment.length : line.length)
      offset = segment.index
      break
    }
  }

  const trimmed = sentence.trim()
  const selected = text.slice(start, end).trim()
  if (!trimmed || trimmed === selected) return null
  if (trimmed.length <= maxLength) return trimmed

  // keep a window around the word in a very long sentence
  const lead = sentence.length - sentence.trimStart().length
  const wordStart = start - lineStart - offset - lead
  const from = Math.max(0, Math.min(wordStart - maxLength / 2, trimmed.length - maxLength))
  const window = trimmed.slice(from, from + maxLength).trim()
  return `${from > 0 ? '…' : ''}${window}${from + maxLength < trimmed.length ? '…' : ''}`
}

// splits a sentence into parts, marking each case-insensitive occurrence of the word
export function highlight(sentence, word) {
  const parts = []
  const lower = sentence.toLowerCase()
  const needle = word.toLowerCase()
  let index = 0
  for (let found; needle && (found = lower.indexOf(needle, index)) !== -1; ) {
    if (found > index) parts.push({ text: sentence.slice(index, found), match: false })
    parts.push({ text: sentence.slice(found, found + needle.length), match: true })
    index = found + needle.length
  }
  if (index < sentence.length) parts.push({ text: sentence.slice(index), match: false })
  return parts
}

// the page a word was met on, without its query string or fragment, which can hold tokens
export function pageSource(location, title) {
  return { url: `${location.origin}${location.pathname}`, title: title.trim() }
}
