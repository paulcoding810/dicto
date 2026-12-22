import { createElement, Fragment } from 'react'
import { t } from './i18n'

// a message with React elements in it, such as a link inside a sentence
export function tx(key, ...elements) {
  const markers = elements.map((_, index) => String.fromCharCode(0xe000 + index))
  const text = t(key, ...markers)
  const parts = text.split(/([-])/)
  return createElement(
    Fragment,
    null,
    ...parts.map((part) => {
      const index = markers.indexOf(part)
      return index === -1 ? part : createElement(Fragment, { key: index }, elements[index])
    }),
  )
}
