# Stride

**[Try it live: human-stride.web.app](https://human-stride.web.app)**

**A city street of 45 animated people that runs in your browser.** They plan their own footsteps, look at each other, step around each other, make phone calls, juggle and hug.

![A street crossing full of animated pedestrians](docs/images/street.jpg)

Stride is written in TypeScript and drawn with [Three.js](https://threejs.org/). The people are not video clips or downloaded character models. Code builds their bodies and clothes, and works out a new pose for each person on screen as you watch.

You don't need animation or graphics experience to start. If you know some JavaScript, begin with the quick start.

**Contents:**
[Quick start](#quick-start) ·
[Things to try](#things-to-try) ·
[The big idea](#the-big-idea) ·
[Architecture](#architecture) ·
[Your first changes](#your-first-changes) ·
[Use it from code](#use-the-simulation-from-code) ·
[Tests](#tests) ·
[For AI agents](#for-ai-agents) ·
[Troubleshooting](#troubleshooting) ·
[Glossary](#glossary) ·
[Contributing](#contributing) ·
[License](#license-and-credits)

## Quick start

You need:

- [Node.js](https://nodejs.org/) 22.12 or later, which includes `npm`. Check with `node --version`.
- [Git](https://git-scm.com/).
- A browser with WebGL 2, such as a current version of Chrome, Edge, Firefox or Safari.

```sh
git clone https://github.com/danaia/humans3.git
cd humans3
npm ci
npm run dev
```

Open the address printed in the terminal, usually <http://localhost:5173>. Saved code changes appear in the browser automatically. Press `Ctrl+C` in the terminal to stop.

You don't need Python, an AI model or a special graphics card. The motion data is already in the repository.

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the app while you work on it |
| `npm test` | Runs every test |
| `npm run build` | Checks the types and builds the site into `dist/` |
| `npm run preview` | Serves the finished build so you can check it |

## Things to try

1. **Click a person** to follow them. Drag to orbit, scroll to zoom and press `Esc` to go back.
2. **Press `P`** to see where everyone expects to be over the next two seconds. Amber marks a predicted close pass.
3. **Press `S`** to see the skeleton inside each person.
4. **Open Scenarios** and choose **Near miss** to send two people towards each other.
5. **Press `R`** to generate a new crowd.

| Predicted paths (`P`) | Skeleton (`S`) |
| --- | --- |
| ![Arrows on the ground showing predicted paths](docs/images/paths.jpg) | ![A walker with his skeleton drawn on top](docs/images/skeleton.jpg) |

<details>
<summary><strong>All keyboard shortcuts</strong></summary>

| Key | Action |
| --- | --- |
| `Space` | Play or pause |
| `.` | Pause and step forward 1/30 second |
| `←` `→` | Previous or next person |
| `1`–`9` | Follow one of the first nine people |
| `0` | Portrait of person 26 |
| `G` / `W` / `J` | Follow Nico the juggler / Arthur with his walking frame / Kai |
| `H` | Hair settings for the person you are following |
| `P` / `S` | Show paths / skeletons |
| `B` | Turn the realism effects on or off |
| `M` | Street sounds on or off |
| `R` | New crowd |
| `F` | Full screen |
| `Esc` | Close a panel or return to the street |
| `?` | Show the controls |

</details>

## The big idea

Everything in Stride follows from three questions:

1. **Who is this person?** Height, walking style, patience, clothes.
2. **Where are they going?** Where the next foot lands and who is in the way.
3. **What does their body look like right now?** The position of every joint.

Each question has its own data type, and each type feeds the next:

```mermaid
flowchart LR
  Seed["Seed<br/>a number"] --> Person["Person<br/>who they are"]
  Person --> Walker["Walker<br/>where they are going"]
  Walker --> Pose["Pose<br/>where each joint is"]
  Pose --> Actor["Actor<br/>what you see"]
```

| Type | Plain English | Made by |
| --- | --- | --- |
| `Person` | A character sheet: height, cadence, patience, outfit | `identity()` in [identity.ts](src/identity.ts) |
| `Walker` | The brain and feet: route, next step, current action | `Walker` in [crowd.ts](src/crowd.ts) |
| `Pose` | A snapshot of the skeleton at one moment | `pose()` in [walk.ts](src/walk.ts) |
| Actor | The 3D meshes that follow the pose | `actor()` in [actor.ts](src/actor.ts) |

A **seed** is a starting number for the random choices. The same seed gives the same crowd, which makes bugs repeatable.

### What happens in each frame

The browser calls `draw()` in [main.ts](src/main.ts) for every new frame:

```mermaid
flowchart TD
  A["1. Tick<br/>move every Walker forward in steps of up to 1/120 s"] --> B["2. Camera<br/>follow the selected person"]
  B --> C["3. Pose<br/>skip people out of view, pose the rest"]
  C --> D["4. Render<br/>draw the scene and effects"]
  D --> A
```

Step 1 knows nothing about the screen. That separation lets the tests run the whole crowd without opening a browser.

### How a step works

While one foot is on the ground, the walker has already chosen where the other foot will land. The body travels smoothly between those points. Then `pose()` works backwards: if the hip is *here* and the foot is *there*, how must the knee bend? This is called **inverse kinematics**, or IK. It lets a planted foot stay still on the ground.

The natural sway of the hips, chest and arms comes from recorded curves in [walks.json](src/walks.json), generated in advance with [NVIDIA Kimodo](https://research.nvidia.com/labs/sil/projects/kimodo/).

## Architecture

```text
humans3/
├── index.html    Page layout, buttons and panels
├── src/          The app
├── public/       Faces, sounds and other files the browser loads
├── tests/        Automated checks
├── tools/        Optional scripts that regenerate the data files
└── docs/         Detailed design notes and images
```

The files in `src/` fall into seven modules. You can learn one at a time.

### 1. People: who is on the street?

| File | Job |
| --- | --- |
| [identity.ts](src/identity.ts) | Turns a seed into a `Person`. Also holds small math helpers such as `mix`, `clamp` and `smooth` |
| [wardrobe.ts](src/wardrobe.ts) | Lists the outfits and colors |

**Start here.** These files are mostly plain data and arithmetic.

### 2. Simulation: where does everyone go?

| File | Job |
| --- | --- |
| [crowd.ts](src/crowd.ts) | `population()` creates the cast. `Walker` plans steps, avoids people and runs actions |
| [traffic.ts](src/traffic.ts) | Predicts everyone's next two seconds and spots conflicts |
| [attention.ts](src/attention.ts) | Decides where someone looks and how they react |
| [conversation.ts](src/conversation.ts) | Times the speaking and listening |
| [jog.ts](src/jog.ts) | Steering and arm motion for a runner. No one in the current cast jogs, but the tests cover it |

`crowd.ts` is the largest file. Read `population()` first, then `tick()`, then `advance()`.

### 3. Motion: how does a body move?

| File | Job |
| --- | --- |
| [walk.ts](src/walk.ts) | Turns a `Walker` into a `Pose` |
| [motion.ts](src/motion.ts) | Reads and blends the recorded walking curves |
| [actions.ts](src/actions.ts) | Arms and gestures. `twoLink()` is the IK solver for elbows and knees |

### 4. Characters: who does something special?

| File | Who |
| --- | --- |
| [juggle.ts](src/juggle.ts) | Nico and his six juggling tricks |
| [audience.ts](src/audience.ts) | Mia and Leo, the children who watch him |
| [rollator.ts](src/rollator.ts) | Arthur's walking frame |
| [couple.ts](src/couple.ts), [embraceHands.ts](src/embraceHands.ts) | The couple outside the café |
| [smoke.ts](src/smoke.ts), [smokingGrip.ts](src/smokingGrip.ts) | The smoker by the traffic light |
| [phone.ts](src/phone.ts), [callGrip.ts](src/callGrip.ts) | The phone, its screen and the hand holding it |

### 5. Appearance: what do people look like?

| File | Job |
| --- | --- |
| [actor.ts](src/actor.ts) | Brings one person's body, props, shadows and skeleton view together |
| [person.ts](src/person.ts) | Assembles the body |
| [skin.ts](src/skin.ts) | Builds surfaces and attaches them to bones |
| [garment.ts](src/garment.ts), [cloth.ts](src/cloth.ts), [drape.ts](src/drape.ts), [fabric.ts](src/fabric.ts) | Clothes, moving hems and skirts, and fabric texture |
| [head.ts](src/head.ts), [portrait.ts](src/portrait.ts) | Neck, accessories, face and expressions |
| [hair.ts](src/hair.ts), [hairStyles.ts](src/hairStyles.ts), [hairMotion.ts](src/hairMotion.ts) | Hair drawing, cuts and movement |

### 6. World and rendering: how is it drawn?

| File | Job |
| --- | --- |
| [street.ts](src/street.ts), [streetDetail.ts](src/streetDetail.ts) | Road, buildings, trees and light |
| [lod.ts](src/lod.ts) | Uses simpler shapes for distant people to save work |
| [realism.ts](src/realism.ts), [realismShaders.ts](src/realismShaders.ts) | Soft shading, lens blur and glow |
| [pathOverlay.ts](src/pathOverlay.ts) | The arrows you see with `P` |

### 7. App: what connects it all?

| File | Job |
| --- | --- |
| [main.ts](src/main.ts) | Startup, camera, input and the frame loop |
| [realismControls.ts](src/realismControls.ts) | The Realism panel |
| [ambience.ts](src/ambience.ts) | Street sounds and footsteps |
| [styles.css](src/styles.css) | The look of the interface |

### Where should I look?

| I want to change… | Open |
| --- | --- |
| Clothes or colors | [wardrobe.ts](src/wardrobe.ts) |
| Height, pace or personality | [identity.ts](src/identity.ts) |
| Who appears and where they start | `population()` in [crowd.ts](src/crowd.ts) |
| How people avoid each other | [traffic.ts](src/traffic.ts), then `navigate()` in [crowd.ts](src/crowd.ts) |
| Body movement | [walk.ts](src/walk.ts) |
| Buttons and shortcuts | [index.html](index.html) and [main.ts](src/main.ts) |

For the reasoning behind each system, read the [design notes](docs/design-notes.md).

## Your first changes

Keep `npm run dev` running while you try these. Run `git diff` to see what you changed.

### 1. Give someone a red hoodie

In [src/wardrobe.ts](src/wardrobe.ts), find the second line in the `men` list:

```ts
['hoodie', 'jeans', '#404045', '#334256'],
```

The values are the top, the trousers and the color of each. Change `#404045` to `#d03030`, save, then press `2` in the browser to follow him.

> Edit existing outfits rather than adding lines. People refer to outfits by position, so an extra line changes other people's clothes.

### 2. Start in slow motion

In [src/main.ts](src/main.ts), change `defaultSpeed` from `0.875` to `0.25`. Watch how each foot rolls from heel to toe.

### 3. Change a walking style

In [src/identity.ts](src/identity.ts), find the `walks` table. Each row is a style, in the same order as the `styles` list above it. The first number is steps per minute. Change the first row's `110` to `80` and follow person 1. Their pace also depends on their build and personality, so it won't be exactly 80.

The tests check for natural movement, so a bold experiment may make one fail. Undo it, or work out what the test is protecting.

## Use the simulation from code

You can run the crowd without a browser. Save this as `hello.ts` in the project folder:

```ts
import { population } from './src/crowd'
import { pose } from './src/walk'

const crowd = population(1) // The seed. Try 2 for a different crowd.

// Simulate two seconds, 1/120 second at a time.
for (let i = 0; i < 240; i++) {
  for (const walker of crowd) walker.tick(1 / 120, crowd)
}

const first = crowd[0]
console.log(crowd.length, 'people')
console.log('Person 1 is', first.status)
console.log('Head height:', pose(first).head.y.toFixed(2), 'm')
```

Run it with `npx tsx hello.ts`.

Useful parts of a `Walker`:

| Code | Meaning |
| --- | --- |
| `walker.p` | Their `Person` data |
| `walker.status` | What they are doing, as text |
| `walker.center.pos` | Their position on the ground |
| `walker.speed` | Speed in metres per second |
| `walker.request('look')` | Ask them to stop and look. Also accepts `'phone'` and `'pickup'`. Seated, talking and some named characters ignore it |
| `walker.setGait(4)` | Ease into another walking style, numbered 0–5 |

Distances are in metres and time is in seconds. `y` points up, the main crosswalk runs along `x` and the sidewalks run along `z`. The app counts people from 1, but the code counts from 0, so person 2 is `crowd[1]`.

Stride is an app, not a package on npm. To reuse a part, copy it with the files it imports.

## Tests

Run everything before you share a change:

```sh
npm test
npm run build
```

The full suite can take a minute or so. While you work, run just the file you need:

```sh
npx tsx tests/traffic.mjs
```

| If you changed… | Run |
| --- | --- |
| Walking or feet | `tests/walk.ts`, `tests/shoes.ts` |
| Avoidance | `tests/traffic.mjs`, `tests/scenarios.ts` |
| Faces, hair or gaze | `tests/heads.mjs`, `tests/attention.mjs` |
| Clothes | `tests/cloth.mjs` |
| Rendering or detail levels | `tests/realism.mjs`, `tests/lod.mjs` |
| A character | `tests/juggle.mjs`, `tests/audience.mjs`, `tests/rollator.mjs`, `tests/smoker.mjs`, `tests/jog.mjs` |

The tests are ordinary scripts. They simulate people, measure things such as whether a planted foot slips, and stop with an error if something is wrong. The numbers they print are measurements, not failures.

## For AI agents

This section is for coding agents, and for people directing one. It covers how to run Stride, rebuild it elsewhere and extend it safely. Read [The big idea](#the-big-idea) and [Architecture](#architecture) first.

To hand the project to an agent, start with a prompt like this:

> Read the "For AI agents" section of README.md. Then [your task]. Follow the rules, run the listed checks and report anything that fails.

### Set up and check

```sh
npm ci
npx tsc --noEmit
npm test
```

All three should finish without errors before you change anything. The dev server (`npm run dev`) keeps running until it is stopped, so start it in the background. The simulation runs in Node, so most changes can be checked without a browser. Changes to appearance still need one.

### Rules that must stay true

1. **Same seed, same crowd.** In the simulation, use `seededRandom` or `noise`, never `Math.random()`. An extra call to an existing random stream changes every value after it. Give a new trait its own stream, as `traits()` does in `identity.ts`.
2. **Simulation time only.** Drive movement from `walker.time` and the `dt` passed to `tick()`.
3. **The simulation stays independent of the page.** `crowd.ts`, `walk.ts` and the files they import must load in Node. Don't use `document`, `window` or `fetch` when they load.
4. **Data flows one way.** `Person` → `Walker` → `Pose` → actor. Drawing code must not steer a walker.
5. **Planted feet don't move.** Change future steps, not the one already on the ground.
6. **Order is meaning.** People, faces, outfits and walking styles are looked up by position. Add people at the end of `population()`. Don't insert or reorder.
7. **Units are fixed.** Metres, seconds and radians, with `y` up.
8. **Generated files are not edited by hand.** These are `public/heads.bin` and the `.json` files in `src/`.

### Recipe: add a person

At the end of `population()` in `src/crowd.ts`, just before `return crowd`:

```ts
const guest = identity(seed * 51437, 3, 2, 9) // seed, face, style, outfit
crowd.push(new Walker(guest, crowd.length, 0, 0, ['z', 1, -27, -6.22]))
```

The last list is the route: axis, direction (`1` or `-1`), starting point and lane.

- Use faces 0–11, styles 0–5 and outfits 0–30. Higher face and outfit numbers include the named characters, and outfit 45 doesn't exist.
- Start well away from other people. Starting this same guest at `-11` made two tests fail, one because people came too close together.
- `tests/heads.mjs` expects exactly 45 people. Update that number, and the "45 people" text in `index.html` and this README.

### Recipe: add an action

1. Add an entry to `actions` in `src/crowd.ts`, such as `wait: 'Wait'`. The walker can now stop for it, and it appears in the Scenarios menu.
2. Add a matching icon to `icons` in `src/main.ts`. The type check fails until you do.
3. Set how long it lasts in `Walker.duration`. The default is about 2.5 seconds.
4. For a new movement, add its timing to `gesture()` and its arm targets to `aimArm()`, both in `src/actions.ts`. Without this, the person simply stands still.
5. Add a check to `tests/scenarios.ts`.

### Other extensions

| Goal | Start with | Watch out for |
| --- | --- | --- |
| A new outfit | Change a row in `wardrobe.ts` | Adding a row shifts other people's outfits |
| A new walking style | `styles` and `walks` in `identity.ts`, plus a matching entry in `walks.json` | A seventh style changes the random blend for the whole crowd |
| A character with a routine | `juggle.ts` and how `crowd.ts`, `walk.ts` and `actor.ts` use it | Give it a test like `tests/juggle.mjs` |
| A new prop | `phone.ts` or `rollator.ts`, attached in `actor.ts` | Free its geometry and materials in `dispose()` |
| A new place | `street.ts`, plus `ends`, `starts` and `population()` in `crowd.ts` | Routes and lanes are matched to this street by hand |

### Rebuild it in another project or engine

Build in this order and get each stage working before the next. Each one is useful alone.

| Stage | Build | Copy or port from | Done when |
| --- | --- | --- | --- |
| 1 | Seeded people | `identity.ts`, `wardrobe.ts` | The same seed gives identical people |
| 2 | One walker on an empty street | `Walker`, `motion.ts`, `walks.json` | Steps alternate and the body moves smoothly |
| 3 | A stick figure | `walk.ts`, `twoLink()` in `actions.ts` | Planted feet don't slide and bones keep their length |
| 4 | A crowd | `traffic.ts`, `navigate()` in `crowd.ts` | People pass without overlapping |
| 5 | Bodies and clothes | `skin.ts`, `person.ts`, `garment.ts` | Shoes meet the ground |
| 6 | Faces, hair and gaze | `portrait.ts`, `hair.ts`, `attention.ts` | Eyes move before the head |
| 7 | Characters, street and effects | The remaining modules | It matches the original side by side |

The files import each other, so for a TypeScript project it is easier to copy all of `src/` and remove what you don't need. For another engine, port stages 1–4 first: they are mostly math, with Three.js used for vectors and rotations. Compare your numbers with the original using the [Node example](#use-the-simulation-from-code).

Check [License and credits](#license-and-credits) before copying anything. Keep the third-party notices with the files they cover.

### Before you say it is done

- [ ] `npm test` and `npm run build` pass. If you changed a test, explain why.
- [ ] The same seed still gives the same result twice.
- [ ] Visible changes were checked in a browser, with no console errors.
- [ ] New behavior has a test, and this README still matches the code.
- [ ] Your report lists anything you skipped or could not check.

## Troubleshooting

| Problem | Try |
| --- | --- |
| `npm ci` fails or complains about the engine | Check that `node --version` is 22.12 or later |
| "Unable to load Stride" | Turn on hardware acceleration in the browser, then reload. The browser console has the full error |
| It runs slowly | Open **Realism** and choose **Fast**, or press `B`. A smaller window also helps |
| There is no Realism button | Your graphics hardware lacks a feature it needs. The rest of the app still works |
| It starts paused | Your system asks for reduced motion. Press `Space` |
| There is no sound | Sound starts off. Press `M` |

## Glossary

| Word | Meaning |
| --- | --- |
| **Cadence** | Steps per minute |
| **Gait** | A style of walking |
| **Inverse kinematics (IK)** | Working out joint angles from where a hand or foot needs to be |
| **Level of detail (LOD)** | Drawing simpler shapes for things that look small |
| **Mesh** | A 3D surface made of triangles |
| **Pose** | The position of every joint at one moment |
| **Seed** | The number that makes random choices repeatable |
| **Shader** | A small program that runs on the graphics card |
| **Skinning** | Making a mesh bend with the bones inside it |
| **Tick** | One small step of simulated time |

## Regenerating the data (optional)

You can skip this unless you want to change the source motion or faces. The scripts in [tools/](tools/) are run by hand, and their results are saved in the repository.

- **Motion:** the Python scripts create `walks.json`, `pickup.json`, `phone.json` and `juggle.json` with Kimodo. Follow the [setup steps](docs/design-notes.md#regenerate-the-motion-curves-optional).
- **Faces:** `bake_heads.mjs` creates `public/heads.bin`. It needs Humans 2, a separate project that isn't included here.

## Contributing

1. Fork the repository and create a branch: `git switch -c my-change`.
2. Make one focused change.
3. Run `npm test` and `npm run build`.
4. Look at the result in the browser. For movement, check **Side view** at 0.25× speed.
5. Open a pull request that says what changed and why. Add a before-and-after picture if it is visible.

Two habits keep the project working:

- **Use the seeded helpers.** Call `seededRandom` or `noise` from [identity.ts](src/identity.ts) instead of `Math.random()`, so crowds stay repeatable.
- **Use simulation time.** Animate from `walker.time`, not the system clock, so pause and slow motion work.

Found a bug? Open an issue with your browser, the person's number and the steps to reproduce it.

## License and credits

Stride's own code is released under the [MIT License](LICENSE). You can use, change and share it, including in commercial work, as long as you keep the copyright and license notice.

Stride also builds on the work of others. Those parts keep their own terms:

| Project | Used for | Terms |
| --- | --- | --- |
| [Three.js](https://threejs.org/) | 3D graphics | MIT |
| [NVIDIA Kimodo](https://github.com/nv-tlabs/kimodo) | Source motion, generated in advance | See the project |
| [USC ICT FaceKit](https://github.com/USC-ICT/ICT-FaceKit) | Face shapes | [MIT](public/ICT-LICENSE.txt) |
| [HairDeck](https://github.com/hyz317/HairDeck) | Hair shapes | [Apache 2.0](public/HAIRDECK-LICENSE.txt) |
| Hair shader by Sander Mørch-Jensen | Hair shading | [MIT](public/HAIR-SHADER-LICENSE.txt) |
| [three-drape](https://github.com/serdarozturk/three-drape) and NeDO | Optional skirt simulation | [Apache 2.0](public/three-drape/LICENSE), [notice](public/three-drape/NOTICE) |

The research and video references are in the [design notes](docs/design-notes.md#references-and-limits).
