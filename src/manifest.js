import { defineManifest } from '@crxjs/vite-plugin'
import { deeplOrigins } from './background/deepl.js'
import packageData from '../package.json' with { type: 'json' }

const isDev = process.env.NODE_ENV == 'development'

export default defineManifest({
  name: `${packageData.displayName || packageData.name}${isDev ? ` ➡️ Dev` : ''}`,
  description: '__MSG_extDescription__',
  default_locale: 'en',
  version: packageData.version,
  manifest_version: 3,
  icons: {
    16: 'img/logo-16.png',
    32: 'img/logo-32.png',
    48: 'img/logo-48.png',
    128: 'img/logo-128.png',
  },
  action: {
    default_icon: 'img/logo-48.png',
  },
  options_page: 'options.html',
  commands: {
    // opens Dicto like the toolbar icon; changeable in the browser's extension shortcuts
    _execute_action: {
      suggested_key: { default: 'Alt+Shift+D', mac: 'MacCtrl+Shift+D' },
    },
  },
  background: {
    service_worker: 'src/background/index.js',
    type: 'module',
  },
  content_scripts: [
    {
      matches: ['http://*/*', 'https://*/*'],
      js: ['src/contentScript/index.jsx'],
      // also in embedded frames, such as comment sections and embedded articles
      all_frames: true,
    },
  ],
  web_accessible_resources: [
    {
      resources: ['img/logo-16.png', 'img/logo-32.png', 'img/logo-48.png', 'img/logo-128.png'],
      matches: [],
    },
  ],
  host_permissions: ['*://translate.google.com/*', '*://translate.googleapis.com/*'],
  // asked for only when the user adds a DeepL key
  optional_host_permissions: deeplOrigins,
  declarative_net_request: {
    rule_resources: [
      {
        id: 'rule1',
        enabled: true,
        path: 'public/rules_1.json',
      },
    ],
  },
  permissions: ['storage', 'unlimitedStorage', 'declarativeNetRequest', 'alarms', 'contextMenus'],
})
