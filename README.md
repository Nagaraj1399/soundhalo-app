<div align="center">

# SoundHalo

### In a fire, follow the light.

Nobody looks at a phone while running. So the club's own party lights paint the way out on the floor.

[**Open the live app**](https://soundhalo-live.ai.studio) · [**Start a fire in the 3D club**](https://soundhalo-live.ai.studio/?halo-demo) · [**Watch the one-minute film**](https://soundhalo-live.ai.studio/?night)

[![tests](https://github.com/Nagaraj1399/soundhalo-app/actions/workflows/ci.yml/badge.svg)](https://github.com/Nagaraj1399/soundhalo-app/actions/workflows/ci.yml)

<img src="docs/light.gif" width="640" alt="3D club: smoke reaches the main door, the green light paths turn and the crowd turns with them">

*Smoke reaches the main door and the light paths turn. Our own 3D demo with invented people.*

</div>

By team **Prompt-ly & Furious**, for our Goa Buildathon '27 idea (Open Innovation).

> **This is our test build, made before the event to check the idea.** The event asks for code written during its 36 hours, so in Goa we will write the app fresh in a new repository.

## Why people could not get out

In December 2025 a nightclub fire in Arpora, Goa killed 25 people. We started from what reports describe.

| What reports describe | What SoundHalo does |
| --- | --- |
| [Many ran down to a basement kitchen](https://gulfnews.com/world/asia/india/goa-nightclub-inferno-owner-breaks-silence-as-probe-finds-flammable-decor-single-exit-and-no-fire-clearance-1.500372627) with no proper way out | A red light stays on every door that leads nowhere |
| No announcement told people to leave | The music stops and a voice says: Fire. Follow the light |
| [No lit exit signs, no emergency lighting](https://navhindtimes.in/nightclub-blaze-major-failure-in-life-safety-preparedness-report/) | Lamps paint a moving path on the floor |
| Few and narrow exits | The light shares people between all the clear doors |

Software cannot add a missing door, and we do not claim it would have changed that night.

## The idea

Clubs already own motorised moving lights. SoundHalo gives them a second job.

1. **Every night**, between two songs, the lights rest on all the ways out for ten seconds. Everybody has now seen the other doors.
2. **In a fire**, the music stops. Green pools of light walk along the floor to the clear doors.
3. **The clear door calls.** Sound helps guests who cannot see. A door with smoke stays silent.
4. **Smoke moves, the lights turn.** Every path swings to another door.

Light for those who cannot hear. Sound for those who cannot see. Nobody needs a phone.

## Try it in one minute

Open [`/?halo-demo`](https://soundhalo-live.ai.studio/?halo-demo):

| Press | What happens |
| --- | --- |
| **Start the music** | 80 people dance under the party lights |
| **Show the exits** | The nightly ten seconds: lights rest on every way out |
| **Start a fire** | The music stops and the floor starts to move |
| **Smoke at the main door** | The light paths turn, and people turn with them |
| **Same fire without the lights** | The same people and the same smoke. Compare the seconds |
| **Light desk** | Live turn, tip and DMX values for all 12 lamps |

| Every night | In a fire |
| --- | --- |
| <img src="docs/light-doors.jpg" alt="3D club: warm lights rest on the floor in front of every door"> | <img src="docs/light-fire.jpg" alt="3D club: green pools of light lead people to the doors, one red lamp marks the door that leads nowhere"> |

## How it works

```mermaid
flowchart LR
  A["Staff button<br>next: fire alarm"] --> C["Route engine<br>avoids smoke, shares people"]
  C --> D["Lamp aiming<br>pan and tilt for each lamp"]
  D --> E["DMX frame in an<br>Art-Net packet"]
  C --> F["Sound at clear doors"]
```

A lamp can point at the same floor spot in several ways. The solver picks the shortest turn, so a light never swings half round while it walks a path. See [`src/shared/lightPath.ts`](src/shared/lightPath.ts).

**No AI chooses a door in a fire.** Routes come from tested rules.

## What we tested

| Check | Result |
| --- | --- |
| Automatic tests | 90 pass |
| Lamp aiming, every lamp and floor point | The light lands on the asked spot |
| Light paths, every pair of smoke spots on our plan | No path crossed smoke or led to a lost door |
| Simulated crowd of 80, median of 60 crowds | Last person out in 43.7 s without the lights, 28.0 s if 7 in 10 follow, 34.5 s if 4 in 10 follow |

The crowd is our own simple simulation with invented people. How many will follow the lights is an assumption. It is not a prediction and not a fire-safety test.

## Not proven yet

- We build the Art-Net packet and test its layout, but have not sent it to a real lamp.
- Nothing has been tested in smoke, in a real crowd, or with blind or deaf guests.
- Staff start the alarm today. Joining it to a club's fire alarm is next.
- If the power fails, show lights go out. Battery emergency lights must stay.
- Thick smoke or a packed floor can hide the light. That is why the door also calls.
- The demo uses one invented club plan.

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
| [`src/shared/lightPath.ts`](src/shared/lightPath.ts) | Light paths, lamp aiming, DMX and Art-Net |
| [`src/rooms/HaloDemo.tsx`](src/rooms/HaloDemo.tsx) | The 3D club where you start the fire |
| [`src/rooms/ClubNight.tsx`](src/rooms/ClubNight.tsx) | The one-minute film, drawn live |
| [`src/shared/hall.ts`](src/shared/hall.ts) | Club routes, and sharing people between doors |
| [`src/shared/crowd.ts`](src/shared/crowd.ts) | Crowd simulation |
| [`src/shared/building.ts`](src/shared/building.ts), [`hazard.ts`](src/shared/hazard.ts) | Earlier hotel experiment: routes for fire, tsunami and earthquake |
| [`src/twin/`](src/twin) | 3D club (Three.js) |
| [`server/club.ts`](server/club.ts), [`server/hotel.ts`](server/hotel.ts) | Live events and the log (SQLite) |
| [`server/hotelAi.ts`](server/hotelAi.ts) | Floor plan reading with Gemini |
| [`server/official.ts`](server/official.ts) | Government alerts from the NDMA SACHET feed |

**Stack:** React, TypeScript, Three.js, Web Audio, Node.js, Express, SQLite, Gemini, MediaPipe.
