# Geo-Attendance

Location-verified class attendance. A lecturer starts a session from the classroom; students check in from their phone browser. A check-in only counts if **all** of these pass, and they are checked on the server (`public.check_in` in Supabase), not in the browser:

| Check | Rule |
|---|---|
| Time window | Session must be open (`starts_at` to `ends_at`) |
| Location | Phone GPS within the session radius (default 50 m) and GPS accuracy no worse than ±100 m |
| Rotating code | 6-digit code that changes every 30 s, shown as a QR on the lecturer's screen. Codes stay valid for about 2 minutes |
| Selfie | A photo uploaded to the student's private folder, kept for the lecturer to review |
| Face match | Every check-in selfie must match the student's 3 registered face photos (front, left, right) |

Built for the **University of Ghana, Legon** campus only.

### Campus map
- The official campus outline and about 270 named campus buildings (lecture halls, departments, halls, libraries), about 200 of them with footprints, come from OpenStreetMap. They're copied into Supabase (`campus_places`, `campus_meta`) by the `campus-sync` Edge Function, so the map and search don't depend on OpenStreetMap being up.
- Lecturers **tap a building** (or search "JQB", "Great Hall", "N Block"…) to set the venue. The check-in circle is sized to the building automatically, and the slider adjusts it.
- Outside the campus is greyed out and can't be picked. The database enforces the same rule against the real outline (`public.on_ug_campus`, with 50 m tolerance), not only the bounding box.
- The student check-in page shows the class area and the student's position. The lecturer's live page shows where each student checked in.
- **Refresh campus data** (e.g. after OpenStreetMap edits): open `https://fuxlcxrouvaszqzcwpln.supabase.co/functions/v1/campus-sync` in a browser. It runs at most once an hour.

Stack: React + Vite (installable PWA) + Leaflet maps (Esri satellite and OpenStreetMap, no API key) + Supabase (Postgres, Auth, Storage). Backend project: `geo-attendance` (`fuxlcxrouvaszqzcwpln`).

## Design & logo

The design is "Campus Fresh": navy #1E3A8A and lemon #FACC15 on a soft blue-grey background, Plus Jakarta Sans, and rounded cards. It's defined in `src/index.css`.

**School of Engineering Sciences logo:** `public/ses-logo.png` (256 px, transparent corners). It appears on the sign-in screen, in the student header and in the lecturer sidebar. If the file is missing, a neutral pin mark is shown instead (`src/components/Logo.tsx`). Replace the file to update it everywhere.

## Run locally

```bash
npm install
npm run dev -- --host     # open the https/LAN URL on your phone
```

The Supabase project (`geo-attendance`) is pinned in `src/lib/supabase.ts`. The publishable key is safe to ship in the browser. No environment variables are needed.

**Geolocation and camera only work over HTTPS** (or on `localhost`). To test on a phone, deploy (below) or use a tunnel such as `npx localtunnel --port 5173`.

## Deploy (Vercel or Netlify, free)

1. Push this folder to GitHub, import it into Vercel or Netlify (framework: Vite, build `npm run build`, output `dist`).
2. No environment variables are needed.
3. In Supabase → Authentication → URL Configuration, set **Site URL** to your deployed URL so confirmation emails link back to it.

SPA routing is handled by `vercel.json` and `public/_redirects`.

## Student sign-in and face check

Students tap **Student** and type their index number. There's no email, password or phone lock, so it works on any phone or browser.

- The number must be on `public.student_roster` (93 students imported from the AFPEN roster). The `student-login` Edge Function checks it and returns a one-time token that the app exchanges for a session.
- **Face setup (once):** the first time a student opens the app, the front camera guides them through 3 reference photos: **look straight, turn left, turn right**. Each photo is taken automatically when the face is centred at the right angle. If a browser blocks the live camera, the student takes the same 3 photos with the camera button instead.
- **Every check-in** needs a selfie. On the phone, each photo is turned into a 128-number face descriptor by the open-source face-recognition model (`@vladmandic/face-api`, models in `public/models`). The server (`public.check_in`) only accepts the check-in if the selfie is within **0.50** of one of the student's reference faces. In testing, the same person scored 0.14–0.28 and the closest two different people 0.595. The 3 setup photos must all be within 0.60 of each other (`enroll_face`).
- **Liveness at check-in:** the check-in selfie uses the live camera and a random challenge (blink, or turn the head), then takes the photo. If the live camera is blocked, a normal photo is still accepted but the check-in is flagged *No live face check*.
- **Suspicious check-in flags** (set by `check_in`, shown on the live page): face match borderline (distance over 0.42), no live face check, weak GPS (over ±50 m), GPS suspiciously exact (under ±3 m, typical of fake-GPS apps), at the edge of the area, and same spot as another student (identical coordinates).
- **Duplicate faces:** face setup (`enroll_face`) refuses a face that already matches another student's registered face, and check-in (`check_in`) flags *Same face as another student* when a selfie matches someone already checked in to that session. Both are recorded in `face_alerts` and shown to the lecturer as **Face alerts** on the course page (`course_face_alerts`).
- **End-of-class check:** lecturers set a class length when starting a session. In the last 10 minutes of class, students see *Confirm you're still in class* and repeat location and face (`confirm_stay`). The live page shows *Stayed* or *Left early* for each student.
- Lecturers see each student's reference photo on the course page and can tap **Reset face** to make them set it up again.
- Adding students: insert rows into `student_roster` (Supabase table editor or SQL).

Limits to state in a report: the face model runs on the student's phone, so a skilled attacker could send fake face data. A clear printed photo of the real student could also pass, because there is no liveness check beyond the guided head turns at setup. All check-in selfies are stored so lecturers can spot-check them. Whoever completes face setup first for an index number owns it until a lecturer resets it.

## Roles

Students sign in by index number (above). Staff create an account on the **Lecturer / staff** tab. To make a lecturer or admin, run this in the Supabase SQL editor:

```sql
update public.profiles set role = 'admin'
where id = (select id from auth.users where email = 'you@example.com');
```

After that, an admin can promote others from the app or with `select set_user_role('lecturer@uni.edu', 'lecturer');`.

## How a class works

1. Lecturer → create course → share the **join code**. Students enter it on their home screen.
2. Open the course and set the class location on the map: search for the building, tap the classroom, or use **Use my current location**. Drag the slider to set the check-in radius, then tap **Start session & show QR** and project the live page. Named rooms (e.g. "JQB 23") are saved as shared campus venues. They appear as labelled pins for every lecturer and can be picked with one tap.
3. Students scan the QR with their phone camera. It opens the check-in page with the code already filled in. A map shows the class area and their position. They take a selfie and tap **Check in**.
4. The live page lists who's present, with selfie, distance and GPS accuracy. **Export CSV** on the course page gives a register (P/A per session plus a percentage).

## Database

| Table | Purpose |
|---|---|
| `profiles` | name, ID number, role, bound device |
| `courses`, `enrollments` | courses and who is in them |
| `venues` | saved classroom locations, reused when starting sessions |
| `sessions` | one class meeting: location, radius, time window, secret for the rotating code |
| `attendance` | one row per student per session, with position, distance, device and selfie path |

Every table uses row-level security. Students see only their own data, and lecturers see only their own courses. Clients can't write attendance directly, change their own role or device, or read the code secret.

## Known limits (worth stating in a project report)

- **GPS spoofing:** a rooted or jailbroken phone with a fake-GPS app can send a false location. The rotating code and the selfie make this much harder, because the student must also see the screen in the room and show their face.
- **Device binding is per browser:** clearing site data, using private mode or switching browsers creates a new device ID, which gets refused until the lecturer resets it. That is deliberate, but it's not hardware-level.
- **Indoor GPS** can be ±20–60 m. Use a 50–100 m radius in large buildings.
- Selfies are stored but not face-matched automatically. Adding face matching is a natural next feature.


## Lecturer accounts

- **Invite link (instant):** an admin opens **Lecturers** in the sidebar, creates an invite link (one use, 7 days) and sends it, for example on WhatsApp. Opening `/join/<code>` shows the staff sign-up form; the new account is a lecturer straight away.
- **Sign up and approve:** anyone can create an account on the *Lecturer / staff* tab. Supabase emails a confirmation link (redirects to the app root); the account starts as `pending` and sees only a *Waiting for approval* screen until an admin taps **Approve** (or **Reject**, which deletes it).
- Sign-up goes through the `staff-signup` edge function, which creates an already-confirmed account, so no confirmation email is sent. Only addresses created by `student-login` ever become students; every other new account starts as `pending`.
- Admins can also **Remove access** from a lecturer; their courses stay but they can't open them until approved again.
- **Forgotten passwords:** there are no emails, so the lecturer contacts the admin. On **Lecturers**, the admin taps **Reset password** next to their name, which makes a one-time link (24 hours; any older link for that person stops working). Opening `/reset/<code>` lets them choose a new password and signs them in (`staff-reset` edge function). Staff accounts only; students sign in with their index number.
- **Email (Gmail via Supabase Auth SMTP):** admins can **Send invite** by email from the Lecturers page (`invite-lecturer` edge function, admin-only); the email link opens `/set-password`, where the lecturer chooses a password. Lecturers can also use **Forgot password?** on the sign-in page, which emails a link to `/set-password`. Needs Supabase → Authentication → SMTP set to Gmail (smtp.gmail.com, port 465, Gmail App Password), Site URL `https://geofenced-attendance.vercel.app` and redirect URL `https://geofenced-attendance.vercel.app/**`.


## Install as an app (Home Screen / desktop)

- Icon: white pin with a yellow check inside a dashed yellow geofence, on navy (`design/app-icon.py` builds the SVGs; PNGs in `public/`: 192, 512, maskable 192/512, apple-touch-icon 180, favicon 32).
- `manifest.webmanifest` (standalone, short name "Geo-Attend") + `sw.js` make it installable in Chrome, Edge and Samsung Internet; iOS uses the apple-touch-icon and `apple-mobile-web-app-*` meta tags.
- `/install` page (works signed in or out): one-tap **Install app** where the browser supports it, otherwise step-by-step guides for iPhone/iPad, Android, Windows/Chromebook and Mac, a warning for in-app browsers (WhatsApp, Instagram…), and a share button. Linked from the login card, the student header and the staff sidebar; hidden once the app is installed.


## Area switch (UG campus / Accra test mode)

`campus_meta` key `geo_area` decides where class locations may be set: `"ug"` (normal: the UG outline) or `"accra"` (test mode: the Greater Accra box, lat 5.48–5.88, lng −0.46–0.06). The database trigger (`enforce_on_campus` → `in_geo_area`) and the map both follow it. Switch back to UG with:

```sql
update public.campus_meta set value = '"ug"' where key = 'geo_area';
```

Sessions and saved venues created outside UG during test mode stay in the database; delete them when switching back (see `venues` / `sessions` with `not public.on_ug_campus(lat, lng)`).


## Face matching settings (calibration)

- Photos are described with the SSD MobileNet detector (tiny detector only as a fallback and for the live camera's pose tracking).
- Matching uses the forward-facing reference photo only (`face_match`, `face_ref_is_front`); the left/right photos are for the lecturer and liveness.
- Limits (interim, to be calibrated on real check-ins): check-in accepts distance ≤ 0.42 (`face_threshold`), flags *Face match borderline* above 0.35, and duplicate-face checks need ≤ 0.30 (`face_duplicate_threshold`).
- Background: with the old setup, two different students measured 0.39 apart while one student's own front/left/right photos were 0.41–0.45 apart.
- Calibrate with: genuine distances = `attendance.face_distance`; different-person distances = pairwise `face_distance` between different students' front references.


## Audit (Dec 2026)

- Security: removed lecturers lose access to student profiles, face photos and Reset face; only students can join courses; old device-reset function removed; map helpers not callable signed-out; roster policies split; foreign-key indexes added.
- Reliability on weak networks: the projector code keeps retrying instead of freezing; the live list and student home keep their data when a refresh fails; a failed profile load retries and then shows *Can't connect* (not *Account not found*).
- Double-tap protection on Create course and Start session; duplicate course codes refused; warning before starting a second open session.
- CSV export: readable column headers, UTF-8 for Excel.
- Wording: staff screens say Teaching Assistant; phone layout fixes (menu, live header, map search).
