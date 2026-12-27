# SoundHalo

**Hear your way out.** For a blind guest, the exit map on the wall is invisible. SoundHalo turns one photo of it into a live 3D hotel you can walk by sound before sleeping, and points to the clear exit in a fire. Deaf guests get the same help in text.

> A prototype for Goa Buildathon '27 by team Prompt-ly & Furious. It adds to fire alarms and trained staff. It does not replace them.

## Try it in one minute

1. Open the app and press **Watch the escape** to watch the 34-second night escape story (`/?story`) with Play, Pause, Restart, captions, and optional spatial sound.
2. Or press **Try the live drill** (`/?demo`), then **Play the drill**, and switch between **Whole floor** and **Follow the guest** as real guests get out of bed, open their doors, reroute around smoke, wait by the window, or reach safety.
3. Or open **Walk it by sound** to put on earphones and walk room 209 to stairs A and stairs B by spatial audio.

## What it does

| | Blind guest | Deaf guest |
|---|---|---|
| Learn before a fire | **Walk it by sound** with 3D HRTF audio + step-by-step walkthrough + voice Q&A | **Walk it by sound** with live 3D hotel view + large-text walkthrough |
| Alert | Low 520 Hz tone, speech, and directional exit chime on the clear side | Red screen, slow flash, vibration on Android, low 520 Hz tone |
| Way out | Spoken step by step on repeat, with directional chime between messages | Large steps |
| Smoke on the way | One tap gives another way (chime shifts to new side) or "Stay inside" (chime stops) | Same tap, updated on screen |
| Help | Automatic helper assigned when smoke starts, spoken aloud | "Ravi is coming to help you" (auto-assigned if told to stay, or sent manually) |

- **Live 3D hotel (`src/twin/`):** built directly from the hotel's corridor layout using Three.js (loaded lazily) with shared geometry and instancing (under 150 draw calls, 2 shadow lights). Every room has a bed with white sheets, pillow, and coloured runner, a bedside table with warm lamp and phone, wardrobe, carpet, moonlight window, hinged wooden door, and door number plate. The corridor includes a patterned carpet runner, wall lamps that dim in smoke, wooden handrails, round red fire alarm boxes, rotating red alarm lights, and green running-man EXIT signs over stairs A and B. Burning zones show animated multi-layered shader flames, rising embers, flickering wall light, charred soot, and a spreading dark-grey ceiling smoke layer that dies down over 3 seconds when cleared. Articulated adults in night clothes (dark glasses + sweeping white cane for blind guests) and uniformed staff with torch and breathing mask animate naturally across poses and never walk through smoke. Falls back cleanly to the 2D floor map if WebGL is missing, pauses when off-screen, respects `prefers-reduced-motion`, and keeps full keyboard and screen-reader buttons.
- **Escape story (`/?story`, `src/twin/story.ts`):** a 34-second deterministic timeline driven by the real route engine, looping muted in the high overview on the home hero and playable full-screen with cinematic camera moves, Play/Pause/Restart, real text captions, and optional panned audio + speech.
- **Walk it by sound (`src/lib/soundway.ts`, `src/shared/walk.ts`):** before a fire, guests start at their room door facing the corridor and move using three large buttons or arrow keys (Turn left, Step forward, Turn right). Web Audio `PannerNode` (HRTF) places a soft two-note exit chime, wooden door ticks on the true left or right side, footsteps, and a low wall thud in 3D space relative to the way the guest faces, while speaking short facts and showing a live figure in the 3D hotel. Finding stairs A and then stairs B marks the guest as **Knows both exits** on the desk. During a real fire, the exit chime plays between spoken messages on the side of the first turn and shifts when smoke forces a reroute (never over speech, and silent if told to stay inside).
- **Learn my way out:** the simple step-by-step walkthrough of both exits (first stairs A, then stairs B, in English or Hindi) remains available alongside the sound walk.
- **Ask about my way out (before a fire only):** on the "You are covered" screen, a guest can press **Ask a question** to record up to 6 seconds from the microphone. Gemini hears only the clip and the guest's room, both routes from `exitsFor`, door counts, no-lift rule, and emergency number 112, and replies in at most 40 words in the guest's language. Hidden and refused during an alarm; limited to 10 questions per 10 minutes per guest.
- **Your floor plan (AI floor plan import):** before an alarm, staff can upload a picture of a straight-corridor hotel floor plan (shrunk to max 1600 px JPEG in the browser) and let Gemini read the floor name and room numbers. The result appears at once as the 3D hotel building itself wall by wall above the editable fields and updates live as staff correct any room before pressing **Use this floor**.
- **Helpers on duty, automatic:** before a fire, staff save the names of helpers on duty (up to 12 names, comma-separated). As soon as smoke starts, the server assigns them round robin to every blind guest and every guest told to stay.
- **Drill coach (staff):** under the drill report, staff can press **What should we improve?** to get 3 short, specific suggestions based only on that drill report and the recent event log. Marked clearly as AI suggestions for the fire officer to decide.
- **Read the exit map (one-phone setup):** in a hotel without the desk, a guest can enter their room number and take a photo of the evacuation map on the door. **Exit map reading must always be checked with staff by walking the way once** before relying on it.

**One phone alone:** in a hotel without the desk, a guest saves their own way out. The phone listens for a fire alarm with YAMNet, on the phone itself, and speaks or shows the saved steps.

## How it works

```
Camera still ─► Gemini ─┐
                        ├─► smoke event ─► route engine ─► 3D hotel, guest phones & staff desk
Staff mark the map ─────┘                      └─► SQLite log
```

- **AI looks, code decides.** AI is never used to choose an exit during a fire. Gemini only helps before or after a fire (floor plan reading, guest route Q&A, drill review, exit map reading, door speech) or checks a camera still for smoke or fire (two yes answers in a row raise the alert). The exit is always chosen by plain, tested code.
- **Route engine** (`src/shared/building.ts`): breadth-first search over corridor sections without smoke for any 1-to-10-column straight corridor layout, skipping empty cells when counting doors. Tests cover the default 12-room floor across all 256 smoke mixes and a 5-column floor with an empty cell across all 128 smoke mixes.
- **Live updates:** server-sent events. The guest screen says so if the connection is lost.

## Run it

Needs Node 22.13 or newer.

```bash
npm install
npm test
npm run dev                                 # http://localhost:3000
npm run build && NODE_ENV=production npm start
```

Copy `.env.example` to `.env`. Everything except the Gemini features (camera AI, floor plan reading, guest voice Q&A, drill coach, exit map reading, and door speech) works without a key; those need `GEMINI_API_KEY`. Keys stay on the server.

Optional environment variables (not needed to run the app):
- `GEMINI_MODEL`: overrides the default Gemini model name on the server.
- `HELP_TELEGRAM_BOT_TOKEN` and `HELP_TELEGRAM_CHAT_ID`: if both are set, one-phone help alerts can also notify a Telegram chat.

Run one server instance. Open desks are held in its memory, and a restart closes them.

## Privacy

- Pictures and audio clips go to Google Gemini only when staff or guests explicitly trigger an AI feature (or while staff keep the corridor camera on). This server never stores pictures or audio.
- No guest names are asked for. The desk sees room number and whether the guest listens or reads.
- Alarm listening in one-phone mode stays on the phone.

## What is not proven yet

- Not yet tested with blind users, deaf users, real fire alarms, or a real hotel building.
- Left and right sound needs earphones; phone speakers cannot reliably separate HRTF left and right cues.
- No indoor positioning: the route and sound walk start from the room door and do not track where the guest is.
- One straight corridor per floor (1 to 10 columns with stairs at both ends); L-shaped corridors, multiple wings, and multi-floor plans are not supported yet.
- Camera AI, floor plan import, guest voice Q&A, drill coach, and exit map reading have not been tested across real hotels. Imported floor plans must always be checked against the real corridor before use, and drill coach points are advisory only (the hotel's fire officer decides).
- A phone page must stay open. It may not wake a sleeping deaf guest, and iPhone browsers do not vibrate.
- Anyone with a room's QR link can join as that room.

## Code map

| Path | Purpose |
|---|---|
| `src/twin/Twin.tsx`, `hotelModel.ts`, `fireFx.ts`, `person.ts`, `story.ts`, `textures.ts`, `geometry.ts` | Live Three.js 3D hotel interior, fire & smoke FX, articulated people, 34-second escape story timeline, and WebGL/2D fallback (`LazyTwin.tsx`, `FloorMap2D.tsx`) |
| `src/shared/walk.ts`, `src/lib/soundway.ts` | Pure spatial sound-walk position/direction math and Web Audio HRTF `PannerNode` engine |
| `src/shared/building.ts` | Dynamic floor `Layout`, validation, route engine (skipping empty cells), both-exits practice routes, English and Hindi steps |
| `server/hotel.ts` | Desk, per-hotel floor layout, live streams, duty helpers, practice tracking, rescue status, camera check, AI endpoints, log |
| `server/hotelAi.ts` | Gemini helpers and JSON validators for floor plan import, guest voice Q&A, and staff drill coach |
| `server/exitMap.ts` | Gemini evacuation map reader with rate limiting and strict JSON validation |
| `src/lib/image.ts` | Browser JPEG shrinking helper for floor plan uploads |
| `src/rooms/Home.tsx`, `Story.tsx`, `Demo.tsx`, `HotelDesk.tsx`, `HotelGuest.tsx` | Home screen, full-screen escape story (`/?story`), live drill stage with camera switch, staff desk (with 3D floor preview & drill coach), and guest screen (with sound walk & voice Q&A) |
| `src/rooms/SoloRoom.tsx`, `SafetySetup.tsx`, `src/shared/safety.ts` | One phone alone and exit map setup |
| `server/conversation.ts` | What a visitor at the door is saying |
