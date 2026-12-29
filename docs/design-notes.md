# Stride design notes

The detailed reference for how each part of Stride behaves and why. New here? Start with the [README](../README.md).

Thirty-five walkers and an older man using a walking frame share a city block with a street juggler, two children watching him, three phone readers, a smoker and a couple embracing outside the café. Two walkers are on separate phone calls and two walk and talk together. Live footstep planning and inverse kinematics adapt motion generated offline with [NVIDIA Kimodo](https://research.nvidia.com/labs/sil/projects/kimodo/). Run the viewer with Node 22.12 or later, npm and a browser with WebGL 2.

```sh
npm ci
npm run dev
```

## Realism on Mac

Open **Realism** (the aperture icon on narrow screens) to adjust the image while walking or paused. Press **B** or choose **Show original** to compare the same camera and cast. **Intensity** mixes the lighting, surface detail and camera effects. At zero the viewer renders directly to the canvas. Settings are saved in this browser. **Reset** restores the starting look.

- **Balanced** starts with a 2.4 megapixel limit for the scene buffers. **Fast** limits them to 1.2 megapixels and uses fewer shading and lens samples. **High** allows 4.2 megapixels for larger Retina displays. The canvas and controls stay the same size. High and Balanced look identical when the drawing buffer fits both budgets.
- **Exposure** changes brightness in stops before highlight compression. **Contact shading** adjusts screen-space ambient occlusion around nearby surfaces. **Highlight glow** diffuses bright areas.
- **Depth of field** follows the camera target. Try **Portrait** to soften the storefront behind a face. Set it to zero to study the full scene. Skeleton mode disables defocus to keep the rig legible.

The effect runs locally in WebGL 2. Without `EXT_color_buffer_float`, Stride keeps the original render path and hides the Realism menu. No model server or NVIDIA hardware is needed. The separate WebGPU cloth solver remains optional.

### Renderer integration

`src/realism.ts` owns the offscreen buffers and fullscreen passes. For a perspective camera with a standard centered projection, replace the final scene draw with the following pattern.

```ts
const effects = new RealismRenderer(renderer)

// After updating the scene and camera each frame
effects.render(scene, camera, camera.position.distanceTo(target))
```

Call `effects.reset()` after cuts and changes to the lighting or settings. For a paused view, reset once and call `effects.render(scene, camera, focusDistance, false, true)` until it returns false. This resolves eight jittered samples without additional simulation ticks. Call `effects.dispose()` when retiring the renderer.

The pipeline uses linear half-float color and depth, half-resolution occlusion with depth-aware filtering, camera reprojection, lens blur, highlight diffusion and a filmic curve. When following a person, pass the head mesh as the optional sixth argument to `render`. The renderer uses its previous transform to track facial detail and blends back to camera motion around the hair and neck. Depth and local color checks reject stale samples from moving limbs and loose hair. On Retina displays the final pass sharpens interpolation during upscaling. A paused view reuses the first sample’s shadow map. Fast movement can still cause shimmer or soft edges. The sidewalk grain and instanced leaves are seeded scene details in `src/streetDetail.ts`. They remain anchored during playback. Upscaling uses spatial filtering and the temporal pass operates at the internal render size.

## Street sounds

Click the speaker or press **M** to turn on the street ambience. Sound starts muted and loads on demand. Pausing playback or hiding the tab fades it out. The trees, distant traffic and café chatter run on separate loops at natural speed. Nearby footsteps follow the animation, including changes in walking pace. Orbit the camera to hear people pass on either side, or switch to **Overhead** to hear the block from farther away.

## Follow a walk

- Click a person to follow them. The left and right arrows cycle through all 45 people. The numbers 1–9 select the first nine. Press **0** for portrait 26, then **→** to see 27–45. Esc returns to the street.
- Choose **Couple** in the camera menu to follow the woman and man outside the café, people **44** and **45**. They kiss, wrap their arms around each other and rest forehead to forehead before meeting each other’s gaze again. The sequence repeats every 12 seconds. **Portrait** frames both faces and **Side view** shows the full pose.
- Press **G** or choose **Juggler** in the camera menu to follow Nico, person **32**, beside the storefront. His label names the current trick. Try **Front view** for the patterns or **Side view** to watch his wrists cushion the catches. Press **R** to replay the show with a new crowd and routine.
- From the juggler view press **→** once to follow Mia, age nine, and again for Leo, age four. Mia walks up first. Leo follows her and sits beside her.
- Press **W** or choose **Walking frame** in the camera menu to follow Arthur, person **31**. Side view shows his uneven steps and how he leans on the grips. Press **R** to vary his rhythm with the next crowd.
- Toggle **Paths** with **P** to see each walker's two-second prediction on the ground. Cyan shows a clear path and amber marks a predicted close pass. The dot marks one second, the arrowhead marks two seconds and a ring shows a walker expected to stay in place. Choose **Overhead** to compare the paths across the crowd.
- Press **J** or choose **Kai** in the camera menu to follow person **30**, who walks briskly in a black hoodie. Try **Side view** for foot contact or **Front view** to see how he moves his shoulders through a gap. Press **R** for another crowd and different arm and route variations.
- Click a walker's label to open **Gait & hands**. Compare six gaits on the same body. Cadence is the preferred number of steps per minute. Step length is the distance between alternate footfalls in a straight walk. People shorten their steps in turns and traffic. Changes ease in during playback.
- **Natural** varies the movement of each arm independently. Some walkers briefly rest one hand in a pocket, adjust a jacket or hold a backpack strap. Try **Free swing**, **One pocket**, **Both pockets** or **Hand to chest** to override it. Phone actions temporarily override the hand pose.
- Choose **Sidewalk** in the camera menu to see a standing phone reader. Press the right arrow to see the second reader, then again for the person seated by the wall. The menu also offers side, front, rear and overhead views. Drag to orbit and scroll or pinch to zoom.
- Choose **Phone view** for a close-up of the screen. Use the arrows to cycle through the three sidewalk readers. At 0.25× speed you can see the thumb lift while the conversation glides to a stop.
- Choose **Portrait** for a head and shoulders view. Use the arrows to compare people, drag to see their profiles and press period to step through a blink. Starting a scenario keeps this close-up. Try **Near miss** at 0.25× to see the eyes lead the head and the brows rise before the walkers pass. Zooming in from a full-body view also moves the camera target up to the head.
- Follow a person and choose **Hair** or press **H**. Try the 12 cuts in **Portrait**, drag to check the profile, and adjust **Density** from 50% to 140%. Settings follow that person through camera changes. **Reset hair** restores their original look. Regenerating the cast starts fresh. People wearing caps keep a short cut under the hat.
- With the opening cast, watch **02** and **15** exchange a glance and a smile in the first two seconds. Follow **07** at about seven seconds to see a frown build during a forced wait. Leave automatic events on for these examples.
- Playback starts at **0.875×**, halfway between 0.75× and 1×. Speed changes the clock for the whole crowd. Choose 0.25× to study foot roll. Space pauses, period advances 1/30 second, S shows the skeleton, R generates the next cast and F toggles full screen. Reduced motion starts paused.

## Direct a scenario

Open **Scenarios** in street view to follow an available pedestrian, or click a person first. Selecting an action resumes playback. The label below the person shows what they are doing.

- **Check phone** slows the walker, draws a phone, tilts the screen toward their eyes and scrolls through a conversation before they put it away.
- **Phone call** follows caller 24. Select it again to switch between 24 and 25. One talks with broad, open-palmed gestures, the other uses shorter beats near the chest. Their hands settle as they listen. **Portrait** shows the phone grip, head tilts and mouth movement. Both calls are silent.
- **Stop and look** settles the walker onto one foot and turns their head and shoulders to scan the street.
- **Pick up phone** places a phone ahead of the planned stop. The walker plants both feet, crouches, lifts the phone, turns it upright and slides it into their right front pocket.
- **Near miss** follows two oncoming walkers as they notice each other, shorten their steps and turn their shoulders to pass. The planner prefers the selected walker when a suitable pair is available.
- **Walk around** asks the person ahead to pick up a phone. The camera follows the approaching walker as they choose a path around the crouching person. Follow person 10 in the opening scene for a spontaneous example.
- **Walk & talk** follows companions 22 and 23 together. The walker in the sand zip-up punctuates a story with one or both hands. The listener nods, looks ahead and makes smaller gestures when replying. Switch to **Portrait** for the facial movements. The conversation is silent.

**Automatic events** starts on. Switch it off to direct actions yourself. Walkers finish any action already underway and continue to avoid one another. Regenerating the crowd preserves this setting.

## How it works

Each walker gets a repeatable seed and a blend of two gait profiles, Interpolated noise varies cadence, step length, arm swing and glances. It acts on future steps and pose parameters. A planted foot retains its world-space anchor.

The companions share a route clock and take independent steps on parallel paths. They slow together for someone crossing their path and reappear together at the start. Their dialogue drives jaw movement, glances and wrist targets. They stay together during automatic events, so individual gait edits and solo scenarios apply to the 30 ordinary walkers.

Build, limb lengths, patience, attention and agility vary independently of the gait preset. Build influences preferred speed, stance width, pelvic shift and time spent on both feet. Some walkers favor one leg independently of their build. Attention affects how frequently someone checks their surroundings. Patience influences passing distance and the likelihood of checking a phone.

The six styles use [Kimodo-SOMA-RP-v1.2](https://huggingface.co/nvidia/Kimodo-SOMA-RP-v1.2). Each source take follows a six-second straight path at a specified speed. The converter aligns alternating heel strikes and fits periodic curves to the 3D joint trajectories across several strides. It subtracts the model's smoothed ground path from the hip and ankle positions, following the [Kimodo motion representation](https://research.nvidia.com/labs/sil/projects/kimodo/assets/kimodo_tech_report.pdf). This preserves weight transfer when the planner redirects a walk. Changing gait blends the curves without restarting the step.

The converter measures shoe pitch relative to the ground plane, so turning a foot outward does not exaggerate toe-down rotation. The thigh and shin define the direction of knee bend. As the leg straightens and that direction becomes ambiguous, the converter reduces its influence. The runtime combines the captured direction with steering and uses the resulting bend plane for both the IK and trouser rig.

The rig uses the [FAA body dimensions](https://hf.tc.faa.gov/hfds/download-hfds/hfds_pdfs/Ch14_Anthropometry_and_biomechanics_Oct2009.pdf#page=26) as guides for shoulder breadth, ear height and the notch at the top of the breastbone. Head size varies with stature around a [figure drawing reference of 7½ heads](https://www.thedrawingsource.com/figure-drawing-proportions.html). The trunk fills the remaining height after accounting for the legs, neck and skull. Hair and hats sit outside this measurement.

Each [collarbone](https://openstax.org/books/anatomy-and-physiology-2e/pages/8-1-the-pectoral-girdle) pivots independently with the arm swing. The chest and sleeve share an armhole that moves with that collarbone. The collar stays on the chest while the [neck](https://openstax.org/books/anatomy-and-physiology-2e/pages/11-3-axial-muscles-of-the-head-neck-and-back) bends and turns with the head. Compare **Side view** and **Front view** with the skeleton on to see how the shoulders move relative to the ears and hips.

An untucked hem trails the hip shift. During a free swing the arm hangs from the shoulder toward the hip, with a slight bend at the elbow. The wrist swings inward as it passes the hip. Near a neighbor, the walker draws the elbow back. Sleeves and hands can brush through the clothing.

For the pickup, Kimodo receives eight timed sets of targets for the two feet and the right hand. The baked take supplies hip motion, spine pitch, shoulder twist and both wrist paths. The browser adapts the crouch depth to the person's reach and solves the elbows and knees against the grip and foot targets. The phone stays flat on the pavement until the fingers close. Its size stays constant as the wrist turns it upright. The pocket opening moves with the pelvis and hides the phone progressively as it slides inside.

For the phone check, ten timed targets guide the feet and right wrist from the hip to reading height and back. The viewer fits this motion to each person's shoulders and arm lengths. The sidewalk readers use the reading portion with individual weight shifts and a separate seated leg pose.

The thumb pad and the message thread follow the same drag in phone coordinates. After release, the thread decelerates from the thumb's last speed while the thumb lifts and returns. Readers pause between swipes, sometimes scroll back and hold their place when they glance up. The conversation is a repeating, locally drawn texture. Only its vertical offset changes during playback, so the header and message field stay still.

Each walker looks up to 2.3 seconds ahead to compare openings on either side of the person in front. They spread turns over several short steps, turn the swing foot and shoulders into the curve, and draw in the arm nearest each neighbor. The planner checks the swept shoe path, the space each body needs and the forward reach of someone bending down. If a gap narrows, the walker slows before landing and tries a smaller step before sidestepping or yielding.

For a planned stop, the leading shoe lands near its final position. The hips continue forward as the trailing shoe settles. The knees soften and the torso shifts over the supporting leg. Patience and agility affect the width, stagger and timing of the stop.

Both legs contribute to a single pelvis adjustment. The rig uses each take's knee bend and the walker's limb lengths to estimate how far the leg can reach. A planted shoe stays fixed while the hip gives way. An airborne shoe can lift to take up the difference. The back absorbs part of the adjustment so a long step doesn't jolt the head. These are local adaptations of the [footplant cleanup problem](https://research.cs.wisc.edu/graphics/Gallery/kovar.vol/Cleanup/).

The hips load the planted foot and the chest counterbalances. The shoulders turn more independently of the pelvis as the stride lengthens, informed by [research on trunk coordination](https://pubmed.ncbi.nlm.nih.gov/20171890/). The torso and arms carry some of the previous stride's speed through a stop or restart. The forearm follows the upper arm with a small delay applied to the motion curves when the gait is blended. When a sudden yield leaves a foot ahead of the hips, the supporting knee straightens gradually as the other foot comes back underneath the body.

The simulation advances in steps of at most 1/120 second and includes the fractional step on each display frame. It plans world-space footfalls and carries the body's velocity through them. Two-link inverse kinematics adapts the legs to each body and a separate toe joint lets the heel lift while the forefoot stays down. Each body is built from cross sections and skinned to a generated rig. The local JPEGs are generated surface textures for the faces and storefront.

## Clothing

In the opening cast, press **1** for a puff-sleeve blouse and pleated skirt, **2** for a charcoal hoodie and jeans, **3** for a navy suit, **6** for the olive overshirt and **7** for a quilted jacket with cargo trousers. Select **Front view** or **Side view** and press period to step through a stride. Regenerating the cast pairs new proportions with the patterns and palettes in `src/wardrobe.ts`.

The sleeves and trouser legs follow the angle bisectors at the elbows and knees. Loose hems have damped secondary motion, with separate hinges for the open overshirt fronts. The skirt follows both thighs, including in a crouch. The fabric shader samples the garment before skinning so the weave moves with the cloth.

At the two nearest detail levels, a browser with WebGPU can also run [three-drape](https://github.com/serdarozturk/three-drape) on a 112-vertex skirt with a pinned upper ring and six moving thigh colliders. The app loads the solver and its NeDO weights locally on demand. It blends the resulting hem offsets into the skinned pleats. WebGL 2 handles rendering throughout. At a distance or without WebGPU, the skirt keeps its IK and wind motion. The CPU solver runs only in the clothing test. See the [license](../public/three-drape/LICENSE) and [credits](../public/three-drape/NOTICE).

## Shared pedestrian planning

About twelve times per simulation second, `src/traffic.ts` takes a snapshot of the whole group before the next walker moves. Each person contributes nine positions spanning the next two seconds. The prediction follows the committed step, then lets sideways travel decay and forward speed approach the walker's preferred pace. A person stopping for an action is expected to brake and stay put.

Each nearby pair shares one closest-approach calculation across the eight time intervals. Oncoming walkers share the sideways adjustment. At a crossing the later arrival eases off, with a consistent priority for near ties. A walker catching up uses the group's predicted positions to compare both passing lanes. Multiple conflicts constrain the same next footstep. The walking pair and directed near misses keep their coordinated routes.

The eyes pick up a likely conflict before the shoulders turn. The torso shifts away, the nearer shoulder draws back and the neck compensates to keep the gaze steady. When both sides are crowded, both elbows tuck in without adding the two leans together. Motion blends on the simulation clock between forecasts.

After a hold-up, some walkers briefly quicken their steps as space opens beside the person ahead. Patience and agility influence a seeded choice made once per encounter. Cadence rises over two footfalls and eases back over three, with a small forward lean. The shared forecast includes that change. A new conflict or deliberate stop can cut the burst short. The gait controls retain their original settings.

Predictions guide future steps. Each footfall still checks body clearance through the entire step and checks shoes against committed footprints. A walker can still stop when there is no safe gap. A step already in progress keeps its planted foot.

### Kai’s brisk walk

Kai wears a black hoodie and walks at a preferred 140 steps per minute with a 64 cm step. He follows his crosswalk lane and slows down or steps aside for other pedestrians. Press **J** to follow him.

### Diagonal crossings

The other walkers start on straight routes. On later trips, walkers in outside lanes have a 6% chance to aim toward the middle of the far curb. Only one walker at a time can take this route. They follow that line across the road, adjusting each footfall to make room for others. Look for **Crossing diagonally** in the follow view. The overhead camera shows both directions of travel.

### Arthur’s walk

Arthur takes short steps along the outer edge of the crossing with a four-wheeled walker. He spends less time on his left foot and dips into the handles as it takes his weight. Each pair of steps has its own pace, including occasional hesitations. The rhythm repeats for the same crowd. Both hands track the handles, the wheels turn with distance and the crowd checks space for the front wheels when planning a crossing. `tests/rollator.mjs` checks his timing, grip, foot contact and clearance.

### Nico’s juggling routine

Nico alternates two-handed tricks with crossing throws. Each set shuffles all six tricks, plays each once and returns to a short cascade between them. The order is repeatable for the same crowd.

| Trick | What to watch |
| --- | --- |
| Columns | The outside pair goes straight up together, then the middle ball rises between them. |
| Box | The red ball travels quickly from hand to hand under two vertical throws. |
| Three-ball flash | Three high throws give Nico time to clap before the first ball lands. |
| Reverse cascade | Both hands throw from the outside and catch near the centre. |
| Half shower | One hand throws over the top and the other sends its ball underneath. |
| Tennis | The same red ball repeatedly passes over the others in alternating directions. |

Kimodo supplies hip and shoulder motion over six hand cycles with both feet planted. In `src/juggle.ts`, each coloured ball has its own catch and release times. Each throw follows a parabola to the next catch. The hand and held ball share a target, and arm IK adapts the reach. Nico tracks the top of the pattern and lifts his chin for the flash. All three balls share a single instanced mesh.

Press **Space** to pause and **.** to step through a catch. `tests/juggle.mjs` checks the shuffle, continuity between tricks, gravity, contacts, ball clearance, the airborne clap, limb lengths and planted feet.

### Mia and Leo

Mia walks toward Nico and starts to sit four seconds into the simulation. Leo follows with shorter, quicker steps and sits beside her just after six seconds. Each child plants both shoes and reaches forward for balance before resting their hands on their knees. Their heads and eyes follow the balls from their own height and distance.

Every second trick, Mia smiles and claps. She offers her left palm and swings her right hand up to meet it. Her shoulders follow the stroke as the rhythm quickens and relaxes. Leo looks over at her, grins and copies her with two quick bursts and a little bounce. Press **R** to start a fresh crowd and replay their arrival. `tests/audience.mjs` checks the approaches, foot contact, sitting order, gaze, palm contacts, smiles, limb lengths and the distance between the trousers and the pavement.

## Faces and hair

Humans 2, a separate face-fitting studio that is not part of this repository, fits the sixteen generated faces in `public/faces.jpg`, `public/faces2.jpg`, `public/kai.jpg`, `public/arthur.jpg` and `public/audience.jpg` to [USC ICT FaceKit](https://github.com/USC-ICT/ICT-FaceKit). Its 68 landmarks register the texture to the eyelids, nose and lips. The fitted face, eyes, blink shapes, expressions and hair guides share a single file, `public/heads.bin`. The browser changes jaw shape, cheek width and nose depth for each walker. The first twelve source crops end below the lips. For close-ups, the skin shader wraps fine detail from the same face’s cheek or beard around the chin and softens shadows baked into the cheeks.

During each crowd scan, a walker samples the route about 1½ and 3–4 steps ahead, including the lateral movement of the planned step. If someone is on a crossing path, the walker briefly tracks their predicted position, then looks back into the open lane. Some walkers watch the pavement for roughly 80% of a clear stretch, with brief checks to both sides. Others glance down or across the street occasionally. The eyes lead, the skull turns, and the neck follows with a smaller tilt. An approaching pedestrian or a change in direction takes priority. During a phone check the eyes converge on small patches of the moving screen.

Each walker has a lightweight controller in `src/attention.ts`. With room to pass, a walker may make eye contact, briefly raise their brows, nod and smile. The other walker can return the greeting a fraction of a second later. Temperament, attention and a pause between greetings keep these exchanges occasional.

A predicted near miss briefly lifts the brows. Walkers squeezed on both sides can start frowning while still moving. Forced braking or a wait deepens the frown as the inner brows draw together, the corners of the mouth turn down and the jaw tightens. Patience affects how quickly this builds. The expression fades as the route opens. Ordinary bends and voluntary stops do not count as obstructions. Seeded variation adds quieter expressions between encounters. The controller runs on the simulation clock and needs no model server.

Five sets of facial movements adapted from the Humans 2 studio animate the cheeks and smile, lip tension, raised brows, brow furrow and jaw. All walkers share the packed mesh offsets and changes to surface normals at every detail level. The GPU blends them using each walker's current expression weights, with independent timing for blinks.

Chin-to-crown height divided by cheek width uses the golden ratio as an artistic guide. The fit contributes 72% of the width and height divided by φ contributes 28%. These weights are a design choice. A [review of facial proportions](https://pubmed.ncbi.nlm.nih.gov/38228978/) found no universal ideal ratio. The measured height of the head, the person's build and the fitted facial landmarks still vary.

Each head has 1,152 scalp anchors. The cuts in `src/hairStyles.ts` use the Humans 2 fitted roots and guide paths, with local curves for tapered coils, buns, crops and ponytails. Nearby roots share a bend and tint. Each cut is built once when selected. Only the selected person's hair geometry changes. A damped spring in `src/hairMotion.ts` responds to head turns, acceleration, tilt and a light breeze. The GPU delays the tip of each lock by a different amount, leaving roots and ponytail ties fixed. Loose strands can intersect clothing on deep bends.

Every walker uses [HairDeck](https://github.com/hyz317/HairDeck) profiles, including crops under caps. The studio’s `tools/head/bake_hairdeck.py` decodes 32 profiles from the [card VAE and public test latents](https://huggingface.co/hyz317/HairDeck) into [cards.json](../src/cards.json). See “HairDeck card profiles” in the Humans 2 README for regeneration. Keep the [Apache 2.0 license](../public/HAIRDECK-LICENSE.txt) with the derived data. Stride transports a width axis along each guide and applies the card’s bend, width and thickness in that frame. Each walker keeps their own colour, fitted roots and motion. The image generation pipeline is offline and is not needed to run Stride.

Hair takes one instanced draw per visible head. A broad ribbon provides coverage at a distance. In close-ups the shader adds two narrower locks and up to five fine strands per guide, with highlights aligned to the hair and filtered fiber detail. Density changes the number of active guides and their width without rebuilding buffers. Above 100% the extra fullness comes from wider locks, keeping the maximum at eight ribbons per guide.

To regenerate the head data, run `node tools/bake_heads.mjs path/to/humans2` with the studio's dependencies, Playwright Chromium and the Kai preset installed. Kai uses the coefficients and controls in the studio's `public/heads/kai.json` and a JPEG copy of `tools/references/Kai-relit.png`. The script uses the studio's local face detector, fit, shape controls and groom, then uses its meshoptimizer package to simplify the common face topology. It writes only the packed data and the [ICT](../public/ICT-LICENSE.txt) and [hair shader](../public/HAIR-SHADER-LICENSE.txt) notices here. Normal playback and tests need only this project.

## Automatic level of detail

Each walker uses one skeleton at all distances. Zoom from **Overhead** to **Portrait** or follow a walker through the crowd to see detail change. Offscreen walkers still take part in the simulation and avoidance, but the renderer skips their poses when neither they nor their shadows can enter the shot. The full-body follow camera looks slightly ahead along the subject's planned movement.

The renderer estimates the projected height of each head using camera depth, field of view and drawing buffer height. The estimate caps the buffer height at 1080 pixels for high-density displays. The four levels in `src/lod.ts` switch around 32, 64 and 130 projected pixels with a 9% margin on either side to avoid flickering during a stride.

Clothing uses progressively coarser panels with fixed seam and cuff vertices. Faces retain the same fitted coordinates, textures and blink shapes. Hair uses fewer points per curve in the distance and adds locks continuously as the head grows on screen. All index ranges are ready before playback.

During playback, the **Realism** quality setting caps drawing-buffer resolution. Sustained slow frames lower the resolution and background detail in steps while the followed subject retains its geometry detail. Pausing restores the original canvas resolution. Wide shots refresh directional shadows at about 30 Hz in **Fast** and **Balanced**. Shoe contact shadows update every frame.

## Regenerate the motion curves (optional)

The viewer includes `src/walks.json`, `src/pickup.json`, `src/phone.json` and `src/juggle.json`. Normal playback and tests run locally without Python, a model server or Kimodo weights. To change the source walks, edit the speeds and seeds in `tools/bake_walks.py`. Edit the wrist and foot targets in `tools/bake_pickup.py` or `tools/bake_phone.py` for the two reaches. The juggling take in `tools/bake_juggle.py` constrains both hands and both feet. Its 22-frame cycle matches two beats at 30 fps. The scripts use the [official Kimodo implementation](https://github.com/nv-tlabs/kimodo) on the CPU. The first run downloads the human motion checkpoint from Hugging Face. They use motion constraints with empty prompts, so no language model is required.

From the project root with Python 3.12 and [uv](https://docs.astral.sh/uv/), run

```sh
uv venv --python 3.12
uv pip install torch==2.16.0 transformers==5.1.0 peft==0.22.0 hydra-core einops 'numpy<2.4' scipy
SKIP_MOTION_CORRECTION_IN_SETUP=1 uv pip install --no-deps 'git+https://github.com/nv-tlabs/kimodo.git@e1c219c99b4b94ba48be1fb6a1cbc64ecee4c954'
.venv/bin/python tools/bake_walks.py
.venv/bin/python tools/bake_pickup.py
.venv/bin/python tools/bake_phone.py
.venv/bin/python tools/bake_juggle.py
npm test
```

The noise seeds select specific takes. Different inference platforms can produce different samples. Inspect both feet in side view after regenerating.

## References and limits

The [overhead crossing](https://www.youtube.com/watch?v=26F_EcacVPU) informed spacing using its preview frames. Frame sequences from [a closer crossing](https://www.pexels.com/video/19329367/), [a sidewalk](https://www.pexels.com/video/15202165/) and [pedestrians at a station](https://www.pexels.com/video/19751858/) informed toe-off, carrying posture and street timing. The style names describe the selected takes and hand-tuned parameters. No motion measurements were extracted from those videos.

Sixteen walkers head east or west through the main crosswalk. Fourteen walk along the sidewalks, passing behind the trees from one end of the block to the other. Walkers 35–42 start beyond the two shop corners. They compare arrival times at each intersection and shorten their steps to let someone through. The two companions share one outer crosswalk. The callers use the other, walking in opposite directions.

Some pedestrians take a diagonal route across the street when the approach is clear. Walkers also turn diagonally into open space when pedestrians bunch up. Walkers look two seconds ahead for head-on encounters and closing gaps between pairs. They compare routes around both sides, signal their intended path through their movement and briefly quicken their steps when the passing route is clear. They can slow to let someone clear a gap and keep to an opening across several steps. They continue toward the far end of their route and fade over the last 1.7 metres near the buildings and reappear at the opposite end in their original lane. Their steps and planted footprints move together while invisible. If the entrance is crowded, they start a little farther back. Follow mode fades briefly between ends of the block. Passing, glances and stops use local procedural rules. The crowd shares sixteen base face textures. Spacing uses body clearances and foot targets. Hair, loose clothes and fingers can still intersect in close-ups. Pedestrians between the camera and the subject fade during follow mode.

## Verification

The straight-crossing check in `tests/walk.ts` uses the first five casts on an empty route. It measures knee bend at heel strike and late in single support, peak-to-peak hip travel and root mean square head acceleration. The thresholds are specific to this rig and help catch animation regressions.

`npm test` checks repeatable generation, head proportions, blink timing, hair roots and inertia, head reprojection, shoulder alignment, neck stretch, limb lengths, contact drift, ground clearance, spacing, knee continuity and live gait edits. It checks one-way travel and invisible resets, gaze during lane changes, eye and head timing, reactions to close passes, phone tracking and shared expression buffers. `tests/traffic.mjs` checks shared prediction order, early reactions, opposing passes, a braking leader and unimpeded parallel lanes. The suite verifies detail transitions, culling bounds, shadow rendering ranges and ground contact for the rendered shoes at all four detail levels. It also checks three stationary actions on the 18 walkers, phone orientation, hand poses, grip accuracy, the opening pass and 30 encounters across five crowds. The clothing tests cover outfit consistency, hem inertia, pausing, skirt simulation and crouch bounds. `npm run build` type-checks and builds the static viewer in `dist`. Use `npm run preview` to inspect that build.
