import { useEffect, useState } from 'react'

/**
 * "Add to Home Screen / desktop" support.
 * Chrome, Edge and Samsung Internet fire `beforeinstallprompt`, which lets us show their install
 * dialog from our own button. Safari (iPhone, iPad, Mac) has no such event, so we show steps instead.
 * The event can fire before React starts, so it's captured as soon as this module loads.
 */
interface BIPEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let deferred: BIPEvent | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((f) => f())

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as BIPEvent; notify() })
  window.addEventListener('appinstalled', () => { deferred = null; notify() })
}

export type Platform =
  | 'ios-safari' | 'ios-other' | 'android' | 'mac-safari' | 'desktop' | 'firefox-desktop' | 'in-app'

export function detectPlatform(): Platform {
  const ua = navigator.userAgent
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  if (/FBAN|FBAV|Instagram|Snapchat|Line\/|TikTok|musical_ly|Twitter|WhatsApp/i.test(ua)) return 'in-app'
  if (ios) return /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua) ? 'ios-other' : 'ios-safari'
  if (/Android/.test(ua)) return 'android'
  if (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg|Firefox/.test(ua)) return 'mac-safari'
  if (/Firefox/.test(ua)) return 'firefox-desktop'
  return 'desktop'
}

export function isInstalled() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: window-controls-overlay)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

export function useInstall() {
  const [, force] = useState(0)
  useEffect(() => {
    const f = () => force((n) => n + 1)
    listeners.add(f)
    const mq = window.matchMedia('(display-mode: standalone)')
    mq.addEventListener?.('change', f)
    return () => { listeners.delete(f); mq.removeEventListener?.('change', f) }
  }, [])
  return {
    installed: isInstalled(),
    platform: detectPlatform(),
    /** true when the browser can show its own install dialog right now */
    canPrompt: !!deferred,
    async prompt() {
      if (!deferred) return false
      const e = deferred
      await e.prompt()
      const { outcome } = await e.userChoice
      deferred = null; notify()
      return outcome === 'accepted'
    },
  }
}
