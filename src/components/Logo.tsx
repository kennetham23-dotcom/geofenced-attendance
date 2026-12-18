import { useState } from 'react'

/**
 * School of Engineering Sciences logo.
 * Put the official logo file at public/ses-logo.png (PNG or SVG renamed) and it appears everywhere.
 * Until then a neutral location-pin mark is shown.
 */
export default function Logo({ size }: { size?: 'lg' }) {
  const [missing, setMissing] = useState(false)
  return (
    <div className={`logo${size === 'lg' ? ' lg' : ''}`}>
      {missing ? (
        <svg width={size === 'lg' ? 34 : 22} height={size === 'lg' ? 34 : 22} viewBox="0 0 24 24" fill="none" stroke="#1E3A8A"
          strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Geo-Attendance">
          <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" fill="#FACC15" />
        </svg>
      ) : (
        <img src="/ses-logo.png" alt="School of Engineering Sciences, University of Ghana" onError={() => setMissing(true)} />
      )}
    </div>
  )
}
