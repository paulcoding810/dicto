export const tl = {
  af: 'Afrikaans',
  sq: 'Albanian',
  am: 'Amharic',
  ar: 'Arabic',
  hy: 'Armenian',
  az: 'Azerbaijani',
  eu: 'Basque',
  be: 'Belarusian',
  bn: 'Bengali',
  bs: 'Bosnian',
  bg: 'Bulgarian',
  ca: 'Catalan',
  ceb: 'Cebuano',
  ny: 'Chichewa',
  'zh-CN': 'Chinese (Simplified)',
  'zh-TW': 'Chinese (Traditional)',
  co: 'Corsican',
  hr: 'Croatian',
  cs: 'Czech',
  da: 'Danish',
  nl: 'Dutch',
  en: 'English',
  eo: 'Esperanto',
  et: 'Estonian',
  tl: 'Filipino',
  fi: 'Finnish',
  fr: 'French',
  fy: 'Frisian',
  gl: 'Galician',
  ka: 'Georgian',
  de: 'German',
  el: 'Greek',
  gu: 'Gujarati',
  ht: 'Haitian Creole',
  ha: 'Hausa',
  haw: 'Hawaiian',
  iw: 'Hebrew',
  hi: 'Hindi',
  hmn: 'Hmong',
  hu: 'Hungarian',
  is: 'Icelandic',
  ig: 'Igbo',
  id: 'Indonesian',
  ga: 'Irish',
  it: 'Italian',
  ja: 'Japanese',
  jw: 'Javanese',
  kn: 'Kannada',
  kk: 'Kazakh',
  km: 'Khmer',
  rw: 'Kinyarwanda',
  ko: 'Korean',
  ku: 'Kurdish (Kurmanji)',
  ky: 'Kyrgyz',
  lo: 'Lao',
  la: 'Latin',
  lv: 'Latvian',
  lt: 'Lithuanian',
  lb: 'Luxembourgish',
  mk: 'Macedonian',
  mg: 'Malagasy',
  ms: 'Malay',
  ml: 'Malayalam',
  mt: 'Maltese',
  mi: 'Maori',
  mr: 'Marathi',
  mn: 'Mongolian',
  my: 'Myanmar (Burmese)',
  ne: 'Nepali',
  no: 'Norwegian',
  or: 'Odia (Oriya)',
  ps: 'Pashto',
  fa: 'Persian',
  pl: 'Polish',
  pt: 'Portuguese',
  pa: 'Punjabi',
  ro: 'Romanian',
  ru: 'Russian',
  sm: 'Samoan',
  gd: 'Scots Gaelic',
  sr: 'Serbian',
  st: 'Sesotho',
  sn: 'Shona',
  sd: 'Sindhi',
  si: 'Sinhala',
  sk: 'Slovak',
  sl: 'Slovenian',
  so: 'Somali',
  es: 'Spanish',
  su: 'Sundanese',
  sw: 'Swahili',
  sv: 'Swedish',
  tg: 'Tajik',
  ta: 'Tamil',
  tt: 'Tatar',
  te: 'Telugu',
  th: 'Thai',
  tr: 'Turkish',
  tk: 'Turkmen',
  uk: 'Ukrainian',
  ur: 'Urdu',
  ug: 'Uyghur',
  uz: 'Uzbek',
  vi: 'Vietnamese',
  cy: 'Welsh',
  xh: 'Xhosa',
  yi: 'Yiddish',
  yo: 'Yoruba',
  zu: 'Zulu',
}

// Google uses older or regional codes for a few languages
const aliases = { he: 'iw', jv: 'jw', nb: 'no', nn: 'no', fil: 'tl', zh: 'zh-CN' }

// the translation language that best matches a browser language like "de-DE"
export function languageFor(browserLanguage = '') {
  const [base, region] = browserLanguage.split('-')
  if (base === 'zh') return ['TW', 'HK', 'MO'].includes(region?.toUpperCase()) ? 'zh-TW' : 'zh-CN'
  const code = aliases[base] ?? base
  return code in tl ? code : 'en'
}

// the browser's detector speaks BCP 47; Google uses older codes for a few languages
const googleCodes = {
  he: 'iw',
  jv: 'jw',
  fil: 'tl',
}

// the Google source code for a detected language, or 'auto' when Google has none
export function googleLanguage(code) {
  if (!code || code === 'und') return 'auto'
  const [base, ...subtags] = code.split('-')
  if (base === 'zh') {
    const traditional = subtags.some((tag) =>
      ['hant', 'tw', 'hk', 'mo'].includes(tag.toLowerCase()),
    )
    return traditional ? 'zh-TW' : 'zh-CN'
  }
  if (googleCodes[base]) return googleCodes[base]
  return base in tl ? base : 'auto'
}

// the language a saved word is in, and that language's name for display
export const languageOf = (item) => item.translation?.src ?? 'unknown'
// Google's codes that Intl names differently
const intlCodes = { iw: 'he', jw: 'jv', 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant' }

// a language's name in the reader's own language, falling back to English
export function languageName(code, locale = navigator.language) {
  try {
    const name = new Intl.DisplayNames([locale], { type: 'language', fallback: 'none' }).of(
      intlCodes[code] ?? code,
    )
    if (name) return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1)
  } catch {
    // an unknown code or locale falls back below
  }
  return tl[code] ?? code.toUpperCase()
}

// every translation language as [code, name], sorted by name in the reader's language
export function languageOptions(locale = navigator.language) {
  return Object.keys(tl)
    .map((code) => [code, languageName(code, locale)])
    .sort(([, a], [, b]) => a.localeCompare(b, locale))
}
