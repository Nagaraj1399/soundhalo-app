# SoundHalo

**In a fire, follow Halo.**

Nobody reads a phone while running. People run to the door they came in by, and they run after other people. So SoundHalo gives them somebody to run after.

**Halo** is a running figure on the screens a club already has. When the alarm starts, the club's music stops by itself, Halo runs towards a clear door, and calls from that side for guests who cannot see him. When smoke reaches a door, he turns round on every screen at once. Phones are only helpers: they shake for deaf guests, speak for blind guests, and guide hotel guests from their own room.

One system handles **three dangers** (Fire, Tsunami, and Earthquake) plus a live link to India's official **NDMA SACHET** CAP RSS alert feed, built with Goa's coastal hospitality realities in mind.

---

## Try Halo first

- **Halo on a real screen (`/?halo-demo`)**: press *Start the music*, then *Start a fire*, then *Smoke at main door*. Open the opposite screen on a second laptop and both turn together.
- **Meet Halo (`/?night`)**: the same idea explained inside the 3D club, with the crowd from the real simulation.
- **Club desk (`/?club-desk`)**: links for each screen, talking exits and table cards.

The rule that picks Halo's direction is `src/shared/halo.ts`. A test checks every mix of open doors on every pair of doors: he never runs towards a door that is not open. If a screen loses its link for 12 seconds in an alarm, Halo withdraws and the screen says to follow the exit signs and staff.

**Not proven yet:** Halo has not run on a real club's LED wall, and we have not measured how many people follow him. In the crowd simulation that number is our assumption.

## Five more links

Start the server (`npm run dev`, port 3000) and open:

1. **Watch the escape (`/?story`)**: 34-second 3D hotel night fire escape with a blind guest in room 209, spreading smoke, dynamic rerouting from Stairs A to Stairs B, and directional audio.
2. **See the club test (`/?club-demo`)**: Side-by-side 3D simulation of a smoky club hall with 60 people: plain exit signs vs. SoundHalo talking exits, adjustable compliance (`100 %`, `70 %`, `40 %`), and a 60-crowd median benchmark.
3. **Live hotel drill (`/?demo`)**: Real server-backed hotel desk + live 3D floor + switchable guest phone (Blind, Deaf, Deafblind, Cannot use stairs). Trigger **Fire**, **Tsunami** (blue route going up + rising water), or **Earthquake** (45-second Drop, Cover, Hold on + gentle shake), or click **All clear**.
4. **Hotel safety desk (`/?desk`)**: Open a real hotel session, upload a photo of a wall floor plan (converted by Gemini into a live editable 3D floor), set a Tsunami safe place, view live NDMA SACHET alerts for your state, and generate room QR cards.
5. **Club control desk (`/?club-desk`)**: Open a real club session, pair old phones at each exit (`/?exit=CODE&door=...`), open the overhead venue big screen (`/?screen=CODE`), and toggle fire/smoke or blocked doors in real time.

---

## How it works

```
  [ NDMA SACHET RSS ]  (1 shared poll / 60s while any desk is open)
           |
           v
  [ Hotel / Club Desk ] -----> [ Pure Route Engine (BFS) ]
     (staff controls,            - Never routes through smoke
      floor plan photo,          - Never guesses when blocked
      smoke / hazards)           - AI NEVER chooses an exit
           |
           +---> [ Live 3D Twin & Big Screen ]  (SSE)
           |
           +---> [ Guest Phones ]  (SSE)
           |       - Blind: spoken EN/HI + directional chime
           |       - Deaf: large high-contrast steps + wake frame
           |       - Deafblind: distinct tactile buzz patterns
           |       - Cannot use stairs: safe refuge or stay + staff
           |
           +---> [ Club Door Phones (Talking Exits) ]  (SSE)
                   - Open exit: loud rhythmic voice & directional beacon
                   - Blocked or smoky exit: SILENT red screen (text only)
```

### Why blocked or smoky talking exits stay silent

Human-factors evacuation trials show people move toward sound in zero-visibility smoke. If a blocked or smoky exit played any voice (even "Not this way"), people in thick smoke or loud noise could walk straight toward the hazard. In SoundHalo, **only clear, open exits make sound**. Any closed or smoky exit screen switches to full red with a large cross and text-only `"Not this way"`, and immediately cancels all speech and audio.

### AI boundaries

Gemini (`@google/genai`, server-side only, `store: false`, JSON schema, per-IP rate limits) is used only in non-critical preparation or assistance:
- Reading a hotel floor plan photo into an editable layout (staff verify before applying).
- Optional smoke camera spot-check on the desk.
- Pre-alarm guest voice Q&A about their exits.
- Post-drill coaching suggestions from the drill report.

**AI is never called to choose an exit during an emergency.** All routing is deterministic breadth-first search (`findRoute`, `hazardRoute`, `hallRoute`), and all emergency messages use fixed English and Hindi sentences. Pictures and audio are never stored.

---

## Code map

| Path | Role |
| --- | --- |
| `server.ts` | Express + Vite dev/prod server on port 3000 |
| `server/hotel.ts` | Real-time hotel state, SSE streams, multi-hazard & official alert endpoints |
| `server/club.ts` | Real-time club hall state, exit phone slots, SSE streams |
| `server/official.ts` | Shared NDMA SACHET XML poller (60s, 10s timeout, 2 MB cap, whole-word state match) |
| `server/exitMap.ts` | Gemini server helpers (floor plan import, smoke look, voice Q&A, drill coach) |
| `src/shared/building.ts` | Pure hotel layout validation, BFS fire route engine, fixed EN/HI fire copy |
| `src/shared/hazard.ts` | Pure Fire / Tsunami / Earthquake routing and fixed EN/HI sentences |
| `src/shared/feel.ts` | Tactile vibration patterns and visual buzz bars for deafblind guests |
| `src/shared/hall.ts` | Pure 10x7 club hall BFS routing, crowd exit balancing, and simulation |
| `src/shared/walk.ts` | Pre-sleep binaural sound walk engine |
| `src/twin/Twin.tsx` | Three.js 3D hotel (flames, smoke layer, blue upward tsunami stairs + water, quake shake) |
| `src/twin/ClubTwin.tsx` | Three.js 3D club hall with party lighting, animated crowds, and sound rings |
| `src/rooms/Home.tsx` | Landing page, live demos, and sourced Goa context |
| `src/rooms/Demo.tsx` | Live drill combining 3D hotel, guest phone switcher, and safety desk |
| `src/rooms/HotelDesk.tsx` | Staff safety desk (hazards, floor plan import, tsunami safe place, NDMA feed) |
| `src/rooms/HotelGuest.tsx` | Guest phone (alerts, deafblind buzzes, sound walk, help now, siren check) |
| `src/rooms/ClubDesk.tsx` | Club control desk, door pairing QR codes, and smoke toggles |
| `src/rooms/ClubExit.tsx` | Talking exit phone (open = voice + chime; blocked/smoky = strictly silent) |
| `src/rooms/ClubScreen.tsx` | No-scroll 1280x720 / 1920x1080 overhead big screen for clubs |
| `src/rooms/ClubDemo.tsx` | Side-by-side club test + 60-crowd median comparison |

---

## Tests

Run the full unit and server integration test suite:

```bash
npm test
```

Tests cover:
- Hotel BFS routing, custom floor layouts, non-stair guest refuges (`src/shared/building.test.ts`).
- Fire, Tsunami (upper floor, high ground, cannot use stairs), and Earthquake 45s hold/evacuate copy in EN and HI (`src/shared/hazard.test.ts`).
- Deafblind vibration patterns (`src/shared/feel.test.ts`), sound walk (`src/shared/walk.test.ts`).
- Club hall BFS routing, load balancing, compliance percentage simulation, and strict silence on blocked/smoky exits (`src/shared/hall.test.ts`, `server/club.test.ts`).
- NDMA SACHET XML parsing: malformed XML, HTML inside titles, items older than 24 hours, cancelled/test/exercise/drill filtering, whole-word state matching (`Goa` never matches `Goalpara` or `Goalundo`), and honest failure messages (`server/official.test.ts`).
- End-to-end hotel server routes: tsunami safe place gating, official alert 60s countdown + dismiss, and siren check (`server/hotel.test.ts`).

---

## How to run

```bash
npm install
cp .env.example .env   # Optional: set GEMINI_API_KEY for AI floor plan / Q&A / coach
npm run dev            # Runs Express + Vite on http://localhost:3000
npm run build          # Production build
npm test               # Run all tests
```

---

## What is not proven yet

- **The club version is new and has only been tested in simulation.** Real-world acoustics, crowd panic, speaker placement, and background music cutoff have not been field-tested in a live venue.
- **Browser audio and wake locks depend on the device.** iOS and Android browsers require an initial tap to unlock Web Audio/speech and may throttle background tabs or omit vibration (`navigator.vibrate` is unavailable on iOS Safari).
- **Network dependency.** Live updates rely on hotel Wi-Fi or mobile data for Server-Sent Events; if a guest's phone drops offline, the guest screen warns that directions may be out of date.
- **Official feed coverage.** The NDMA SACHET feed only reflects alerts published in that RSS feed. When the feed cannot be reached or lists no alert, SoundHalo never claims there is no danger and always directs users to confirm with staff.
- **Not a certified life-safety system.** SoundHalo is a prototype companion designed to layer on top of, never replace, certified fire alarms, sprinklers, building codes, and trained emergency staff.
