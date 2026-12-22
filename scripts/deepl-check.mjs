import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  checkDeepLKey,
  deeplOrigins,
  deeplTarget,
  deeplTranslate,
} from '../src/background/deepl.js'

const { values: args } = parseArgs({
  options: {
    out: { type: 'string', default: 'qa/probe' },
    help: { type: 'boolean', short: 'h', default: false },
  },
})

if (args.help) {
  console.log(`Checks DeepL with a real key: the API directly, then Dicto in Chrome for Testing.

  node --env-file=.env.local scripts/deepl-check.mjs   (or: pnpm probe:deepl)
  --out DIR   where the screenshot goes (default qa/probe)

Put DEEPL_API_KEY=... in .env.local (git-ignored). The key is never printed.
The test copy of the extension is granted DeepL access at load, since the
browser's permission prompt can't be clicked in automation; the build is unchanged.
Uses a few hundred characters of the key's monthly quota.
Exits 1 when a check fails, 2 when the check cannot run.`)
  process.exit(0)
}

const key = process.env.DEEPL_API_KEY?.trim()
const build = resolve('build/chrome')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  const root = join(homedir(), 'Library/Caches/ms-playwright')
  const versions = existsSync(root)
    ? readdirSync(root)
        .filter((dir) => /^chromium-\d+$/.test(dir))
        .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    : []
  for (const version of versions) {
    const bin = join(
      root,
      version,
      'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    )
    if (existsSync(bin)) return bin
  }
  throw new Error(
    'No Chrome for Testing found. Set CHROME_PATH or run `npx playwright install chromium`.',
  )
}

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"></head>
<body style="font:18px/1.6 Georgia,serif;margin:48px">
<p>The boats waited in the <span id="harbour">harbour</span> all night.</p>
<p>A small piece of <span id="serendipity">serendipity</span> and a <span id="resilient">resilient</span> crew.</p>
</body></html>`

function connect(child) {
  const [input, output] = [child.stdio[3], child.stdio[4]]
  let nextId = 0
  let buffer = ''
  const pending = new Map()
  const listeners = []
  output.on('data', (chunk) => {
    buffer += chunk
    for (let end; (end = buffer.indexOf('\0')) >= 0; ) {
      const message = JSON.parse(buffer.slice(0, end))
      buffer = buffer.slice(end + 1)
      if (message.id) {
        pending.get(message.id)?.(message)
        pending.delete(message.id)
      } else {
        listeners.forEach((listener) => listener(message))
      }
    }
  })
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      const timer = setTimeout(() => reject(new Error(`${method}: no reply within 60s`)), 60000)
      pending.set(id, (m) => {
        clearTimeout(timer)
        m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)
      })
      input.write(
        JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0',
      )
    })
  return { send, onEvent: (listener) => listeners.push(listener) }
}

const results = []
async function check(name, run) {
  try {
    const detail = await run()
    results.push(true)
    console.log(`PASS  ${name}${detail ? ` (${detail})` : ''}`)
  } catch (error) {
    results.push(false)
    console.log(`FAIL  ${name}: ${error.message}`)
  }
}
function expect(condition, message) {
  if (!condition) throw new Error(message)
}

let child, server, profile, extDir
try {
  if (!key)
    throw new Error(
      'No DEEPL_API_KEY. Run with: node --env-file=.env.local scripts/deepl-check.mjs',
    )
  if (!existsSync(join(build, 'manifest.json'))) throw new Error('Run `pnpm build` first.')

  // 1. the API itself
  let account
  let target = 'vi'
  let deeplLanguage
  let direct
  await check('the key works and DeepL reports usage and languages', async () => {
    account = await checkDeepLKey(key)
    deeplLanguage = deeplTarget(target, account.targets)
    if (!deeplLanguage) {
      target = 'de'
      deeplLanguage = deeplTarget(target, account.targets)
    }
    expect(account.targets.length > 0, 'no target languages')
    return `${account.used.toLocaleString()} of ${account.limit.toLocaleString()} characters used, ${account.targets.length} target languages, testing into ${deeplLanguage}`
  })
  if (!account) throw new Error('Cannot continue without a working key')

  await check('DeepL translates a word directly', async () => {
    direct = await deeplTranslate('harbour', deeplLanguage, key)
    expect(direct.text, JSON.stringify(direct))
    // DeepL guesses the source of a lone word loosely; Dicto prefers Google's detection
    return `"harbour" → "${direct.text}" (DeepL guessed the source as ${direct.source})`
  })

  // 2. Dicto in a real browser
  extDir = mkdtempSync(join(tmpdir(), 'dicto-deepl-ext-'))
  cpSync(build, extDir, { recursive: true })
  const manifestPath = join(extDir, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  // granted here because the permission prompt can't be clicked in automation
  manifest.host_permissions = [...manifest.host_permissions, ...deeplOrigins]
  writeFileSync(manifestPath, JSON.stringify(manifest))

  profile = mkdtempSync(join(tmpdir(), 'dicto-deepl-profile-'))
  server = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(html))
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  child = spawn(
    findChrome(),
    [
      `--user-data-dir=${profile}`,
      '--remote-debugging-pipe',
      '--enable-unsafe-extension-debugging',
      '--headless=new',
      '--no-first-run',
      '--window-size=1000,700',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
  )
  const { send, onEvent } = connect(child)
  const evaluate = async (sessionId, expression) => {
    const result = await send(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      sessionId,
    )
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description)
    return result.result.value
  }

  const { id: extensionId } = await send('Extensions.loadUnpacked', { path: extDir })
  let worker
  for (let i = 0; i < 50 && !worker; i++) {
    const { targetInfos } = await send('Target.getTargets')
    worker = targetInfos.find((t) => t.type === 'service_worker' && t.url.includes(extensionId))
    if (!worker) await sleep(200)
  }
  if (!worker) throw new Error('The extension service worker did not start')
  const background = (
    await send('Target.attachToTarget', { targetId: worker.targetId, flatten: true })
  ).sessionId
  const setStorage = (items) =>
    evaluate(background, `chrome.storage.local.set(${JSON.stringify(items)})`)
  await setStorage({
    tutorialSeen: true,
    targetLanguage: target,
    translationEngine: 'deepl',
    deeplKey: key,
    deeplTargets: account.targets,
  })

  let blockGoogle = false
  onEvent((message) => {
    if (message.method !== 'Fetch.requestPaused') return
    const { requestId, request } = message.params
    const call =
      blockGoogle && request.url.includes('translate.google')
        ? send(
            'Fetch.failRequest',
            { requestId, errorReason: 'InternetDisconnected' },
            message.sessionId,
          )
        : send('Fetch.continueRequest', { requestId }, message.sessionId)
    call.catch(() => {})
  })
  await send('Fetch.enable', { patterns: [{ urlPattern: '*translate.google*' }] }, background)

  const { targetId } = await send('Target.createTarget', {
    url: `http://127.0.0.1:${server.address().port}/`,
  })
  const page = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId
  await sleep(2500)

  const popupText = `document.querySelector('.dicto-container')?.shadowRoot?.lastElementChild?.textContent ?? ''`
  const shift = { key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, modifiers: 8 }
  // the content script loads its module after the page does, so early presses can be missed
  async function lookup(id) {
    for (let attempt = 0; attempt < 6; attempt++) {
      await evaluate(
        page,
        `(() => {
          document.querySelector('.dicto-container')?.remove()
          const range = document.createRange()
          range.selectNodeContents(document.getElementById('${id}').firstChild)
          getSelection().removeAllRanges()
          getSelection().addRange(range)
        })()`,
      )
      for (let k = 0; k < 2; k++) {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', ...shift }, page)
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...shift }, page)
        await sleep(60)
      }
      for (let t = 0; t < 40; t++) {
        await sleep(500)
        const text = await evaluate(page, popupText)
        if (/Saved|In your words|Retry/.test(text)) return text
      }
    }
    throw new Error(`no popup for "${id}"`)
  }
  const card = async (text) =>
    JSON.parse(
      await evaluate(
        background,
        `chrome.storage.local.get('history').then((r) => JSON.stringify((r.history ?? []).find((i) => i.text === '${text}')?.translation ?? null))`,
      ),
    )

  await check("a lookup shows DeepL's translation with Google's details", async () => {
    const text = await lookup('harbour')
    expect(text.includes('· DeepL'), `popup reads "${text}"`)
    const saved = await card('harbour')
    expect(saved?.trans === direct.text, `saved "${saved?.trans}", DeepL said "${direct.text}"`)
    expect(saved.dict?.length || saved.definitions?.length, 'no definitions from Google')
    mkdirSync(args.out, { recursive: true })
    const shot = await send('Page.captureScreenshot', { format: 'png' }, page)
    writeFileSync(resolve(args.out, 'chrome-deepl.png'), Buffer.from(shot.data, 'base64'))
    return `"${saved.trans}", ${saved.dict?.length ?? 0} word types and ${saved.definitions?.length ?? 0} definitions from Google`
  })

  await check('DeepL alone still translates when Google is unreachable', async () => {
    blockGoogle = true
    const text = await lookup('serendipity')
    blockGoogle = false
    expect(text.includes('· DeepL'), `popup reads "${text}"`)
    const saved = await card('serendipity')
    expect(saved?.trans && !saved.definitions, `card is ${JSON.stringify(saved)}`)
    return `"serendipity" → "${saved.trans}"`
  })

  await check('Google answers when the DeepL key is rejected', async () => {
    await setStorage({ deeplKey: 'not-a-real-key:fx' })
    const text = await lookup('resilient')
    expect(!text.includes('DeepL') && /Saved/.test(text), `popup reads "${text}"`)
    const saved = await card('resilient')
    expect(saved?.trans && !saved.engine, `card is ${JSON.stringify(saved)}`)
    return `"resilient" → "${saved.trans}" from Google`
  })

  await send('Browser.close').catch(() => {})
} catch (error) {
  console.error(error.message)
  results.push(null)
} finally {
  child?.kill()
  server?.close()
  await sleep(1500)
  if (profile) rmSync(profile, { recursive: true, force: true })
  if (extDir) rmSync(extDir, { recursive: true, force: true })
}

const fatal = results.includes(null)
const failed = results.filter((ok) => ok === false).length
if (!fatal)
  console.log(failed ? `${failed} check(s) failed` : `All ${results.length} checks passed`)
process.exit(fatal ? 2 : failed ? 1 : 0)
