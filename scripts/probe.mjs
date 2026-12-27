import { execSync, spawn } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { Buffer } from 'node:buffer'
import { createServer } from 'node:http'
import { homedir, platform, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values: args } = parseArgs({
  options: {
    browser: { type: 'string', default: 'chrome' },
    from: { type: 'string', default: 'v1.0.2' },
    words: { type: 'string', default: '25' },
    headed: { type: 'boolean', default: false },
    out: { type: 'string', default: 'qa/probe' },
    help: { type: 'boolean', short: 'h', default: false },
  },
})

if (args.help) {
  console.log(`Installs an old Dicto build, upgrades it to build/<browser> and checks 2.0 in a real browser.

  --browser B   chrome (default) or firefox
  --from REF    git ref of the version to upgrade from (default v1.0.2)
  --words N     old history words to seed before upgrading (default 25)
  --headed      show the browser window
  --out DIR     where screenshots go (default qa/probe)

Checks: history migrates to review cards, the toolbar badge counts due words, double Shift
translates and saves on a real page, Google audio plays, and a keyboard review updates the card.
Translation and audio call Google, so the probe needs network access.
Chrome comes from CHROME_PATH or the newest Playwright download (branded Chrome ignores
--load-extension). Firefox comes from FIREFOX_PATH, or Firefox Developer Edition / Nightly.
Exits 1 when a check fails, 2 when the probe cannot run.`)
  process.exit(0)
}

if (!['chrome', 'firefox'].includes(args.browser)) {
  console.error(`Unknown browser "${args.browser}"; use chrome or firefox`)
  process.exit(2)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const geckoId = 'dicto@paulcoding.com'

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  const roots = [
    join(homedir(), 'Library/Caches/ms-playwright'),
    join(homedir(), '.cache/ms-playwright'),
  ]
  const app =
    {
      darwin: [
        'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
        'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
        'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
      ],
      linux: ['chrome-linux64/chrome', 'chrome-linux/chrome'],
    }[platform()] ?? []

  for (const root of roots.filter(existsSync)) {
    const versions = readdirSync(root)
      .filter((dir) => /^chromium-\d+$/.test(dir))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    for (const version of versions) {
      const bin = app.map((rel) => join(root, version, rel)).find(existsSync)
      if (bin) return bin
    }
  }
  throw new Error(
    'No Chrome for Testing found. Set CHROME_PATH or run `npx playwright install chromium`.',
  )
}

function findFirefox() {
  if (process.env.FIREFOX_PATH) return process.env.FIREFOX_PATH
  const candidates =
    {
      darwin: [
        '/Applications/Firefox Developer Edition.app/Contents/MacOS/firefox',
        '/Applications/Firefox Nightly.app/Contents/MacOS/firefox',
      ],
      linux: ['/usr/bin/firefox-developer-edition', '/usr/bin/firefox-nightly'],
    }[platform()] ?? []
  const bin = candidates.find(existsSync)
  if (bin) return bin
  throw new Error('No Firefox Developer Edition or Nightly found. Set FIREFOX_PATH.')
}

function launch(bin, argv, env, pattern) {
  const child = spawn(bin, argv, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...env },
  })
  const url = new Promise((resolve, reject) => {
    let buffer = ''
    const read = (chunk) => {
      buffer += chunk
      const match = buffer.match(pattern)
      if (match) resolve(match[1])
    }
    child.stdout.on('data', read)
    child.stderr.on('data', read)
    child.on('exit', (code) => reject(new Error(`Browser exited early with code ${code}`)))
    setTimeout(() => reject(new Error('Browser did not open a debugging port within 30s')), 30000)
  })
  const exited = () => new Promise((r) => (child.exitCode === null ? child.once('exit', r) : r()))
  return { child, url, exited }
}

async function connect(url, isReply, toError) {
  const ws = new WebSocket(url)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve)
    ws.addEventListener('error', () => reject(new Error(`Could not connect to ${url}`)))
  })
  let nextId = 1
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (!isReply(message)) return
    pending.get(message.id)?.(message)
    pending.delete(message.id)
  })
  // a stuck call must not hang the whole run
  const send = (method, params = {}, extra = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++
      const timer = setTimeout(() => reject(new Error(`${method}: no reply within 30s`)), 30000)
      pending.set(id, (m) => {
        clearTimeout(timer)
        const error = toError(m)
        error ? reject(new Error(`${method}: ${error}`)) : resolve(m.result)
      })
      ws.send(JSON.stringify({ id, method, params, ...extra }))
    })
  return { ws, send }
}

// Google answers within a second or two, but now and then takes far longer
const googleWait = 45000

async function waitFor(check, what, timeout = 15000) {
  const end = Date.now() + timeout
  let last
  while (Date.now() < end) {
    last = await check().catch((error) => error)
    if (last && !(last instanceof Error)) return last
    await sleep(250)
  }
  throw new Error(
    `Timed out waiting for ${what}${last instanceof Error ? `: ${last.message}` : ''}`,
  )
}

const chromeKeys = {
  Shift: { key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 },
  ' ': { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
  3: { key: '3', code: 'Digit3', windowsVirtualKeyCode: 51, text: '3' },
  z: { key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, text: 'z' },
}

async function chromeDriver(extDir) {
  const profile = mkdtempSync(join(tmpdir(), 'dicto-probe-'))
  let browser

  async function start() {
    const { child, url, exited } = launch(
      findChrome(),
      [
        `--user-data-dir=${profile}`,
        '--remote-debugging-port=0',
        '--no-first-run',
        '--no-default-browser-check',
        '--autoplay-policy=no-user-gesture-required',
        '--window-size=1100,700',
        ...(args.headed ? [] : ['--headless=new']),
        `--disable-extensions-except=${extDir}`,
        `--load-extension=${extDir}`,
        'about:blank',
      ],
      {},
      /DevTools listening on (ws:\S+)/,
    )
    const { ws, send } = await connect(
      await url,
      (m) => m.id !== undefined,
      (m) => m.error?.message,
    )
    const worker = await waitFor(async () => {
      const { targetInfos } = await send('Target.getTargets')
      return targetInfos.find(
        (t) => t.type === 'service_worker' && t.url.endsWith('/service-worker-loader.js'),
      )
    }, 'the extension service worker')
    browser = { child, ws, send, exited, origin: `chrome-extension://${new URL(worker.url).host}` }
  }

  async function stop() {
    // close cleanly so storage is flushed before an upgrade
    await browser.send('Browser.close').catch(() => {})
    await Promise.race([browser.exited(), sleep(5000)])
    browser.child.kill()
    browser.ws.close()
  }

  async function openTab(url) {
    const { send } = browser
    const { targetId } = await send('Target.createTarget', { url })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    const call = (method, params) => send(method, params, { sessionId })
    await call('Page.enable')
    // a new tab starts on a blank page that is already "complete", so wait until it has left it
    await waitFor(
      async () =>
        (await evaluate(`location.href !== 'about:blank' && document.readyState`)) === 'complete',
      `${url} to load`,
    )

    async function evaluate(expression) {
      const result = await call('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      })
      if (result.exceptionDetails)
        throw new Error(result.exceptionDetails.exception?.description ?? 'evaluate failed')
      return result.result.value
    }

    return {
      evaluate,
      focus: () => call('Page.bringToFront'),
      async press(keys) {
        await call('Page.bringToFront')
        for (const name of keys) {
          const key = chromeKeys[name]
          await call('Input.dispatchKeyEvent', {
            type: 'keyDown',
            ...key,
            modifiers: name === 'Shift' ? 8 : 0,
          })
          await call('Input.dispatchKeyEvent', { type: 'keyUp', ...key, text: undefined })
          await sleep(60)
        }
      },
      async screenshot(dark) {
        await call('Page.bringToFront')
        await call('Emulation.setEmulatedMedia', {
          features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }],
        })
        await sleep(300)
        return (await call('Page.captureScreenshot', { format: 'png' })).data
      },
    }
  }

  await start()
  return {
    extensionPage: (path) => openTab(`${browser.origin}/${path}`),
    openTab,
    // replace the files on disk, then reload like the button on chrome://extensions
    async upgrade(newDir) {
      // Chrome disables a reloaded unpacked extension unless developer mode is on
      const settings = await openTab('chrome://extensions')
      await settings.evaluate(
        'chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true })',
      )
      const page = await openTab(`${browser.origin}/options.html`)
      rmSync(extDir, { recursive: true, force: true })
      cpSync(newDir, extDir, { recursive: true })
      await page.evaluate('setTimeout(() => chrome.runtime.reload(), 100), true')
      const { version } = JSON.parse(readFileSync(join(newDir, 'manifest.json'), 'utf8'))
      const state = await waitFor(async () => {
        const info = await settings.evaluate(
          `chrome.developerPrivate.getExtensionsInfo({ includeDisabled: true })
            .then((list) => list.find((e) => e.id === '${new URL(browser.origin).host}'))`,
        )
        return info?.version === version && info
      }, `Dicto ${version} to load`)
      if (state.state !== 'ENABLED')
        throw new Error(`Dicto ${version} is ${state.state} after the upgrade`)
    },
    async close() {
      if (browser) await stop()
      rmSync(profile, { recursive: true, force: true })
    },
  }
}

const firefoxKeys = { Shift: '', ' ': ' ', 3: '3', z: 'z' }

async function firefoxDriver(extDir) {
  const uuid = crypto.randomUUID()
  const profile = mkdtempSync(join(tmpdir(), 'dicto-probe-'))
  const prefs = {
    'extensions.webextensions.uuids': JSON.stringify({ [geckoId]: uuid }),
    'media.autoplay.default': 0,
    'browser.shell.checkDefaultBrowser': false,
    'browser.aboutwelcome.enabled': false,
    'browser.startup.homepage_override.mstone': 'ignore',
    'datareporting.policy.dataSubmissionEnabled': false,
  }
  writeFileSync(
    join(profile, 'user.js'),
    Object.entries(prefs)
      .map(([key, value]) => `user_pref(${JSON.stringify(key)}, ${JSON.stringify(value)});`)
      .join('\n'),
  )
  const { child, url, exited } = launch(
    findFirefox(),
    [
      '--profile',
      profile,
      '--no-remote',
      '--remote-debugging-port',
      '0',
      ...(args.headed ? [] : ['--headless']),
      'about:blank',
    ],
    { MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
    /WebDriver BiDi listening on (ws:\S+)/,
  )
  const close = async () => {
    child.kill()
    await exited()
    rmSync(profile, { recursive: true, force: true })
  }

  try {
    const { ws, send } = await connect(
      `${await url}/session`,
      (m) => m.type === 'success' || m.type === 'error',
      (m) => m.type === 'error' && `${m.error}: ${m.message}`,
    )
    const evaluateIn = async (context, expression) => {
      const result = await send('script.evaluate', {
        expression,
        target: { context },
        awaitPromise: true,
      })
      if (result.type === 'exception') throw new Error(result.exceptionDetails.text)
      return result.result.value
    }

    await send('session.new', { capabilities: {} })
    await send('webExtension.install', { extensionData: { type: 'path', path: extDir } })
    const chromeWindow = (await send('browsingContext.getTree', { 'moz:scope': 'chrome' }))
      .contexts[0].context

    // BiDi cannot activate, type into or capture privileged (moz-extension) pages,
    // so those go through the chrome window: select the tab, then act on what has focus
    function tab(context, privilegedUrl) {
      const target = privilegedUrl ? chromeWindow : context
      const focus = () =>
        privilegedUrl
          ? evaluateIn(
              chromeWindow,
              `gBrowser.selectedTab = gBrowser.tabs.findLast((t) => t.linkedBrowser.currentURI.spec === ${JSON.stringify(privilegedUrl)}); gBrowser.selectedBrowser.focus()`,
            )
          : send('browsingContext.activate', { context })

      return {
        evaluate: (expression) => evaluateIn(context, expression),
        focus,
        async press(keys) {
          await focus()
          const actions = keys.flatMap((name) => [
            { type: 'keyDown', value: firefoxKeys[name] },
            { type: 'keyUp', value: firefoxKeys[name] },
            { type: 'pause', duration: 60 },
          ])
          await send('input.performActions', {
            context: target,
            actions: [{ type: 'key', id: 'keyboard', actions }],
          })
        },
        async screenshot(dark) {
          await focus()
          await evaluateIn(
            chromeWindow,
            `Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override', ${dark ? 0 : 1})`,
          )
          await sleep(500)
          if (!privilegedUrl)
            return (await send('browsingContext.captureScreenshot', { context })).data
          const dataUrl = await evaluateIn(
            chromeWindow,
            `(async () => {
              const bitmap = await gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.drawSnapshot(
                null, window.devicePixelRatio, 'white')
              const canvas = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas')
              canvas.width = bitmap.width
              canvas.height = bitmap.height
              canvas.getContext('2d').drawImage(bitmap, 0, 0)
              return canvas.toDataURL('image/png')
            })()`,
          )
          return dataUrl.split(',')[1]
        },
      }
    }

    const knownContexts = async () =>
      new Set((await send('browsingContext.getTree', {})).contexts.map((c) => c.context))

    // pick the tab that was just opened, even if an older tab has the same URL
    async function waitForContext(prefix, before) {
      return waitFor(async () => {
        const { contexts } = await send('browsingContext.getTree', {})
        return contexts.find((c) => c.url.startsWith(prefix) && !before.has(c.context))?.context
      }, `a tab at ${prefix}`)
    }

    return {
      // BiDi refuses moz-extension:// navigation, so open extension pages from chrome scope
      async extensionPage(path) {
        const url = `moz-extension://${uuid}/${path}`
        const before = await knownContexts()
        await evaluateIn(
          chromeWindow,
          `gBrowser.selectedTab = gBrowser.addTab(${JSON.stringify(url)}, {
            triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
          })`,
        )
        const page = tab(await waitForContext(url, before), url)
        await waitFor(async () => (await page.evaluate('document.readyState')) === 'complete', path)
        return page
      },
      async openTab(url) {
        const { context } = await send('browsingContext.create', { type: 'tab' })
        await send('browsingContext.navigate', { context, url, wait: 'complete' })
        return tab(context)
      },
      async upgrade(newDir) {
        await send('webExtension.install', { extensionData: { type: 'path', path: newDir } })
      },
      async close() {
        ws.close()
        await close()
      },
    }
  } catch (error) {
    await close()
    throw error
  }
}

function buildRef(ref, browser) {
  const dir = mkdtempSync(join(tmpdir(), 'dicto-old-'))
  execSync(`git archive ${ref} | tar -x -C ${dir}`, { stdio: 'inherit' })
  symlinkSync(resolve('node_modules'), join(dir, 'node_modules'))
  execSync('pnpm build', { cwd: dir, stdio: 'ignore', env: { ...process.env, BROWSER: browser } })
  // older versions built straight into build/
  const perBrowser = join(dir, 'build', browser)
  return { dir, build: existsSync(perBrowser) ? perBrowser : join(dir, 'build') }
}

function servePage() {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Article</title></head>
<body style="font:18px/1.6 Georgia,serif;max-width:640px;margin:48px auto;padding:0 16px">
<h1>Reading on the web</h1>
<p style="text-align:right">Finding a good book by chance is a small piece of <span id="word">serendipity</span></p>
<p>Boats waited in the <span id="harbour">harbour</span> all night.</p>
<p>She checked the <span id="compass">compass</span> twice.</p>
<p id="passage">Prices rose quickly. Old studios were torn down.</p>
<textarea id="draft" rows="2" cols="40">My draft says the café was ubiquitous</textarea>
<div contenteditable="true"><p>An editable note about being <span id="edit-word">resilient</span></p></div>
<iframe id="frame" src="/frame.html" style="width:600px;height:120px;border:1px solid #ccc"></iframe>
<p>${'Ordinary filler text keeps the page long enough to scroll. '.repeat(30)}</p>
</body></html>`
  const german = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Pilze</title></head>
<body style="font:18px Georgia,serif;margin:48px"><p>Der Pilz sieht harmlos aus, aber er ist <span id="gift">Gift</span> für Hunde.</p></body></html>`
  const frame = `<!doctype html><html><head><meta charset="utf-8"><title>Embedded</title></head>
<body style="font:18px Georgia,serif"><p>Inside the frame, a <span id="framed">lighthouse</span> stood.</p></body></html>`
  const server = createServer((req, res) =>
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end(
        req.url.startsWith('/frame.html') ? frame : req.url.startsWith('/de.html') ? german : html,
      ),
  )
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)))
}

const api = '(globalThis.browser ?? chrome)'
// BiDi returns objects as remote values, so read storage as JSON
const storage = (keys) => `${api}.storage.local.get(${JSON.stringify(keys)}).then(JSON.stringify)`
const badge = `${api}.action.getBadgeText({})`

const results = []
async function check(name, run) {
  try {
    const detail = await run()
    results.push({ name, ok: true })
    console.log(`PASS  ${name}${detail ? ` (${detail})` : ''}`)
  } catch (error) {
    results.push({ name, ok: false })
    console.log(`FAIL  ${name}: ${error.message}`)
  }
}
function expect(condition, message) {
  if (!condition) throw new Error(message)
}

const newBuild = resolve(`build/${args.browser}`)
const extDir = mkdtempSync(join(tmpdir(), 'dicto-ext-'))
let old, driver, server

try {
  if (!existsSync(join(newBuild, 'manifest.json'))) {
    throw new Error(
      `${newBuild} has no manifest.json. Run \`pnpm build${args.browser === 'firefox' ? ':firefox' : ''}\` first.`,
    )
  }
  console.log(`Building ${args.from} for ${args.browser}…`)
  old = buildRef(args.from, args.browser)
  cpSync(old.build, extDir, { recursive: true })
  mkdirSync(args.out, { recursive: true })
  server = await servePage()
  const pageUrl = `http://127.0.0.1:${server.address().port}/`

  driver = await (args.browser === 'firefox' ? firefoxDriver(extDir) : chromeDriver(extDir))

  const count = Number(args.words)
  const oldHistory = Array.from({ length: count }, (_, i) => ({
    text: `word${i}`,
    translation: { trans: `từ ${i}`, orig: `word${i}`, src: 'en' },
    timestamp: Date.now() - i * 3600e3,
  }))
  const oldPage = await driver.extensionPage('options.html')
  await oldPage.evaluate(
    `${api}.storage.local.set({ history: ${JSON.stringify(oldHistory)}, tutorialSeen: true })`,
  )
  console.log(`Seeded ${count} words into ${args.from}; upgrading to ${newBuild}…`)
  await driver.upgrade(newBuild)

  const page = await driver.extensionPage('options.html')
  const expectedDue = String(Math.min(count, 20))

  await check('old history becomes review cards', async () => {
    const { history } = await waitFor(async () => {
      const result = JSON.parse(await page.evaluate(storage(['history'])))
      return result.history?.every((item) => item.srs) && result
    }, 'migrated history')
    expect(history.length === count, `expected ${count} words, found ${history.length}`)
    const days = new Set(history.map((item) => item.srs.due)).size
    return `${history.length} cards over ${days} day(s)`
  })

  await check(`badge shows ${expectedDue} words due in white`, async () => {
    const text = await waitFor(
      async () => (await page.evaluate(badge)) === expectedDue && expectedDue,
      'the badge',
    )
    const colors = await page.evaluate(
      `Promise.all([${api}.action.getBadgeTextColor({}), ${api}.action.getBadgeBackgroundColor({})]).then(JSON.stringify)`,
    )
    expect(colors === '[[255,255,255,255],[79,70,229,255]]', `badge colors ${colors}`)
    return `badge "${text}", white on indigo`
  })

  await check('double Shift translates and saves on a web page', async () => {
    const article = await driver.openTab(pageUrl)
    await article.evaluate(`(() => {
      const range = document.createRange()
      range.selectNodeContents(document.getElementById('word').firstChild)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
    })()`)
    const popupText = `document.querySelector('.dicto-container')?.shadowRoot?.lastElementChild?.textContent ?? ''`
    // the content script loads its module after the page does, so early presses can be missed
    await waitFor(
      async () => {
        await article.press(['Shift', 'Shift'])
        await sleep(1000)
        return (await article.evaluate(popupText)) !== ''
      },
      'the content script to answer double Shift',
      googleWait,
    )
    const text = await waitFor(
      async () => {
        const value = await article.evaluate(popupText)
        return value.includes('Saved') && value
      },
      'the saved translation popup',
      googleWait,
    )
    expect(
      text.includes('en ▾') && text.includes('→ vi'),
      `popup lacks the language pair: ${text.slice(0, 120)}`,
    )
    expect(text.includes('first review in'), `popup lacks the review note: ${text.slice(0, 120)}`)
    const fit = JSON.parse(
      await article.evaluate(`JSON.stringify({
      popupRight: Math.round(document.querySelector('.dicto-container').getBoundingClientRect().right),
      visibleWidth: document.documentElement.clientWidth,
      pageWidth: document.documentElement.scrollWidth,
    })`),
    )
    expect(
      fit.popupRight <= fit.visibleWidth && fit.pageWidth <= fit.visibleWidth,
      `popup ends at ${fit.popupRight}px and the page is ${fit.pageWidth}px wide, but only ${fit.visibleWidth}px are visible`,
    )
    for (const dark of [false, true]) {
      const file = resolve(args.out, `${args.browser}-popup-${dark ? 'dark' : 'light'}.png`)
      writeFileSync(file, Buffer.from(await article.screenshot(dark), 'base64'))
    }

    const { history } = JSON.parse(await page.evaluate(storage(['history'])))
    const saved = history.find((item) => item.text === 'serendipity')
    expect(saved?.srs, 'serendipity was not saved with a review card')
    expect(saved.srs.due > Date.now(), 'a new word should not be due until tomorrow')
    expect(
      saved.context?.sentence === 'Finding a good book by chance is a small piece of serendipity' &&
        saved.context.url === pageUrl,
      `context saved as ${JSON.stringify(saved.context)}`,
    )
    expect((await page.evaluate(badge)) === expectedDue, 'saving a new word changed the badge')
    return text.slice(0, 60)
  })

  await check(
    'a German word is looked up as German; the picker and meanings change it',
    async () => {
      const article = await driver.openTab(`${pageUrl}de.html`)
      const popupText = `document.querySelector('.dicto-container')?.shadowRoot?.lastElementChild?.textContent ?? ''`
      await waitFor(
        async () => {
          await article.evaluate(`(() => {
          const range = document.createRange()
          range.selectNodeContents(document.getElementById('gift').firstChild)
          getSelection().removeAllRanges()
          getSelection().addRange(range)
        })()`)
          await article.press(['Shift', 'Shift'])
          await sleep(1000)
          return (await article.evaluate(popupText)).includes('Saved')
        },
        'the Gift popup',
        googleWait,
      )
      const { history } = JSON.parse(await page.evaluate(storage(['history'])))
      const gift = history.find((item) => item.text === 'Gift')
      expect(gift?.translation.src === 'de', `saved as ${gift?.translation.src}`)
      expect(gift.translation.trans.toLowerCase() !== 'gift', 'translated as itself')
      const before = gift
      await article.evaluate(`(() => {
      const select = document.querySelector('.dicto-container').shadowRoot.querySelector('select')
      select.value = 'en'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
      const picked = await waitFor(
        async () => {
          const { history } = JSON.parse(await page.evaluate(storage(['history'])))
          const item = history.find((entry) => entry.text === 'Gift')
          return item?.translation.src === 'en' && item
        },
        'the word saved as English',
        googleWait,
      )
      const label = await article.evaluate(
        `document.querySelector('.dicto-container').shadowRoot.querySelector('select').value`,
      )
      expect(label === 'en', `the picker shows ${label}`)
      writeFileSync(
        resolve(args.out, `${args.browser}-picker.png`),
        Buffer.from(await article.screenshot(false), 'base64'),
      )
      expect(JSON.stringify(picked.srs) === JSON.stringify(before.srs), 'the review card changed')
      const term = await article.evaluate(`(() => {
      const button = document.querySelector('.dicto-container').shadowRoot.querySelector('button[aria-pressed]')
      button.click()
      return button.textContent
    })()`)
      const chosen = await waitFor(async () => {
        const { history } = JSON.parse(await page.evaluate(storage(['history'])))
        return history.find((entry) => entry.text === 'Gift')?.meaning
      }, 'the chosen meaning to be saved')
      expect(chosen === term, `saved meaning ${chosen}, clicked ${term}`)
      const headline = await article.evaluate(
        `document.querySelector('.dicto-container').shadowRoot.querySelector('p.text-accent').textContent`,
      )
      expect(headline === term, `the popup shows ${headline}`)
      writeFileSync(
        resolve(args.out, `${args.browser}-meaning.png`),
        Buffer.from(await article.screenshot(false), 'base64'),
      )
      return `"Gift" → "${before.translation.trans}" (de), picked English → "${picked.translation.trans}", chose "${term}"`
    },
  )

  await check('double Shift works inside an embedded frame', async () => {
    const article = await driver.openTab(pageUrl)
    const inFrame = (expression) =>
      `(() => { const doc = document.getElementById('frame').contentDocument; return ${expression} })()`
    await waitFor(
      async () => (await article.evaluate(inFrame(`doc.readyState`))) === 'complete',
      'the frame to load',
    )
    const popupInFrame = inFrame(
      `doc.querySelector('.dicto-container')?.shadowRoot?.lastElementChild?.textContent ?? ''`,
    )
    await waitFor(
      async () => {
        await article.evaluate(
          inFrame(`(() => {
            const range = doc.createRange()
            range.selectNodeContents(doc.getElementById('framed').firstChild)
            doc.defaultView.getSelection().removeAllRanges()
            doc.defaultView.getSelection().addRange(range)
            doc.defaultView.focus()
          })()`),
        )
        await article.press(['Shift', 'Shift'])
        await sleep(1000)
        return (await article.evaluate(popupInFrame)).includes('Saved')
      },
      'a popup inside the frame',
      googleWait,
    )
    const { history } = JSON.parse(await page.evaluate(storage(['history'])))
    const saved = history.find((item) => item.text === 'lighthouse')
    expect(
      saved?.context?.url === `${pageUrl}frame.html`,
      `context is ${JSON.stringify(saved?.context)}`,
    )
    return `"lighthouse" → "${saved.translation.trans}"`
  })

  await check('the right-click menu shows results in the page or in a window', async () => {
    // browsers can't list menu items, but updating a missing one fails
    await page.evaluate(`${api}.contextMenus.update('dicto-translate', {}).then(() => true)`)

    // what a menu click on a normal page does: ask the page's content script to show the popup
    const article = await driver.openTab(pageUrl)
    const popupText = `document.querySelector('.dicto-container')?.shadowRoot?.lastElementChild?.textContent ?? ''`
    await waitFor(
      async () => {
        await article.evaluate(`(() => {
          const range = document.createRange()
          range.selectNodeContents(document.getElementById('compass').firstChild)
          getSelection().removeAllRanges()
          getSelection().addRange(range)
        })()`)
        const reply = await page.evaluate(`(async () => {
          // without the tabs permission web page addresses are hidden; the newest web tab is ours
          const tabs = await ${api}.tabs.query({})
          const tab = tabs
            .filter((t) => !t.url?.startsWith(location.origin))
            .sort((a, b) => b.id - a.id)[0]
          return ${api}.tabs.sendMessage(tab.id, { type: 'show', text: 'compass' }, { frameId: 0 })
            .then(JSON.stringify, (e) => e.message)
        })()`)
        if (reply !== '{"shown":true}') return false
        await sleep(1000)
        return (await article.evaluate(popupText)).includes('Saved')
      },
      'the menu popup in the page',
      googleWait,
    )

    // where no content script runs (PDFs, browser pages), the menu opens a lookup window
    const source = 'https://example.com/manual.pdf'
    const lookup = await driver.extensionPage(
      `lookup.html?text=anchor&title=Manual&url=${encodeURIComponent(source)}`,
    )
    await waitFor(
      async () => (await lookup.evaluate('document.body.innerText')).includes('Saved'),
      'the lookup window result',
      googleWait,
    )
    const { history } = JSON.parse(await page.evaluate(storage(['history'])))
    const anchor = history.find((item) => item.text === 'anchor')
    expect(anchor?.context?.url === source, `anchor saved with ${JSON.stringify(anchor?.context)}`)
    expect(
      history.some((item) => item.text === 'compass'),
      'compass was not saved',
    )
    return `page popup for "compass", window for "anchor" → "${anchor.translation.trans}"`
  })

  await check('double Shift works in a textarea and in editable text', async () => {
    const article = await driver.openTab(pageUrl)
    const popupText = `document.querySelector('.dicto-container')?.shadowRoot?.lastElementChild?.textContent ?? ''`
    const selections = {
      ubiquitous: `(() => {
        const field = document.getElementById('draft')
        const start = field.value.indexOf('ubiquitous')
        field.focus()
        field.setSelectionRange(start, start + 'ubiquitous'.length)
      })()`,
      resilient: `(() => {
        document.activeElement?.blur()
        const range = document.createRange()
        range.selectNodeContents(document.getElementById('edit-word').firstChild)
        getSelection().removeAllRanges()
        getSelection().addRange(range)
      })()`,
    }
    for (const [word, select] of Object.entries(selections)) {
      await article.evaluate(`document.querySelector('.dicto-container')?.remove()`)
      await waitFor(
        async () => {
          await article.evaluate(select)
          await article.press(['Shift', 'Shift'])
          await sleep(1000)
          return (await article.evaluate(popupText)).startsWith(word)
        },
        `a popup for "${word}"`,
        googleWait,
      )
    }
    const { history } = JSON.parse(await page.evaluate(storage(['history'])))
    const saved = Object.keys(selections).filter((word) =>
      history.some((item) => item.text === word),
    )
    expect(saved.length === 2, `only saved: ${saved.join(', ') || 'nothing'}`)
    return 'textarea and contenteditable both translated and saved'
  })

  await check('a two-sentence selection is translated in full, saved only on request', async () => {
    const article = await driver.openTab(pageUrl)
    const popupText = `document.querySelector('.dicto-container')?.shadowRoot?.lastElementChild?.textContent ?? ''`
    await waitFor(
      async () => {
        await article.evaluate(`(() => {
          const range = document.createRange()
          range.selectNodeContents(document.getElementById('passage').firstChild)
          getSelection().removeAllRanges()
          getSelection().addRange(range)
        })()`)
        await article.press(['Shift', 'Shift'])
        await sleep(1000)
        return (await article.evaluate(popupText)).includes('Not saved')
      },
      'the passage popup',
      googleWait,
    )
    const text = 'Prices rose quickly. Old studios were torn down.'
    const saved = async () =>
      JSON.parse(await page.evaluate(storage(['history']))).history.find(
        (item) => item.text === text,
      )
    expect(!(await saved()), 'the passage was saved as a word without asking')
    await article.evaluate(
      `[...document.querySelector('.dicto-container').shadowRoot.querySelectorAll('button')].find((b) => b.textContent === 'Save').click()`,
    )
    const card = await waitFor(saved, 'the passage to be saved after Save')
    expect(
      card.translation.orig?.trim() === text,
      `the card covers only "${card.translation.orig}"`,
    )
    return card.translation.trans
  })

  await check('Forgot it brings a learned word back into reviews', async () => {
    // make serendipity a card learned weeks ago
    await page.evaluate(`(async () => {
      const api = globalThis.browser ?? chrome
      const { history } = await api.storage.local.get('history')
      const learned = { due: Date.now() + 60 * 864e5, interval: 60, ease: 2.6, reps: 6, lapses: 0, last: Date.now() - 864e5, introduced: 1 }
      await api.storage.local.set({ history: history.map((i) => i.text === 'serendipity' ? { ...i, srs: learned } : i) })
    })()`)
    const article = await driver.openTab(pageUrl)
    const popupText = `document.querySelector('.dicto-container')?.shadowRoot?.lastElementChild?.textContent ?? ''`
    await waitFor(
      async () => {
        await article.evaluate(`(() => {
          const range = document.createRange()
          range.selectNodeContents(document.getElementById('word').firstChild)
          getSelection().removeAllRanges()
          getSelection().addRange(range)
        })()`)
        await article.press(['Shift', 'Shift'])
        await sleep(1000)
        return (await article.evaluate(popupText)).includes('Forgot it')
      },
      'a popup offering Forgot it',
      googleWait,
    )
    await article.evaluate(
      `[...document.querySelector('.dicto-container').shadowRoot.querySelectorAll('button')].find((b) => b.textContent === 'Forgot it').click()`,
    )
    await waitFor(
      async () => (await article.evaluate(popupText)).includes('Back in your reviews'),
      'the forgotten confirmation',
    )
    const { history } = JSON.parse(await page.evaluate(storage(['history'])))
    const card = history.find((item) => item.text === 'serendipity').srs
    expect(card.lapses === 1 && card.reps === 0, `card is ${JSON.stringify(card)}`)
    return `due again in ${Math.round((card.due - Date.now()) / 60e3)} min`
  })

  await check('Google audio plays', async () => {
    const audio = await page.evaluate(`new Promise((resolve) => chrome.runtime.sendMessage(
      { type: 'tts', text: 'serendipity', src: 'en' },
      (response) => resolve(JSON.stringify(response ?? null)),
    ))`)
    const response = JSON.parse(audio)
    expect(response?.success, `tts failed: ${audio.slice(0, 200)}`)
    expect(response.result.startsWith('data:audio/'), `not audio: ${response.result.slice(0, 40)}`)
    // background tabs hold back media until they are shown
    await page.focus()
    const played = await page.evaluate(`(async () => {
      const audio = new Audio(${JSON.stringify(response.result)})
      const ended = new Promise((resolve, reject) => {
        audio.onended = () => resolve('ended')
        audio.onerror = () => reject(new Error('audio error ' + audio.error?.code))
        setTimeout(() => resolve('still playing at ' + audio.currentTime.toFixed(2) + 's'), 5000)
      })
      const started = await Promise.race([
        audio.play().then(() => 'playing'),
        new Promise((resolve) => setTimeout(() => resolve('play() never settled'), 5000)),
      ])
      if (started !== 'playing') throw new Error(started)
      return Math.round(audio.duration * 10) / 10 + 's clip, ' + (await ended)
    })()`)
    return `${Math.round(response.result.length / 1024)} KB, ${played}`
  })

  await check('Settings lists the shortcuts, with the browser-assigned one', async () => {
    const settings = await driver.extensionPage('options.html#settings')
    await waitFor(
      async () => (await settings.evaluate('document.body.innerText')).includes('Open Dicto'),
      'the shortcuts',
    )
    const open = await settings.evaluate(`(() => {
      const rows = [...document.querySelectorAll('dl dd')]
      const row = rows.find((dd) => dd.textContent === 'Open Dicto')
      row.scrollIntoView({ block: 'center' })
      return row.previousElementSibling.textContent
    })()`)
    expect(open && open !== 'Not set', `the open shortcut reads "${open}"`)
    writeFileSync(
      resolve(args.out, `${args.browser}-settings.png`),
      Buffer.from(await settings.screenshot(false), 'base64'),
    )
    return `open Dicto with ${open}`
  })

  await check('keyboard review schedules the card and lowers the badge', async () => {
    const review = await driver.extensionPage('options.html#review')
    await waitFor(
      async () => (await review.evaluate('document.body.innerText')).includes('Show answer'),
      'a review card',
    )
    const word = await review.evaluate(`document.querySelector('article h2').textContent`)
    await review.press([' '])
    await waitFor(
      async () => (await review.evaluate('document.body.innerText')).includes('Easy'),
      'the rating buttons',
    )
    const file = resolve(args.out, `${args.browser}-review.png`)
    writeFileSync(file, Buffer.from(await review.screenshot(false), 'base64'))
    await review.press(['3'])

    const card = await waitFor(async () => {
      const { history } = JSON.parse(await page.evaluate(storage(['history'])))
      const item = history.find((i) => i.text === word)
      return item?.srs.reps === 1 && item.srs
    }, `${word} to be rated`)
    expect(card.interval === 1, `expected a 1-day interval, got ${card.interval}`)
    const lowered = String(Number(expectedDue) - 1)
    await waitFor(
      async () => (await page.evaluate(badge)) === lowered,
      `the badge to read ${lowered}`,
    )

    await review.press(['z'])
    await waitFor(async () => {
      const { history } = JSON.parse(await page.evaluate(storage(['history'])))
      return history.find((i) => i.text === word)?.srs.reps === 0
    }, `Z to undo the rating of ${word}`)
    await waitFor(
      async () => (await page.evaluate(badge)) === expectedDue,
      `the badge to return to ${expectedDue} after undo`,
    )
    return `${word}: next review in ${card.interval}d, badge ${lowered}, Z undid it`
  })

  await check('Space rates Good after the answer is shown', async () => {
    const review = await driver.extensionPage('options.html#review')
    await waitFor(
      async () => (await review.evaluate('document.body.innerText')).includes('Show answer'),
      'a review card',
    )
    const word = await review.evaluate(`document.querySelector('article h2').textContent`)
    await review.press([' '])
    await waitFor(
      async () => (await review.evaluate('document.body.innerText')).includes('Space = Good'),
      'the answer',
    )
    await review.press([' '])
    const card = await waitFor(async () => {
      const { history } = JSON.parse(await page.evaluate(storage(['history'])))
      const item = history.find((i) => i.text === word)
      return item?.srs.reps === 1 && item.srs
    }, `${word} to be rated Good`)
    return `${word}: next review in ${card.interval}d`
  })

  await check('a history over 10 MB keeps every word', async () => {
    // about 8 KB per card, like a common word with many definitions
    const result = await page.evaluate(`(async () => {
      const api = globalThis.browser ?? chrome
      const { history } = await api.storage.local.get('history')
      const filler = Array.from({ length: 1500 }, (_, i) => ({
        text: 'bulk' + i,
        translation: { trans: 'từ ' + i, definitions: [{ gloss: 'x'.repeat(8000) }] },
        timestamp: 1000 + i,
        srs: { due: Date.now() + 864e7, interval: 100, ease: 2.5, reps: 5, lapses: 0, last: 1, introduced: 1 },
      }))
      try {
        await api.storage.local.set({ history: [...history, ...filler] })
      } catch (error) {
        return JSON.stringify({ error: error.message })
      }
      return JSON.stringify({ count: history.length + filler.length })
    })()`)
    const seeded = JSON.parse(result)
    expect(!seeded.error, `storing ${(1500 * 8) / 1000} MB failed: ${seeded.error}`)

    const article = await driver.openTab(pageUrl)
    const popupText = `document.querySelector('.dicto-container')?.shadowRoot?.lastElementChild?.textContent ?? ''`
    await waitFor(
      async () => {
        await article.evaluate(`(() => {
          const range = document.createRange()
          range.selectNodeContents(document.getElementById('harbour').firstChild)
          getSelection().removeAllRanges()
          getSelection().addRange(range)
        })()`)
        await article.press(['Shift', 'Shift'])
        await sleep(1000)
        return (await article.evaluate(popupText)).includes('Saved')
      },
      'the harbour popup',
      googleWait,
    )
    const { history } = JSON.parse(await page.evaluate(storage(['history'])))
    expect(
      history.length === seeded.count + 1,
      `expected ${seeded.count + 1} words, found ${history.length}`,
    )
    expect(
      history.some((item) => item.text === 'bulk1499'),
      'the oldest word was deleted',
    )
    return `${history.length} words, about ${Math.round(JSON.stringify(history).length / 1048576)} MB`
  })

  console.log(`Screenshots: ${resolve(args.out)}`)
} catch (error) {
  console.error(error.message)
  results.push({ name: 'probe', ok: false, fatal: true })
} finally {
  await driver?.close().catch(() => {})
  server?.close()
  if (old) rmSync(old.dir, { recursive: true, force: true })
  rmSync(extDir, { recursive: true, force: true })
}

const fatal = results.some((r) => r.fatal)
const failed = results.filter((r) => !r.ok).length
if (!fatal)
  console.log(failed ? `${failed} check(s) failed` : `All ${results.length} checks passed`)
process.exit(fatal ? 2 : failed ? 1 : 0)
