<div align="center">

# SoundHalo

### Find the trap before the fire does.

AI for nightclubs. It attacks the plan before opening, watches the exits all night through the cameras the club already has, and stays awake in every door when the power and the network die.

[**Spend a night in the 3D club**](https://soundhalo-live.ai.studio/?halo-demo) · [**Watch the two AIs fight**](https://soundhalo-live.ai.studio/?burn) · [**Try the camera AI**](https://soundhalo-live.ai.studio/?eyes) · [**Shout at a door box, offline**](https://soundhalo-live.ai.studio/?box) 

[Film, 1 min 43 s](https://drive.google.com/file/d/1SPkOvrHvWmevNrlVXv-nqdrEBWPcj0_i/view) · [Round 1 deck, PDF](https://drive.google.com/file/d/1aA0QAzObV896RlrzAcaQpQUH-DuG9xFI/view)

[![tests](https://github.com/Nagaraj1399/soundhalo-app/actions/workflows/ci.yml/badge.svg)](https://github.com/Nagaraj1399/soundhalo-app/actions/workflows/ci.yml)

<img src="docs/night.jpg" width="820" alt="3D club at midnight. A camera AI marks 140 simulated people and circles a door that is blocked by boxes">

*Midnight in the demo club. Boxes block the garden door, so 31 of 240 fires would trap people. Clear it and 31 becomes 20.*

</div>

By team **Prompt-ly & Furious**, for our Goa Buildathon '27 idea (Open Innovation).

> **This is our test build, made before the event to check the idea.** The event asks for code written during its 36 hours, so in Goa we will write the app fresh in a new repository.

## Try it in two minutes

1. [Spend a night in the 3D club](https://soundhalo-live.ai.studio/?halo-demo). Clear the blocked door, start a fire, then shout to a box in the dark.
2. [Watch the two AIs fight](https://soundhalo-live.ai.studio/?burn). Pick a club or draw your own, then tap any square to replay that fire.
3. [Shout at a door box](https://soundhalo-live.ai.studio/?box). Start it, turn off your Wi-Fi, and type "gate pe tala laga hai".
4. [Point your camera at people](https://soundhalo-live.ai.studio/?eyes). The counting runs in your browser.

## Why

In December 2025 a nightclub fire in Arpora, Goa killed 25 people. We started from what reports describe.

| What reports describe | What SoundHalo does |
| --- | --- |
| [The basement kitchen had no emergency exit](https://navhindtimes.in/?p=449376) and some people ran down to it | The attacker finds that trap before opening night |
| Few and narrow exits | The defender picks the repair, and cameras warn when a door is blocked |
| No working fire alarm, and no announcement | Cameras see smoke, the music stops, the doors speak |
| [No lit exit signs, no emergency lighting](https://navhindtimes.in/nightclub-blaze-major-failure-in-life-safety-preparedness-report/) | Each door box has its own battery, light and AI |

We do not claim it would have changed that night.

## How it works

<img src="docs/how-it-works.png" alt="Four steps. Before opening, one AI looks for fires that trap people and another repairs the club. While people dance, cameras count bodies. All night, 240 simulated fires warn the manager. In a real fire, a battery box with offline AI stays on at each door">

## Architecture

<img src="docs/architecture.png" alt="Architecture. The floor plan goes to Gemini in the cloud, then to the attacker and defender AIs on the club computer. Cameras feed a people counter and tonight's model, which warns the manager. A battery box at every door listens, thinks offline, passes a safety limit and then shows a light and speaks">

Only the Gemini steps need the internet. Without them, a person draws the plan and checks the exits. In the test build each part runs on its own page. Joining the real cameras to the live night is work for Goa.

## One job for AI, at four moments

<img src="docs/burn.gif" width="640" alt="A wall of 1,000 small floor plans turns red where the AI chooses the fires, then almost dark after three repairs">

**1. Before opening, two AIs fight over the plan.** The attacker is a random forest. It learns from every simulated fire which kind traps people and picks the next 50. The defender burns thousands more fires to choose one repair. Then the attacker starts again on the repaired club. It always gets the last word.

**2. While people dance, the cameras count.** YOLOX-Nano finds bodies in the picture, inside the browser. No face recognition, no picture kept.

**3. All night: what if a fire starts now?** Tonight's crowd and tonight's blocked doors go into the same model. 240 fires burn in a fraction of a second, and the manager hears one sentence.

**4. In a real fire, the AI stays on in every door.** Cameras go blind in a power cut and Gemini needs a network. A battery box at each door needs neither. Somebody shouts "this door is locked" in English, Hindi or Tamil. The AI in the box understands, its light turns red, and it sends people to the next one.

<img src="docs/dark.jpg" width="820" alt="3D club with the power gone. Smoke is at the main door, its box is red, and people turn to the next green door">

*Power gone, smoke at the main door. Its box turns red and people turn to the next green one.*

**Each time something fails, a smaller AI takes over:**

| What still works | The AI that is on | State today |
| --- | --- | --- |
| Everything | Gemini reads the plan photo and checks a picture of an exit | In the app |
| No internet | YOLOX-Nano counts people, the random forest keeps burning tonight's club | In the app |
| No power | A language AI in each box understands shouts | In the app with Gemini Nano inside Chrome. Planned box: [Gemma 4 on a Raspberry Pi 5](https://developers.googleblog.com/en/mastering-edge-ai-on-raspberry-pi-with-litert-and-gemma/) |
| Battery low | Our own 32 KB net, and YAMNet for smoke alarms | In the app |

**One limit on every AI: it can turn a door's light red, it can never turn it green.** Only sensors do that. Nothing in SoundHalo locks or unlocks a door. [`mind.test.ts`](src/shared/mind.test.ts) checks this in every possible case.

| AI | Where it lives |
| --- | --- |
| Attacker, defender | [`hunt.ts`](src/shared/hunt.ts), [`repair.ts`](src/shared/repair.ts) |
| People counter | [`people.ts`](src/shared/people.ts), [`eyes.ts`](src/lib/eyes.ts) |
| Understands shouts, offline | [`mind.ts`](src/shared/mind.ts), trained by [`train-mind.ts`](scripts/train-mind.ts), and [`nano.ts`](src/lib/nano.ts) for Gemini Nano |
| Gemini, with a network | [`clubEyes.ts`](server/clubEyes.ts) |

## What we tested

Every change to `main` runs the type check, all 109 tests and a full build in [GitHub Actions](https://github.com/Nagaraj1399/soundhalo-app/actions).

| Check | Result |
| --- | --- |
| Automatic tests | 109 pass |
| Attacker against random, same 1,000 tries, no repeats, 20 runs each | About 409 kinds of trap against about 111 |
| Attack, repair, attack again | 404, then 374, 103 and 70 traps found |
| 1,000 random fires that neither AI had seen | 117 traps became 11 after three repairs. The new doors can fail too |
| The 32 KB net on 39 sentences it had not seen, in three languages, written by us | 39 understood |
| 3D crowd of 140, middle of 40 crowds, last person out | 71.8 s without SoundHalo, 43.8 s if 7 in 10 follow the boxes, 55.6 s if 4 in 10 follow |

A trap means at least 12 of 104 simulated people are caught in smoke or still inside after two minutes. All of this is our own simple model with an invented club. It finds weak spots to check. It does not certify a building or set a safe number of guests.

## Not proven yet

- No real club, real smoke or real crowd. The fire model needs a fire professional's check.
- The people counter misses people in the dark and in thick crowds. Its error in a real club is not measured.
- The camera marks in the 3D club come from the simulation. The real detector runs on the camera page.
- How many people follow a box is our assumption.
- The box is a program today. Gemma 4 on a Raspberry Pi, sensors and a certified battery come next.
- Nobody has shouted at it in a loud room yet. Turning speech into text there is the hard part.
- Konkani lines need a local speaker.
- No box can add a missing door.

## Work that came before

Live crowd simulation with warnings (US patent 11417106), AI for changing exit signs (NIST Safe Step) and directional sounders all exist. We found no product for clubs that joins the attack, the repair, the live night and stand-alone boxes. We may have missed one.

SoundHalo works beside certified alarms, exit signs, emergency lights and trained staff. It replaces none of them.

## Run it yourself

You need Node.js 22.13 or newer.

```bash
npm ci
npm run dev      # http://localhost:3000
npm test
```

Everything except the Gemini features works without a key. For those, copy `.env.example` to `.env` and set `GEMINI_API_KEY`.

## Project structure

```text
soundhalo-app
├── server.ts              starts the web server
├── server/                needs a network
│   ├── clubEyes.ts        Gemini reads a plan, looks at an exit
│   ├── club.ts            live events and the log (SQLite)
│   ├── official.ts        government alerts, NDMA SACHET feed
│   └── hotel.ts, hotelAi.ts   earlier hotel experiment
├── src/
│   ├── shared/            the models, no screen, all tested
│   │   ├── burn.ts        fire and crowd model
│   │   ├── hunt.ts        attacker AI
│   │   ├── repair.ts      defender AI and the last test
│   │   ├── tonight.ts     what if a fire starts now?
│   │   ├── people.ts      reads the people detector's answer
│   │   ├── mind.ts        32 KB net and the safety limit
│   │   └── hall.ts, crowd.ts   routes and the 3D crowd
│   ├── lib/               what the browser can do
│   │   ├── eyes.ts        YOLOX-Nano on a camera picture
│   │   ├── nano.ts        Gemini Nano inside Chrome
│   │   └── listener.ts    hears smoke alarms (YAMNet)
│   ├── rooms/             one file for each page
│   │   ├── HaloDemo.tsx   a night in the 3D club
│   │   ├── Burn.tsx       the two AIs fight, plan editor
│   │   ├── Eyes.tsx       camera page
│   │   └── ExitBox.tsx    door box, offline
│   └── twin/              3D club (Three.js)
├── scripts/train-mind.ts  trains the 32 KB net
├── public/eyes/           YOLOX-Nano model
└── .github/workflows/     tests on every change
```

**Stack:** React, TypeScript, Three.js, Web Audio, Node.js, Express, SQLite, Gemini, ONNX Runtime, MediaPipe.

**Model:** `public/eyes/yolox_nano.onnx` is YOLOX-Nano by Megvii, Apache License 2.0.
