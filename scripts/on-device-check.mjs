import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values: args } = parseArgs({
  options: {
    out: { type: 'string', default: 'qa/probe' },
    help: { type: 'boolean', short: 'h', default: false },
  },
})

if (args.help) {
  console.log(`Checks the on-device fallback in installed Google Chrome, with every Google request blocked.

  --out DIR   where the screenshot goes (default qa/probe)

Steps: a lookup fails and offers "Translate on device"; a real click downloads the
language model and translates and saves the word; a second word then translates
on the device without a click.
Needs Google Chrome (set CHROME_STABLE_PATH to override). Chrome for Testing can't
download on-device models, so probe.mjs can't cover this. Branded Chrome ignores
--load-extension, so the extension is loaded through CDP over --remote-debugging-pipe.
The first run downloads the French-Vietnamese model, about a minute at most.
Exits 1 when a check fails, 2 when the check cannot run.`)
  process.exit(0)
}

const chromePath =
  process.env.CHROME_STABLE_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const build = resolve('build/chrome')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"></head>
<body style="font:18px/1.6 Georgia,serif;margin:48px">
<p>Les bateaux attendaient dans le <span id="port">port</span> toute la <span id="nuit">nuit</span>.</p>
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
  if (!existsSync(chromePath)) throw new Error(`No Google Chrome at ${chromePath}`)
  if (!existsSync(join(build, 'manifest.json'))) throw new Error('Run `pnpm build` first.')

  extDir = mkdtempSync(join(tmpdir(), 'dicto-on-device-ext-'))
  cpSync(build, extDir, { recursive: true })
  profile = mkdtempSync(join(tmpdir(), 'dicto-on-device-profile-'))
  server = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(html))
  await new Promise((r) => server.listen(0, '127.0.0.1', r))

  child = spawn(
    chromePath,
    [
      `--user-data-dir=${profile}`,
      '--remote-debugging-pipe',
      '--enable-unsafe-extension-debugging',
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=900,600',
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
  await evaluate(
    background,
    `chrome.storage.local.set({ tutorialSeen: true, targetLanguage: 'vi' })`,
  )

  // fail every Google request, as if Google were unreachable
  let blocked = 0
  onEvent((message) => {
    if (message.method !== 'Fetch.requestPaused') return
    blocked++
    send(
      'Fetch.failRequest',
      { requestId: message.params.requestId, errorReason: 'InternetDisconnected' },
      message.sessionId,
    ).catch(() => {})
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
  async function lookup(id, settled) {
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
      await send('Page.bringToFront', {}, page)
      for (let k = 0; k < 2; k++) {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', ...shift }, page)
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...shift }, page)
        await sleep(60)
      }
      for (let t = 0; t < 30; t++) {
        await sleep(500)
        const text = await evaluate(page, popupText)
        if (settled(text)) return text
      }
    }
    throw new Error(`no popup for "${id}"`)
  }
  const savedCard = async (text) =>
    JSON.parse(
      await evaluate(
        background,
        `chrome.storage.local.get('history').then((r) => JSON.stringify((r.history ?? []).find((i) => i.text === '${text}') ?? null))`,
      ),
    )

  await check('a failed lookup offers to translate on the device', async () => {
    const text = await lookup('port', (t) => t.includes('Retry'))
    expect(text.includes('Translate on device'), `popup reads "${text}"`)
    expect(blocked > 0, 'no Google request was blocked')
    return text.replace('Translate on device', '').replace('Retry', '').trim()
  })

  await check('a click downloads the model, then translates and saves', async () => {
    const button = JSON.parse(
      await evaluate(
        page,
        `(() => {
          const button = [...document.querySelector('.dicto-container').shadowRoot.querySelectorAll('button')]
            .find((b) => b.textContent === 'Translate on device')
          const r = button.getBoundingClientRect()
          return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 })
        })()`,
      ),
    )
    const started = Date.now()
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await send(
        'Input.dispatchMouseEvent',
        { type, ...button, button: 'left', clickCount: 1 },
        page,
      )
    }
    let text = ''
    while (Date.now() - started < 120000 && !/Saved|can't/.test(text)) {
      await sleep(500)
      text = await evaluate(page, popupText)
    }
    expect(text.includes('Translated on this device'), `popup reads "${text}"`)
    const card = await savedCard('port')
    expect(card?.translation.onDevice && card.srs, `card is ${JSON.stringify(card)}`)
    return `"port" → "${card.translation.trans}" in ${Math.round((Date.now() - started) / 1000)}s`
  })

  await check('the next word translates on the device without a click', async () => {
    const text = await lookup('nuit', (t) => /Saved|Retry/.test(t))
    expect(text.includes('Translated on this device'), `popup reads "${text}"`)
    const card = await savedCard('nuit')
    expect(card?.translation.onDevice, `card is ${JSON.stringify(card)}`)
    mkdirSync(args.out, { recursive: true })
    const shot = await send('Page.captureScreenshot', { format: 'png' }, page)
    writeFileSync(resolve(args.out, 'chrome-on-device.png'), Buffer.from(shot.data, 'base64'))
    return `"nuit" → "${card.translation.trans}"`
  })

  await send('Browser.close').catch(() => {})
} catch (error) {
  console.error(error.message)
  results.push(null)
} finally {
  child?.kill()
  server?.close()
  await sleep(2000)
  if (profile) rmSync(profile, { recursive: true, force: true })
  if (extDir) rmSync(extDir, { recursive: true, force: true })
}

const fatal = results.includes(null)
const failed = results.filter((ok) => ok === false).length
if (!fatal)
  console.log(failed ? `${failed} check(s) failed` : `All ${results.length} checks passed`)
process.exit(fatal ? 2 : failed ? 1 : 0)
