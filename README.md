[![Badge Commits]][Commit Rate]
[![Badge Issues]][Issues]
[![Badge License]][License]
[![Badge Mozilla]][Mozilla]
[![Badge Chrome]][Chrome]

---

<h1 align="center">
<sub>
<img src="public/img/logo-48.png" height="38" width="38">
</sub>
Dicto
</h1>

---

<p align="center">
<a href="https://addons.mozilla.org/en-GB/firefox/addon/dicto/"><img src="https://github.com/user-attachments/assets/367d2135-5be8-41ec-8ce1-889694536f1a" alt="Get Dicto for Firefox"></a>
<a href="https://chromewebstore.google.com/detail/dicto/ambnmdgaiocfelchoinkehiimnhfdoog"><img src="https://github.com/user-attachments/assets/b22aca2c-9bd2-4774-b650-8d02a31c4935" alt="Get Dicto for Chromium"></a>
</p>

---

A Chrome/Firefox extension to translate words as you read and learn them with spaced repetition

---

### Usage

1. Select a word or sentence on any page, in a text field, or in an editor.
2. Press **Shift twice** to see the translation. Words and phrases are saved for review; whole sentences are only translated, with a **Save** button if you want to keep one.
3. Hold **Ctrl / Cmd / Opt** while pressing Shift twice to translate without saving.
4. Or right-click the selection and choose **Translate with Dicto**. This also works on pages where double Shift can't, such as PDFs.
5. Wrong language? Click the language in the popup (**EN ▾**) to translate the word from another one.
6. Want a different meaning? Click one of the dictionary meanings in the popup to learn that one instead, or type your own in **Words**.
7. Met a saved word again and forgot it? Click **Forgot it** in the popup to review it again soon.
8. The number on the Dicto icon shows words due today. Click it, or press **Alt+Shift+D** (**Ctrl+Shift+D** on Mac), to review them.

Dicto saves the sentence and page where you met each word and shows them when you review it. The interface follows your browser language (English or Vietnamese). **Settings** lists all the shortcuts. Offline? Choose **Save for later** in the popup and Dicto looks the word up once you're back online.

#### Review shortcuts

| Key           | Action                             |
| ------------- | ---------------------------------- |
| Space / Enter | Show the answer, then rate it Good |
| 1 – 4         | Rate Again / Hard / Good / Easy    |
| Z             | Undo the last rating or removal    |
| R             | Play the word                      |

Easy words come back less often, and forgotten ones come back soon. Review also shows how many words you reviewed today and your streak. Set a daily goal in Settings to work through a backlog bit by bit, pick one language to review when you learn several, and choose **Learn more today** when you want more than the daily limit of new words.

#### Translation sources

Dicto uses Google Translate. In Settings you can switch to DeepL with your own free or Pro API key; Google still supplies the dictionary details. If Google is unavailable, Chrome's built-in on-device translator is used where the browser has it.

#### Managing words

In **Words** you can search (accents and tone marks are optional), filter by status, language or **Often forgotten**, add a word you met outside the browser, fix a word's language, select several words to delete them at once, and export or import your list. Besides Dicto exports, you can import a plain word list: one word per line, optionally followed by a meaning after a comma, semicolon or tab. Dicto looks those words up in the background in the language you confirm. Import merges with what you have: for words on both sides it keeps the copy reviewed most recently, so you can move between Chrome and Firefox. To import someone else's list, choose **New words to learn** so their progress isn't copied. Any import can be undone.

### Screenshots

| Features    | Screenshot                                                                                                                                      |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Translation | <img width="1280" height="800" alt="dicto_translation" src="https://github.com/user-attachments/assets/3ac39ddf-368e-4f6f-b453-47ea08dfb9ef" /> |
| History     | <img width="1280" height="800" alt="dicto_history" src="https://github.com/user-attachments/assets/c2cd53fa-9c94-4197-bb9c-50727e8632ca" />     |

## Developing

```shell
cd dicto
pnpm dev
```

### Chrome Extension Developer Mode

1. set your Chrome browser 'Developer mode' up
2. click 'Load unpacked', and select `dicto/build/chrome` folder

### Firefox Extension Developer Mode

1. Build your project firstly by running `pnpm build:firefox`
2. Open Firefox and go to `about:debugging#/runtime/this-firefox`
3. Click on 'Load Temporary Add-on' and select `dicto/build/firefox` folder

## Testing

```shell
pnpm test           # unit tests (Vitest + jsdom)
pnpm probe          # real Chrome: upgrade from v1.0.2, badge, translate, audio, review
pnpm probe:firefox  # the same in Firefox Developer Edition or Nightly
pnpm probe:on-device  # branded Chrome: the on-device translation fallback
pnpm probe:deepl      # DeepL with a real key from DEEPL_API_KEY in .env.local
```

The probe installs an old release, seeds history, upgrades to the current build and checks it in a real browser, saving screenshots to `qa/probe/`. It needs Chrome for Testing (`npx playwright install chromium`, or set `CHROME_PATH`; branded Chrome ignores `--load-extension`) and network access for Google Translate. Run `node scripts/probe.mjs --help` for options such as `--headed` and `--from <git ref>`.

## Packing

```shell
pnpm zip # for chrome
or
pnpm zip:firefox # for firefox
```

### Reproducing a release build

Release builds are bundled and minified. To rebuild one from source, for example for an add-on store review, check out the release tag and run:

```shell
pnpm install --frozen-lockfile
pnpm build           # Chrome, output in build/chrome
pnpm build:firefox   # Firefox, output in build/firefox
```

This matches what the release workflow runs, on Node.js 22 and pnpm 9.

## Releasing

1. Bump `version` in `package.json` and add a `## x.y.z [yyyy.MM.dd]` section to `CHANGELOG.md`. The release fails without it, and AMO needs a version higher than the one it already has.
2. Tag and push: `git tag vX.Y.Z && git push origin vX.Y.Z`. The Release workflow builds both zips, publishes a GitHub release with the changelog section as notes, then runs "Publish to stores". That uploads the Chrome zip to the Chrome Web Store and submits the Firefox zip, with its source, for AMO review. There is no draft step, so check the version and changelog before tagging. AMO review can take days, and AMO never accepts a version number twice.

The workflow can also be run by hand from the Actions tab, with `mode` set to `publish`, `upload` (Chrome upload only, not published) or `check-credentials` (tests the Chrome secrets, no tag needed). Run `check-credentials` once before the first release.

### Store secrets

| Secret                                     | Where it comes from                                                                                                                                                                                                                             |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CHROME_PUBLISHER_ID`                      | Chrome Web Store developer dashboard → Account                                                                                                                                                                                                  |
| `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET` | Google Cloud → Credentials → OAuth client ID → **Web application**, with `https://developers.google.com/oauthplayground` as an authorized redirect URI and the Chrome Web Store API enabled                                                     |
| `CHROME_REFRESH_TOKEN`                     | [OAuth 2.0 Playground](https://developers.google.com/oauthplayground): under settings tick “Use your own OAuth credentials” and enter the client, authorize `https://www.googleapis.com/auth/chromewebstore`, then exchange the code for tokens |
| `AMO_API_KEY`, `AMO_API_SECRET`            | addons.mozilla.org → Developer Hub → Manage API Keys                                                                                                                                                                                            |

Set the OAuth consent screen to **In production**, or the refresh token expires after 7 days. A token unused for 6 months is also revoked.

---

Generated by [gen-ext](https://github.com/paulcoding810/gen-ext)

<!----------------------------------[ Badges ]--------------------------------->

[Mozilla]: https://addons.mozilla.org/addon/dicto
[Chrome]: https://chromewebstore.google.com/detail/dicto/ambnmdgaiocfelchoinkehiimnhfdoog
[License]: https://raw.githubusercontent.com/paulcoding810/dicto/refs/heads/main/LICENSE
[Commit Rate]: https://github.com/paulcoding810/dicto/commits/main
[Issues]: https://github.com/paulcoding810/dicto/issues
[Badge Commits]: https://img.shields.io/github/commit-activity/m/paulcoding810/dicto?label=Commits
[Badge Mozilla]: https://img.shields.io/amo/v/dicto
[Badge Chrome]: https://img.shields.io/chrome-web-store/v/ambnmdgaiocfelchoinkehiimnhfdoog
[Badge License]: https://img.shields.io/badge/License-MIT-yellow.svg
[Badge Issues]: https://img.shields.io/github/issues/paulcoding810/dicto/issues
