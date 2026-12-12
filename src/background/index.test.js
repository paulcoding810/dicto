import { beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { readStorage, resetStorage } from '../test/setup'

const listeners = {}
const listen = (name) => ({ addListener: (fn) => (listeners[name] = fn) })

beforeAll(async () => {
  Object.assign(chrome, {
    action: {
      onClicked: listen('click'),
      setBadgeText: vi.fn(),
      setBadgeBackgroundColor: vi.fn(),
    },
    alarms: { onAlarm: listen('alarm'), create: vi.fn() },
    tabs: { create: vi.fn() },
    i18n: { getUILanguage: () => 'de-DE' },
  })
  Object.assign(chrome.runtime, {
    onInstalled: listen('installed'),
    onMessage: listen('message'),
    onStartup: listen('startup'),
  })
  await import('./index')
})

beforeEach(() => resetStorage({ tutorialSeen: true }))

it('translates into the browser language on a fresh install', async () => {
  await listeners.installed({ reason: 'install' })
  expect(readStorage('targetLanguage')).toBe('de')
})

it('keeps Vietnamese for upgrading users who never chose a language', async () => {
  await listeners.installed({ reason: 'update' })
  expect(readStorage('targetLanguage')).toBe('vi')
})

it('never overrides a language the user chose', async () => {
  resetStorage({ tutorialSeen: true, targetLanguage: 'fr' })
  await listeners.installed({ reason: 'update' })
  expect(readStorage('targetLanguage')).toBe('fr')
})
