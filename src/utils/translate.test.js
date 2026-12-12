import { expect, it } from 'vitest'
import { parseResult } from './translate'

// shapes taken from real translate_a/single responses
const sentence = (orig, trans) => ({ orig, trans, backend: 3 })

it('joins every sentence of a multi-sentence selection', () => {
  const result = parseResult({
    sentences: [
      sentence('Nobody expected the boom to last. ', 'Không ai mong đợi sự bùng nổ sẽ kéo dài. '),
      sentence('Prices rose quickly. ', 'Giá tăng nhanh chóng. '),
      sentence('Old studios were torn down.', 'Các xưởng phim cũ bị phá bỏ.'),
    ],
    src: 'en',
  })

  expect(result.orig).toBe(
    'Nobody expected the boom to last. Prices rose quickly. Old studios were torn down.',
  )
  expect(result.trans).toBe(
    'Không ai mong đợi sự bùng nổ sẽ kéo dài. Giá tăng nhanh chóng. Các xưởng phim cũ bị phá bỏ.',
  )
})

it('reads the pronunciation from its own entry', () => {
  const result = parseResult({
    sentences: [sentence('serendipity', 'sự tình cờ'), { src_translit: 'ˌserənˈdipədē' }],
    src: 'en',
  })

  expect(result).toMatchObject({
    orig: 'serendipity',
    trans: 'sự tình cờ',
    translit: 'ˌserənˈdipədē',
  })
})
