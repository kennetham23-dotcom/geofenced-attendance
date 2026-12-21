import { useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

const KEY = 'ga-menu-open'
const isPhone = () => window.matchMedia('(max-width: 820px)').matches

/**
 * Left menu state. On wide screens the menu is docked and remembers whether it was closed.
 * On phones (and when `overlay` is set) it slides over the page and closes after each tap.
 */
export function useMenu(overlay = false) {
  const [phone, setPhone] = useState(isPhone)
  const floating = overlay || phone
  const [open, setOpen] = useState(() => !floating && localStorage.getItem(KEY) !== '0')
  const { pathname } = useLocation()

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 820px)')
    const on = () => setPhone(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  // switching between phone and desktop width: closed on phones, remembered state on desktop
  useEffect(() => { setOpen(!floating && localStorage.getItem(KEY) !== '0') }, [floating])
  // a floating menu closes when you move to another page
  useEffect(() => { if (floating) setOpen(false) }, [pathname])
  useEffect(() => {
    if (!floating || !open) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [floating, open])

  function toggle() {
    setOpen((o) => {
      if (!floating) try { localStorage.setItem(KEY, o ? '0' : '1') } catch { /* private mode */ }
      return !o
    })
  }
  return { open, floating, toggle, close: () => setOpen(false) }
}

export function Burger({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`burger${open ? ' open' : ''}`} onClick={onClick}
      aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} aria-controls="app-menu">
      <span /><span /><span />
    </button>
  )
}

export function Drawer({ open, floating, onClose, children }: { open: boolean; floating: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <>
      {floating && <div className={`scrim${open ? ' on' : ''}`} onClick={onClose} aria-hidden="true" />}
      <nav id="app-menu" aria-label="Main" className={`drawer${floating ? ' float' : ''}${open ? ' open' : ''}`}>
        {children}
      </nav>
    </>
  )
}
