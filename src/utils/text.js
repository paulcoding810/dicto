// quotes and brackets selected around text
const wrappers = /^[\s"'“”‘’«»‹›()[\]{}]+|[\s"'“”‘’«»‹›()[\]{}]+$/g
// punctuation a drag-selection picks up next to a single word, including "..."
const edges = /^[¿¡,;:!?…]+|(?:[,;:!?…]|\.{2,})+$/g
// French puts a (no-break) space before ! ? ; :, as in "bonjour !"
const spacedTail = /\s+[!?;:]+$/

export function cleanSelection(text) {
  let unwrapped = text.replace(wrappers, '')
  // only drop spaced punctuation when what's left is a single word
  const withoutTail = unwrapped.replace(spacedTail, '')
  if (!/\s/.test(withoutTail)) unwrapped = withoutTail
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
