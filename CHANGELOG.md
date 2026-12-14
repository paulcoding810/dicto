# CHANGELOG

```txt
Summary
  1. document grouping follow 'SemVer2.0' protocol
  2. use 'PATCH' as a minimum granularity
  3. use concise descriptions
  4. type: feat \ fix \ update \ perf \ remove \ docs \ chore
  5. version timestamp follow the yyyy.MM.dd format
```

## 2.1.0 [2026.12.14]

- feat: Space or Enter rates Good once the answer is showing
- feat: undo the last rating or removal with Z or the Undo link
- feat: R plays the word during review; optional setting to speak each card automatically
- feat: remove a word straight from its review card
- feat: "Forgot it" in the popup brings a learned word back into your reviews
- feat: Review shows words reviewed today and your streak
- feat: select and delete several words at once in Words, with one Undo for all
- feat: filter Words by language when you learn more than one
- feat: lookups that fail say why (offline, rate-limited, Google error) and offer Retry
- update: import keeps whichever copy of a shared word was reviewed most recently and reports new, updated and unchanged words
- update: stronger text contrast in the light theme, meeting WCAG AA
- update: the delete button in Words is always visible
- update: new icon color
- fix: punctuation selected next to a word ("harbour,", "word...", "bonjour !") no longer creates a duplicate card

## 2.0.0 [2026.12.12]

- feat: spaced-repetition reviews with Again / Hard / Good / Easy ratings and keyboard shortcuts
- feat: due-word count on the toolbar icon
- feat: new app page with Review, Words and Settings tabs
- feat: search, filter by status, sort and JSON import for saved words
- feat: settings for voice, new words per day, tutorial replay and progress reset
- feat: popup save footer with Undo, Save for skipped words, and language pair
- feat: dark mode for the popup and app page
- update: redesigned popup with one speaker button that falls back to the browser voice
- update: existing history becomes review cards, 20 new words per day
- update: looking a word up again keeps its review progress
- remove: flip-card history grid
- remove: 1000-word history cap; Chrome gets unlimited storage so saved words are never dropped
- feat: double Shift works in text fields and editable text, but never in password fields
- fix: selections of several sentences are translated in full
- fix: popup stays clear of the page scrollbar
- feat: new users choose their language in the tutorial, defaulting to the browser language
- fix: capitals in the selection are kept, so names and German nouns stay correct

## 1.1.0 [2026.10.28]

- update: translate with double Shift instead of a single Shift press
- feat: one-time tutorial for new and upgrading users
- feat: popup shows loading and error states
- feat: close popup with Esc or the close button
- feat: delete history items from a hover button, with undo
- fix: popup stays inside the viewport
- fix: crash when pressing Shift with no selection
- fix: stacked popups and leaked React roots
- fix: concurrent history saves overwriting each other
- fix: sanitize example sentences instead of injecting HTML
- update: repeated words move to the top of history instead of duplicating
- update: history capped at 1000 words
- remove: swipe-to-delete
- remove: sending Google cookies with translation requests

## 0.0.0 [2025.02.12]

- feat: initial
- feat: generator by ![create-chrome-ext](https://github.com/guocaoyi/create-chrome-ext)
