// quotes and brackets selected around text
const wrappers = /^[\s"'“”‘’«»‹›()[\]{}]+|[\s"'“”‘’«»‹›()[\]{}]+$/g
// punctuation a drag-selection picks up next to a single word
const edges = /^[¿¡,;:!?…]+|[,;:!?…]+$/g

export function cleanSelection(text) {
  const unwrapped = text.replace(wrappers, '')
  if (/\s/.test(unwrapped)) return unwrapped
  // repeat, since brackets and commas can alternate, as in "(word);"
  let word = unwrapped
  for (let previous; previous !== word; ) {
    previous = word
    word = word.replace(edges, '').replace(wrappers, '')
  }
  // a final full stop is punctuation unless the word has others, as in "U.S."
  return word.endsWith('.') && word.indexOf('.') === word.length - 1 ? word.slice(0, -1) : word
}
