import React from 'react'
import ReactDOM from 'react-dom/client'
import '../index.css'
import Lookup from './Lookup'

// the pages are shown in the browser's language
document.documentElement.lang = chrome.i18n.getUILanguage()

ReactDOM.createRoot(document.getElementById('app')).render(
  <React.StrictMode>
    <Lookup />
  </React.StrictMode>,
)
