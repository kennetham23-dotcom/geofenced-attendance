# Builds the Geo-Attendance icon SVGs. Mark: white location pin with a lemon "check-in" badge,
# standing in a dashed lemon geofence ring, on a navy tile.
NAVY, NAVY2, LEMON, WHITE = '#1E3A8A', '#14286B', '#FACC15', '#FFFFFF'

def mark(scale=1.0):
    # drawn on a 512 canvas around the centre, then scaled about (256,256)
    return f'''<g transform="translate(256 256) scale({scale}) translate(-256 -256)">
  <ellipse cx="256" cy="372" rx="150" ry="46" fill="{LEMON}" fill-opacity=".18"/>
  <ellipse cx="256" cy="372" rx="150" ry="46" fill="none" stroke="{LEMON}" stroke-width="12" stroke-dasharray="30 20" stroke-linecap="round"/>
  <ellipse cx="256" cy="376" rx="44" ry="13" fill="#0B1A47" fill-opacity=".45"/>
  <path d="M256 96c-62 0-112 50-112 112 0 80 112 166 112 166s112-86 112-166c0-62-50-112-112-112z" fill="{WHITE}"/>
  <circle cx="256" cy="208" r="64" fill="{LEMON}"/>
  <path d="M224 210l22 22 42-46" fill="none" stroke="{NAVY}" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>
</g>'''

def svg(rounded, scale):
    bg = f'<rect width="512" height="512" {"rx=\"112\"" if rounded else ""} fill="url(#g)"/>'
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2447A8"/><stop offset="1" stop-color="{NAVY2}"/></linearGradient></defs>
{bg}
{mark(scale)}
</svg>'''

open('icon.svg','w').write(svg(True, 1.1))          # favicon / "any" (rounded tile)
open('icon-square.svg','w').write(svg(False, 1.1))  # apple-touch-icon (iOS rounds it)
open('icon-maskable.svg','w').write(svg(False, 0.86))# Android adaptive: keep inside the safe circle
