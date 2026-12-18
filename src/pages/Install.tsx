import { useState, type ReactNode } from 'react'
import { useInstall, type Platform } from '../lib/install'
import { Dots, Download, PlusSquare, Share } from '../components/Icons'

const APP_URL = 'https://geofenced-attendance.vercel.app'

type Steps = { title: string; steps: ReactNode[] }

const GUIDES: Record<'iphone' | 'android' | 'computer' | 'mac', Steps> = {
  iphone: {
    title: 'iPhone or iPad',
    steps: [
      <>Open <b>{APP_URL.replace('https://', '')}</b> in <b>Safari</b>. If it opened inside WhatsApp or another app, tap <b>⋯</b> or the compass icon and choose <b>Open in Safari</b> first.</>,
      <>Tap the <b>Share</b> button <Share size={16} /> at the bottom of the screen (on iPad it's at the top).</>,
      <>Scroll down and tap <b>Add to Home Screen</b> <PlusSquare size={16} />. If you don't see it, tap <b>Edit Actions</b> at the bottom of the list and add it.</>,
      <>Keep the name <b>Geo-Attend</b> and tap <b>Add</b>. The icon appears on your Home Screen. Open the app from there from now on.</>,
    ],
  },
  android: {
    title: 'Android phone',
    steps: [
      <>Open <b>{APP_URL.replace('https://', '')}</b> in <b>Chrome</b> (or Samsung Internet).</>,
      <>Tap the <b>Install app</b> button on this page if you see it. Otherwise tap the <b>three dots</b> <Dots size={16} /> at the top right.</>,
      <>Tap <b>Install app</b> or <b>Add to Home screen</b>, then <b>Install</b>.</>,
      <>Geo-Attend appears on your Home screen and in your app list.</>,
    ],
  },
  computer: {
    title: 'Windows, Chromebook or Linux computer',
    steps: [
      <>Open <b>{APP_URL.replace('https://', '')}</b> in <b>Chrome</b> or <b>Microsoft Edge</b>.</>,
      <>Click the <b>Install app</b> button on this page, or the install icon <Download size={16} /> at the right end of the address bar.</>,
      <>Click <b>Install</b>. Geo-Attend opens in its own window and gets a desktop and Start menu shortcut. You can pin it to the taskbar.</>,
    ],
  },
  mac: {
    title: 'Mac',
    steps: [
      <>In <b>Safari</b>: open the site, then choose <b>File → Add to Dock</b> (or the Share button → <b>Add to Dock</b>) and click <b>Add</b>. Needs macOS Sonoma or newer.</>,
      <>In <b>Chrome</b> or <b>Edge</b>: click the <b>Install app</b> button on this page, or the install icon <Download size={16} /> in the address bar, then <b>Install</b>.</>,
      <>Geo-Attend appears in your Dock and Applications folder.</>,
    ],
  },
}

function guideFor(p: Platform): keyof typeof GUIDES {
  if (p === 'ios-safari' || p === 'ios-other') return 'iphone'
  if (p === 'android') return 'android'
  if (p === 'mac-safari') return 'mac'
  return 'computer'
}

function Guide({ g, open }: { g: Steps; open?: boolean }) {
  return (
    <details className="card install-guide" open={open}>
      <summary>{g.title}</summary>
      <ol>{g.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
    </details>
  )
}

export default function Install() {
  const { installed, platform, canPrompt, prompt } = useInstall()
  const [done, setDone] = useState(false)
  const [copied, setCopied] = useState(false)
  const mine = guideFor(platform)

  async function share() {
    const url = `${APP_URL}/install`
    const text = 'Install Geo-Attendance on your phone or computer:'
    if (navigator.share) return navigator.share({ title: 'Geo-Attendance', text, url }).catch(() => {})
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    catch { window.prompt('Copy this link:', url) }
  }

  return (
    <div className="install-page">
      <div className="card narrow stack" style={{ textAlign: 'center', alignItems: 'center', padding: 24 }}>
        <img src="/icon-192.png" width="88" height="88" alt="" style={{ borderRadius: 22, boxShadow: 'var(--shadow)' }} />
        <h1 style={{ margin: 0 }}>Install Geo-Attendance</h1>
        <p className="muted small" style={{ margin: 0 }}>Put Geo-Attend on your Home Screen or desktop. It opens full screen like a normal app, so checking in to class is one tap away.</p>

        {installed ? (
          <div className="pill ok">Already installed. You're using the app ✓</div>
        ) : done ? (
          <div className="pill ok">Installed ✓ Look for Geo-Attend on your Home Screen or desktop.</div>
        ) : canPrompt ? (
          <button className="primary big" style={{ width: '100%' }} onClick={async () => setDone(await prompt())}>
            <Download size={18} /> Install app
          </button>
        ) : platform === 'in-app' ? (
          <div className="error small" style={{ textAlign: 'left' }}>
            You opened this inside another app (like WhatsApp or Instagram), which can't install apps.
            Tap the <b>⋯</b> menu and choose <b>Open in browser</b> (Safari on iPhone, Chrome on Android), then follow the steps below.
          </div>
        ) : platform === 'ios-other' ? (
          <div className="card small" style={{ background: 'var(--tint)', boxShadow: 'none', textAlign: 'left' }}>
            Works best from <b>Safari</b>. In Chrome on iPhone, tap the Share button <Share size={14} /> next to the address bar, then <b>Add to Home Screen</b>.
          </div>
        ) : platform === 'firefox-desktop' ? (
          <div className="card small" style={{ background: 'var(--tint)', boxShadow: 'none', textAlign: 'left' }}>
            Firefox on computers can't install apps. Open this page in <b>Chrome</b> or <b>Microsoft Edge</b> instead.
          </div>
        ) : null}

        <a href="/" className="linklike small">{installed ? 'Back to the app' : 'Continue in the browser'}</a>
      </div>

      {!installed && (
        <div className="narrow stack" style={{ margin: '0 auto' }}>
          <h2 style={{ margin: '8px 4px 0' }}>Steps for your device</h2>
          <Guide g={GUIDES[mine]} open />
          <h2 style={{ margin: '8px 4px 0' }}>Other devices</h2>
          {(Object.keys(GUIDES) as (keyof typeof GUIDES)[]).filter((k) => k !== mine).map((k) => <Guide key={k} g={GUIDES[k]} />)}
        </div>
      )}

      <div className="narrow" style={{ margin: '0 auto', textAlign: 'center' }}>
        <button className="linklike small" onClick={share}>{copied ? 'Link copied ✓' : 'Share these install steps with your class'}</button>
      </div>
    </div>
  )
}
