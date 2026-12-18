import { useEffect, useState } from 'react'

/**
 * "Geofence pulse" loading animation: a navy pin bobbing while lemon rings ripple out.
 *
 * It exists only while the page is loading: the parent renders <Loader/> until its data arrives
 * and then renders the page instead, which removes the animation immediately.
 * In-page loaders wait 250 ms before appearing, so fast loads show nothing (no flicker).
 * The full-screen one appears at once: it continues the boot animation from index.html.
 */
export default function Loader({ label = 'Loading', full = false }: { label?: string; full?: boolean }) {
  const [show, setShow] = useState(full)
  useEffect(() => {
    if (full) return
    const t = setTimeout(() => setShow(true), 250)
    return () => clearTimeout(t)
  }, [full])

  return (
    <div className={`loader${full ? ' full' : ''}`} role="status" aria-live="polite">
      {show && (
        <div className="geo-pulse" aria-hidden="true">
          <span className="ring" />
          <span className="ring" />
          <span className="ring" />
          <svg className="pin" width="44" height="44" viewBox="0 0 24 24" fill="#1E3A8A" stroke="#ffffff" strokeWidth="1.2" strokeLinejoin="round">
            <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
            <circle cx="12" cy="10" r="3" fill="#FACC15" stroke="none" />
          </svg>
        </div>
      )}
      <span className="sr-only">{label}…</span>
    </div>
  )
}
