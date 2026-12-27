<div align="center">

# SoundHalo

### In a fire, follow Halo.

Nobody reads a phone while running. So the club's own screens show somebody to run after.

[**Open the live app**](https://soundhalo-live.ai.studio) · [**Start a fire, watch Halo turn**](https://soundhalo-live.ai.studio/?halo-demo) · [**Meet Halo in the 3D club**](https://soundhalo-live.ai.studio/?night)

[![tests](https://github.com/Nagaraj1399/soundhalo-app/actions/workflows/ci.yml/badge.svg)](https://github.com/Nagaraj1399/soundhalo-app/actions/workflows/ci.yml)

<img src="docs/halo.gif" width="640" alt="3D club: smoke reaches the main door, Halo turns round on the LED wall and the crowd turns with him">

*Smoke reaches the main door and Halo turns round. Our own 3D demo with invented people.*

</div>

By team **Prompt-ly & Furious**, for our Goa Buildathon '27 idea (Open Innovation).

> **This is our test build, made before the event to check the idea.** The event asks for code written during its 36 hours, so in Goa we will write the app fresh in a new repository.

## The problem

In December 2025 a nightclub fire in Arpora, Goa killed 25 people. Reports describe crowding and narrow exits.

In a fire, people run to the door they came in by. They do not open an app, and in trials [only 38% saw an ordinary exit sign](https://gala.gre.ac.uk/id/eprint/14393/1/14393_GALEA_Dynamic_Signage_Systems_2014.pdf). What they do is [go where other people go](https://mro.massey.ac.nz/handle/10179/72168).

## The idea

**Halo** is a running figure on the screens and speakers a club already has.

1. The alarm starts. The music stops by itself.
2. Halo runs across the screens towards a door that is clear.
3. He calls from that side, for guests who cannot see him.
4. Smoke reaches a door. Halo turns round on every screen at once.

Phones are only helpers. They speak for blind guests and vibrate for deaf guests.

## Try it in one minute

Open [`/?halo-demo`](https://soundhalo-live.ai.studio/?halo-demo), a 3D club where you start the fire:

| Press | What happens |
| --- | --- |
| **Start the music** | 80 people dance. Halo waves from the stage |
| **Start a fire** (or tap the floor) | The music stops. Halo runs on every wall to the clear doors, and people run after him |
| **Smoke at the main door** | Halo turns round, and people turn with him. If you do nothing, this happens by itself after 12 seconds |
| **Smoke at the garden door** | The other doors take over |
| **Same fire without Halo** | The same people, the same smoke, no Halo. Compare the seconds |

| Follow Halo | Smoke at the main door |
| --- | --- |
| <img src="docs/halo-both-doors.jpg" alt="3D club from above: green Halo figures run along every wall and the crowd runs to the doors"> | <img src="docs/halo-turned.jpg" alt="Smoke at the main door: Halo has turned round and people leave by other doors"> |

**Put Halo on a real screen:** open [`/?halo-screen`](https://soundhalo-live.ai.studio/?halo-screen) on a TV or laptop, then **Open the opposite screen** on a second one. Both turn together, live.

More to open: [club desk](https://soundhalo-live.ai.studio/?club-desk) · [with and without, side by side](https://soundhalo-live.ai.studio/?club-demo) · [a blind guest leaves a hotel](https://soundhalo-live.ai.studio/?story) · [hotel drill](https://soundhalo-live.ai.studio/?demo)

## How it works

```mermaid
flowchart LR
  A["Staff button<br>next: fire alarm"] --> B["Event server<br>Node.js, live streams"]
  P["Floor plan photo<br>read by Gemini, checked by staff"] --> C
  B --> C["Route engine<br>tested code, no AI"]
  C --> D["Halo on screens"]
  C --> E["Sound at clear doors"]
  C --> F["Guest phones<br>speech, vibration"]
  C --> G["Staff desk and log"]
```

**AI prepares, tested code decides.** Gemini reads a hotel floor plan and answers questions before a fire. During a fire no AI chooses a door. Halo's direction comes from [`src/shared/halo.ts`](src/shared/halo.ts), and the routes from a search that never crosses smoke.

**It fails safe.** If a screen loses its link for 12 seconds during an alarm, Halo leaves the screen and it says to follow the exit signs and the staff. A door with smoke makes no sound, because people walk towards a voice.

## What we tested

| Check | Result |
| --- | --- |
| Automatic tests | 83 pass |
| Halo's direction, every mix of open doors on every pair of doors | He never ran towards a door that was not open |
| Hotel routes, all 12 rooms with 256 mixes of smoke | No route crossed smoke |
| Simulated crowd of 80, median of 60 crowds | Last person out in 43.7 s without Halo, 28.0 s if 7 in 10 follow, 34.5 s if 4 in 10 follow |

The crowd is our own simple simulation with invented people. How many people will follow Halo is an assumption. It is not a prediction and not a fire-safety test.

## Not proven yet

- In the club, staff start the alarm today. Listening for a fire alarm works on the hotel guest phone and is not joined to the club yet.
- Halo has run on browser screens, not on a real club's LED wall.
- Nobody has measured how many people follow him in a loud room or in smoke.
- Blind, deaf and deafblind people have not tested it.
- The live club demo uses one invented floor plan.
- Clubs without screens need another way.
- The guest page must stay open on the phone, and iPhones do not vibrate from a web page.

SoundHalo works beside certified alarms, exit signs and trained staff. It replaces none of them.

## Run it yourself

You need Node.js 22.13 or newer.

```bash
npm ci
npm run dev      # http://localhost:3000
npm test
```

Everything except the Gemini features works without a key. For those, copy `.env.example` to `.env` and set `GEMINI_API_KEY`.

## Find your way in the code

| Path | What it does |
| --- | --- |
| [`src/shared/halo.ts`](src/shared/halo.ts) | Which way Halo runs on one screen |
| [`src/rooms/HaloDemo.tsx`](src/rooms/HaloDemo.tsx) | The 3D club where you start the fire |
| [`src/rooms/HaloScreen.tsx`](src/rooms/HaloScreen.tsx) | The live screen: show, music stop, Halo, sound from one side |
| [`src/shared/hall.ts`](src/shared/hall.ts) | Club routes, and sharing people between doors |
| [`src/shared/crowd.ts`](src/shared/crowd.ts) | Crowd simulation |
| [`src/shared/building.ts`](src/shared/building.ts), [`hazard.ts`](src/shared/hazard.ts) | Hotel routes for fire, tsunami and earthquake |
| [`src/twin/`](src/twin) | 3D club and hotel (Three.js) |
| [`server/club.ts`](server/club.ts), [`server/hotel.ts`](server/hotel.ts) | Live events and the log (SQLite) |
| [`server/hotelAi.ts`](server/hotelAi.ts) | Floor plan reading with Gemini |
| [`server/official.ts`](server/official.ts) | Government alerts from the NDMA SACHET feed |

**Stack:** React, TypeScript, Three.js, Web Audio, Node.js, Express, SQLite, Gemini, MediaPipe.
