import { expect, it } from 'vitest'
import { geckoSettings } from './geckoSettings'

it('tells Firefox that selected text is sent away to be translated', () => {
  expect(geckoSettings('dicto@example.com')).toEqual({
    id: 'dicto@example.com',
    data_collection_permissions: { required: ['websiteContent'] },
  })
})
