// Store listing images: real lookups in Chrome for Testing, framed with a caption at 1280×800.
import { spawn } from 'node:child_process'
import { Buffer } from 'node:buffer'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, platform, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values: args } = parseArgs({
  options: {
    out: { type: 'string', default: 'qa/store' },
    target: { type: 'string', default: 'vi' },
    help: { type: 'boolean', default: false },
  },
})
if (args.help) {
  console.log(`Usage: pnpm build && node scripts/store-screenshots.mjs [--out DIR] [--target vi]

Loads build/chrome into Chrome for Testing, looks words up on local pages through Google,
fills Review and Words with them, and saves five 1280×800 PNGs with captions to --out.`)
  process.exit(0)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const width = 1280
const height = 800

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  const app = {
    darwin: [
      'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    ],
    linux: ['chrome-linux64/chrome'],
  }[platform()]
  for (const root of [
    join(homedir(), 'Library/Caches/ms-playwright'),
    join(homedir(), '.cache/ms-playwright'),
  ].filter(existsSync)) {
    for (const version of readdirSync(root).filter((dir) => dir.startsWith('chromium-'))) {
      const bin = (app ?? []).map((rel) => join(root, version, rel)).find(existsSync)
      if (bin) return bin
    }
  }
  throw new Error(
    'No Chrome for Testing found. Set CHROME_PATH or run `npx playwright install chromium`.',
  )
}

async function waitFor(check, what, timeout = 45000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const value = await check().catch(() => null)
    if (value) return value
    await sleep(250)
  }
  throw new Error(`Timed out waiting for ${what}`)
}

async function launchChrome(extDir, profile) {
  const child = spawn(
    findChrome(),
    [
      `--user-data-dir=${profile}`,
      '--remote-debugging-port=0',
      '--no-first-run',
      '--no-default-browser-check',
      '--headless=new',
      '--lang=en-US',
      `--disable-extensions-except=${extDir}`,
      `--load-extension=${extDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  const url = await new Promise((resolve, reject) => {
    let buffer = ''
    child.stderr.on('data', (chunk) => {
      buffer += chunk
      const match = buffer.match(/DevTools listening on (ws:\S+)/)
      if (match) resolve(match[1])
    })
    child.on('exit', (code) => reject(new Error(`Chrome exited with code ${code}`)))
  })
  const ws = new WebSocket(url)
  await new Promise((r) => ws.addEventListener('open', r))
  let nextId = 1
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id === undefined) return
    pending.get(message.id)?.(message)
    pending.delete(message.id)
  })
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = nextId++
      pending.set(id, (m) =>
        m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result),
      )
      ws.send(JSON.stringify({ id, method, params, sessionId }))
    })
  const worker = await waitFor(async () => {
    const { targetInfos } = await send('Target.getTargets')
    return targetInfos.find(
      (t) => t.type === 'service_worker' && t.url.endsWith('/service-worker-loader.js'),
    )
  }, 'the extension')
  const origin = `chrome-extension://${new URL(worker.url).host}`

  async function openTab(address, { dark = false } = {}) {
    const { targetId } = await send('Target.createTarget', { url: address })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    const call = (method, params) => send(method, params, sessionId)
    await call('Page.enable')
    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await call('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      })
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? expression)
      return result.value
    }
    await waitFor(
      async () =>
        (await evaluate(`location.href !== 'about:blank' && document.readyState`)) === 'complete',
      `${address} to load`,
    )
    await call('Emulation.setDeviceMetricsOverride', {
      width,
      // the frame shows 1080×576, so the page is captured at the same proportions
      height: 683,
      deviceScaleFactor: 2,
      mobile: false,
    })
    await call('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }],
    })
    await sleep(300)
    return {
      evaluate,
      async press(names) {
        await call('Page.bringToFront')
        for (const name of names) {
          const key = { key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 }
          await call('Input.dispatchKeyEvent', { type: 'keyDown', ...key, modifiers: 8 })
          await call('Input.dispatchKeyEvent', { type: 'keyUp', ...key })
          await sleep(60)
        }
      },
      async shot() {
        await call('Page.bringToFront')
        await evaluate(`document.documentElement.style.scrollbarWidth = 'none'`)
        await sleep(400)
        return (await call('Page.captureScreenshot', { format: 'png' })).data
      },
      async capture(png) {
        await call('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        })
        await sleep(300)
        return (await call('Page.captureScreenshot', { format: 'png' })).data
      },
      close: () => send('Target.closeTarget', { targetId }),
    }
  }

  return {
    origin,
    openTab,
    async close() {
      const exited = new Promise((r) => (child.exitCode === null ? child.once('exit', r) : r()))
      await send('Browser.close').catch(() => {})
      await Promise.race([exited, sleep(5000)])
      child.kill()
      ws.close()
    },
  }
}

const article = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>The slow joy of reading</title>
<style>
  body { margin: 0; font: 20px/1.7 Georgia, 'Times New Roman', serif; color: #1f2328; background: #fbfaf7; }
  header { padding: 18px 0; border-bottom: 1px solid #e7e3da; font: 600 15px system-ui, sans-serif; color: #6b6255; text-align: center; letter-spacing: .08em; text-transform: uppercase; }
  main { max-width: 680px; margin: 44px auto; }
  h1 { font-size: 42px; line-height: 1.2; margin: 0 0 8px; }
  .byline { font: 15px system-ui, sans-serif; color: #7a7266; margin-bottom: 28px; }
  p { margin: 0 0 22px; }
</style></head><body>
<header>Weekend Essays</header>
<main>
  <h1>The slow joy of reading</h1>
  <div class="byline">A short essay · 6 min read</div>
  <p>Every summer we rented the same cottage, and every evening we sat down on the <span id="bank">bank</span> of the river with a stack of library books.</p>
  <p>The light on the water was <span id="ephemeral">ephemeral</span>, gone within minutes, yet those evenings taught me that a good sentence rewards the reader who slows down.</p>
  <p>Some words I had to look up twice. A few I still meet with a small, pleasant jolt of recognition, like a friend seen across a crowded street.</p>
</main></body></html>`

const german = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Pilze sammeln</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; font: 20px/1.7 Georgia, serif; color: #e6e1d8; background: #16181d; }
  header { padding: 18px 0; border-bottom: 1px solid #2b2f37; font: 600 15px system-ui, sans-serif; color: #9aa1ad; text-align: center; letter-spacing: .08em; text-transform: uppercase; }
  main { max-width: 680px; margin: 44px auto; }
  h1 { font-size: 42px; line-height: 1.2; margin: 0 0 28px; }
  p { margin: 0 0 22px; }
</style></head><body>
<header>Natur &amp; Garten</header>
<main>
  <h1>Pilze sammeln im Herbst</h1>
  <p>Der Pilz sieht harmlos aus, aber er ist <span id="gift">Gift</span> für Hunde und Katzen.</p>
  <p>Wer im Wald sammelt, sollte jeden Fund genau bestimmen und im Zweifel stehen lassen.</p>
</main></body></html>`

function serve() {
  const server = createServer((req, res) =>
    res
      .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      .end(req.url.startsWith('/de') ? german : article),
  )
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)))
}

// a caption above the screenshot, in a soft browser-window frame
function frame(caption, detail, png, dark = false) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; }
  body { font-family: -apple-system, 'Segoe UI', system-ui, sans-serif; background: linear-gradient(135deg, #4f46e5 0%, #6d5cf6 55%, #8b7cf8 100%); }
  .text { position: absolute; top: 44px; left: 0; right: 0; text-align: center; color: white; }
  h1 { margin: 0; font-size: 40px; font-weight: 700; letter-spacing: -.01em; }
  p { margin: 10px 0 0; font-size: 20px; opacity: .88; }
  .window { position: absolute; left: 100px; top: 178px; width: 1080px; height: 608px; border-radius: 14px 14px 0 0; overflow: hidden; box-shadow: 0 24px 60px rgba(20, 16, 80, .45); background: ${dark ? '#16181d' : '#fff'}; }
  .bar { height: 32px; background: ${dark ? '#24272e' : '#ecebf3'}; display: flex; align-items: center; gap: 8px; padding-left: 14px; }
  .bar i { width: 12px; height: 12px; border-radius: 50%; background: ${dark ? '#4a4f5a' : '#d3d1de'}; }
  .shot { width: 1080px; height: 576px; background: url(data:image/png;base64,${png}) top center / 1080px auto no-repeat; }
</style></head><body>
<div class="text"><h1>${caption}</h1><p>${detail}</p></div>
<div class="window"><div class="bar"><i></i><i></i><i></i></div><div class="shot"></div></div>
</body></html>`
}

const extDir = resolve('build/chrome')
if (!existsSync(join(extDir, 'manifest.json'))) throw new Error('Run `pnpm build` first.')
const profile = mkdtempSync(join(tmpdir(), 'dicto-store-'))
mkdirSync(args.out, { recursive: true })
const server = await serve()
const pageUrl = `http://127.0.0.1:${server.address().port}/`
const chrome = await launchChrome(extDir, profile)
const storage = (keys) => `chrome.storage.local.get(${JSON.stringify(keys)})`
const popup = `document.querySelector('.dicto-container')?.shadowRoot`

const shots = []
async function save(name, caption, detail, png, dark) {
  const page = await chrome.openTab(
    `data:text/html;base64,${Buffer.from(frame(caption, detail, png, dark)).toString('base64')}`,
  )
  const file = resolve(args.out, `${name}.png`)
  writeFileSync(file, Buffer.from(await page.capture(), 'base64'))
  await page.close()
  shots.push(file)
  console.log(`saved ${file}`)
}

async function lookUp(tab, id) {
  await waitFor(async () => {
    await tab.evaluate(`(() => {
      const range = document.createRange()
      range.selectNodeContents(document.getElementById('${id}').firstChild)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
    })()`)
    await tab.press(['Shift', 'Shift'])
    await sleep(1500)
    return tab.evaluate(
      `${popup}?.textContent.includes('Saved') || ${popup}?.textContent.includes('In your words')`,
    )
  }, `the ${id} popup`)
}

try {
  const options = await chrome.openTab(`${chrome.origin}/options.html`)
  await options.evaluate(
    `chrome.storage.local.set({ tutorialSeen: true, targetLanguage: '${args.target}' })`,
  )

  // 1. a lookup on an article
  const reading = await chrome.openTab(pageUrl)
  await lookUp(reading, 'ephemeral')
  await save(
    '1-translate',
    'Translate any word as you read',
    'Select a word and press Shift twice. Dicto saves it for review.',
    await reading.shot(),
  )

  // 2. choosing the meaning met in the sentence
  await reading.evaluate(`document.querySelectorAll('.dicto-container').forEach((p) => p.remove())`)
  await lookUp(reading, 'bank')
  const chosen = await reading.evaluate(`(() => {
    const terms = [...${popup}.querySelectorAll('button[aria-pressed]')]
    const term = terms.find((b) => b.textContent.startsWith('bờ')) ?? terms[1] ?? terms[0]
    term?.click()
    return term?.textContent
  })()`)
  console.log(`chose "${chosen}" for bank`)
  await save(
    '2-meaning',
    'Learn the meaning you actually met',
    'Click a dictionary meaning to learn that one, or type your own.',
    await reading.shot(),
  )

  // more real lookups so Review and Words look lived-in
  const words = [
    ['serendipity', 'Finding a good book by chance is a small piece of serendipity.'],
    ['resilient', 'The old oak proved more resilient than anyone expected.'],
    ['meander', 'We let the conversation meander from books to boats.'],
    ['wistful', 'She gave the shuttered bookshop a wistful look.'],
    ['ubiquitous', 'Phones are ubiquitous, but paper books are not going anywhere.'],
    ['candid', 'His review was candid and surprisingly kind.'],
    ['linger', 'We liked to linger over breakfast on rainy days.'],
    ['threshold', 'She paused on the threshold before stepping inside.'],
    ['vivid', 'The novel paints a vivid picture of the harbour town.'],
  ]
  for (const [text, sentence] of words) {
    await options.evaluate(`new Promise((resolve) => chrome.runtime.sendMessage({
      type: 'translate', text: '${text}', shouldSave: true,
      context: { sentence: ${JSON.stringify(sentence)}, title: 'The slow joy of reading', url: '${pageUrl}' },
    }, resolve))`)
  }

  // give the cards a history: some mature, some learning, a few due today, and a streak
  await options.evaluate(`(async () => {
    const day = 864e5, now = Date.now()
    const { history } = await ${storage(['history'])}
    const plan = {
      serendipity: [30, -1], resilient: [3, -0.2], meander: [45, 12], wistful: [8, -0.1],
      ubiquitous: [2, 1], candid: [24, 5], linger: [1, -0.3], threshold: [60, 20], vivid: [5, -0.05],
      ephemeral: [0, 1], bank: [0, 1],
    }
    const updated = history.map((item) => {
      const [interval, dueIn] = plan[item.text] ?? [0, 1]
      if (!interval) return item
      return { ...item, srs: { due: now + dueIn * day, interval, ease: 2.5, reps: 4, lapses: 0, last: now - (interval - dueIn) * day, introduced: now - 40 * day } }
    })
    const reviewLog = {}
    for (let i = 1; i <= 11; i++) {
      const d = new Date(now - i * day)
      reviewLog[d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')] = 12 + (i % 5)
    }
    const today = new Date(now)
    reviewLog[today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0')] = 7
    await chrome.storage.local.set({ history: updated, reviewLog })
  })()`)

  // 3. a review card, answer showing
  const review = await chrome.openTab(`${chrome.origin}/options.html#review`)
  await waitFor(
    async () => review.evaluate(`document.body.innerText.includes('Show answer')`),
    'a review card',
  )
  await review.evaluate(
    `[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Show answer')).click()`,
  )
  await sleep(500)
  // the rating buttons belong in the picture
  await review.evaluate(`window.scrollTo(0, document.documentElement.scrollHeight)`)
  await save(
    '3-review',
    'Remember them with spaced repetition',
    'Each word comes back just before you would forget it, with the sentence you met it in.',
    await review.shot(),
  )

  // 4. the word list
  const list = await chrome.openTab(`${chrome.origin}/options.html#words`)
  await waitFor(
    async () => list.evaluate(`document.querySelectorAll('[aria-expanded]').length > 5`),
    'the word list',
  )
  await save(
    '4-words',
    'All your words in one place',
    'Search, filter by progress, add words you met elsewhere, and export your list.',
    await list.shot(),
  )

  // 5. another language, in dark mode
  const dark = await chrome.openTab(`${pageUrl}de`, { dark: true })
  await lookUp(dark, 'gift')
  await save(
    '5-languages',
    'Any language, light or dark',
    'Dicto works out the language of each word. Not right? Pick another in the popup.',
    await dark.shot(),
    true,
  )
} finally {
  await chrome.close()
  server.close()
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
console.log(`${shots.length} images in ${resolve(args.out)}`)
