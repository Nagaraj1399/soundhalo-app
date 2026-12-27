<div align="center">

# SoundHalo

### Burn the club before it opens.

Our AI tries to trap people in a simulated nightclub 1,000 times, so the owner can repair it first. If the power dies in a real fire, the doors still speak.

[**Watch the AI try**](https://soundhalo-live.ai.studio/?burn) · [**Cut the power in the 3D club**](https://soundhalo-live.ai.studio/?halo-demo) · [**Turn an old phone into an exit box**](https://soundhalo-live.ai.studio/?box) · [**Film**](https://soundhalo-live.ai.studio/?night)

[![tests](https://github.com/Nagaraj1399/soundhalo-app/actions/workflows/ci.yml/badge.svg)](https://github.com/Nagaraj1399/soundhalo-app/actions/workflows/ci.yml)

<img src="docs/burn.gif" width="640" alt="A wall of 1,000 small floor plans turns red where the AI chooses the fires, then dark after two repairs">

*Each square is one simulated fire. The wall turns red when the AI starts to choose, and dark after two repairs.*

</div>

By team **Prompt-ly & Furious**, for our Goa Buildathon '27 idea (Open Innovation).

> **This is our test build, made before the event to check the idea.** The event asks for code written during its 36 hours, so in Goa we will write the app fresh in a new repository.

## Why

In December 2025 a nightclub fire in Arpora, Goa killed 25 people. We started from what reports describe.

| What reports describe | What SoundHalo does |
| --- | --- |
| [The basement kitchen had no emergency exit](https://navhindtimes.in/?p=449376) and some people ran down to it | The AI finds that trap before opening night |
| No working fire alarm, and no announcement | A box needs only smoke or an alarm sound to speak |
| [No lit exit signs, no emergency lighting](https://navhindtimes.in/nightclub-blaze-major-failure-in-life-safety-preparedness-report/) | Each box has its own battery and light |
| Few and narrow exits | The AI shows which door fails and which repair helps |

We do not claim it would have changed that night.

## How it works

**1. Burn it.** A small crowd model runs one fire in about a millisecond. The first 250 fires are random. A random forest learns from them which mix of fire start, smoke speed, locked door and broken box traps people, then picks the next 50 fires, again and again. This is active learning.

**2. Repair it.** Tick a repair and the same 1,000 fires burn again.

<img src="docs/dark.jpg" width="640" alt="3D club with the power gone: only the battery boxes at the doors shine green">

**3. Box it.** A box at each door has its own battery, voice and rules. A clear door calls people. A door with smoke, or stairs that lead nowhere, turns red and says: Not this way.

```mermaid
flowchart LR
  P["Club plan"] --> F["Fire and crowd model<br>1 ms a fire"]
  F --> H["AI hunter<br>random forest"]
  H -- "next 50 fires" --> F
  H --> R["Repair test<br>same fires again"]
  R --> B["Rules for each box<br>checked by a person"]
  B --> X["Battery box<br>no network needed"]
```

| Where | What we use |
| --- | --- |
| AI before the fire | The hunter in [`src/shared/hunt.ts`](src/shared/hunt.ts) |
| AI in the box | YAMNet hears smoke alarms on the device. The sound never leaves it |
| No AI | Choosing a door in a fire, and emergency speech. Tested rules and recorded lines do that |

## What we tested

| Check | Result |
| --- | --- |
| Automatic tests | 96 pass |
| AI against random, same 1,000 tries, 20 runs each | About 139 kinds of deadly fire against about 60 |
| Two repairs in the demo club | 140 deadly fires became 7 |
| Simulated crowd of 80 in the 3D club, median of 60 crowds | Last person out in 43.7 s with no boxes, 28.0 s if 7 in 10 follow them, 34.5 s if 4 in 10 follow |

Deadly means at least 12 of 104 simulated people are caught in smoke. All of this is our own simple model with an invented club. It finds weak spots to check. It does not certify a building or set a safe number of guests.

## Not proven yet

- No real club, real smoke or real crowd. The fire model needs an expert's check.
- How many people follow a box is our assumption.
- On a phone, smoke is a button. A real box needs a smoke sensor, a certified battery and a light.
- The demo club is fixed. Drawing your own plan comes next.
- The box page needs a network to open, then works without one. Reading the charger works in Chrome on Android, not on iPhone.
- Konkani lines need a local speaker.
- No box can add a missing door.

SoundHalo works beside certified alarms, exit signs, emergency lights and trained staff. It replaces none of them.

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
| [`src/shared/burn.ts`](src/shared/burn.ts) | The fast fire and crowd model |
| [`src/shared/hunt.ts`](src/shared/hunt.ts) | The AI hunter, and the check of what a box can know |
| [`src/rooms/Burn.tsx`](src/rooms/Burn.tsx) | The wall of fires and the repairs |
| [`src/rooms/ExitBox.tsx`](src/rooms/ExitBox.tsx) | One exit box on a phone |
| [`src/rooms/HaloDemo.tsx`](src/rooms/HaloDemo.tsx) | The 3D club where you start a fire and the power dies |
| [`src/rooms/ClubNight.tsx`](src/rooms/ClubNight.tsx) | The one-minute film, drawn live |
| [`src/shared/hall.ts`](src/shared/hall.ts) | Club routes, and sharing people between doors |
| [`src/shared/crowd.ts`](src/shared/crowd.ts) | Crowd simulation |
| [`src/shared/building.ts`](src/shared/building.ts), [`hazard.ts`](src/shared/hazard.ts) | Earlier hotel experiment: routes for fire, tsunami and earthquake |
| [`src/twin/`](src/twin) | 3D club (Three.js) |
| [`server/club.ts`](server/club.ts), [`server/hotel.ts`](server/hotel.ts) | Live events and the log (SQLite) |
| [`server/hotelAi.ts`](server/hotelAi.ts) | Floor plan reading with Gemini |
| [`server/official.ts`](server/official.ts) | Government alerts from the NDMA SACHET feed |

**Stack:** React, TypeScript, Three.js, Web Audio, Node.js, Express, SQLite, Gemini, MediaPipe.
