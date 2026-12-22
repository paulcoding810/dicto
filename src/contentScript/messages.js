import { t } from '../i18n'

const keys = { offline: 'errorOffline', 'rate-limited': 'errorRateLimited', google: 'errorGoogle' }

// what the popup and the lookup window say when Google fails
export function failureMessage(reason) {
  return t(keys[reason] ?? 'errorGeneric')
}
