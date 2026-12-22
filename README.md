# Stride

Eighteen procedurally generated adults share a city crossing. Live footstep planning and inverse kinematics adapt motion generated offline with [NVIDIA Kimodo](https://research.nvidia.com/labs/sil/projects/kimodo/). Run the viewer with Node 22.12 or later, npm and a browser with WebGL 2.

```sh
npm ci
npm run dev
```

## Watch a walk

- Click any walker to follow them. The left and right arrows cycle through all 18 people. The numbers 1–9 select the first nine. Esc returns to the street.
- Click the walk label beneath a followed person to compare six gaits on the same body. Cadence is the preferred number of steps per minute. Step length is the distance between alternate footfalls in a straight walk. People shorten their steps in turns and traffic. Changes ease in during playback.
- Use the camera menu for side, front, rear or overhead views. Drag to orbit and scroll or pinch to zoom.
- Choose 0.25× to study foot roll. Playback speed changes the clock for the whole crowd. Space pauses, period advances 1/30 second, S shows the skeleton, R generates the next cast and F toggles full screen. Reduced motion starts paused.

## Direct a scenario

Open **Scenarios** in street view to follow an available pedestrian, or click a person first. Selecting an action resumes playback. The label below the person shows what they are doing.

- **Stop and look** brings both feet together, shifts weight and turns the head and shoulders to scan the street.
- **Check watch** raises the right wrist, turns the dial toward the eyes and lowers the chin.
- **Pick up wallet** places a wallet ahead of the planned stop. The walker plants both feet, crouches, grasps the wallet, stands and puts it away.
- **Near miss** follows two oncoming walkers as they notice each other, shorten their steps and turn their shoulders to pass. The planner prefers the selected walker when a suitable pair is available.

**Automatic events** starts on. Switch it off to direct actions yourself. Walkers finish any action already underway and continue to avoid one another. Regenerating the crowd preserves this setting.

## How it works

Each walker gets a repeatable seed and a blend of two gait profiles, following the approach from the reef generator in `clouds/reef`. Interpolated noise varies cadence, step length, arm swing and glances. It acts on future steps and pose parameters. A planted foot retains its world-space anchor.

Build, limb lengths, patience, attention and agility vary independently of the gait preset. Build influences preferred speed, stance width, pelvic shift and time spent on both feet. Some walkers favor one leg independently of their build. Attention affects how frequently someone checks their surroundings. Patience influences passing distance and the likelihood of checking a watch.

The six styles use [Kimodo-SOMA-RP-v1.2](https://huggingface.co/nvidia/Kimodo-SOMA-RP-v1.2). Each source take follows a six-second straight path at a specified speed. The converter aligns alternating heel strikes and fits periodic curves to the 3D joint trajectories across several strides. The browser samples those curves at the current stride phase for weight transfer, torso rotation, gaze, arm swing, knee bend, foot roll and ankle travel. Changing gait blends the curves without restarting the step.

For the pickup, Kimodo receives eight timed sets of targets for the two feet and the right hand. The baked take supplies hip motion, spine pitch, shoulder twist and both wrist paths. The browser adapts the crouch depth to the person's reach and solves the elbows and knees against the grip and foot targets. The wallet stays on the ground until the fingers close.

Each walker estimates where nearby people will be closest and turns toward the most relevant neighbor. Before committing to a footfall, the planner checks the new shoe position and samples the path against other walkers' committed steps. If the way is blocked it tries a shorter step or a sidestep, then waits. It never separates the crowd by pushing bodies apart after contact.

The simulation advances in steps of at most 1/120 second and includes the fractional step on each display frame. It plans world-space footfalls and carries the body's velocity through them. Two-link inverse kinematics adapts the legs to each body and a separate toe joint lets the heel lift while the forefoot stays down. Each body is built from cross sections and skinned to a generated rig. The local JPEGs are generated surface textures for the faces and storefront.

## Regenerate the motion curves (optional)

The viewer includes `src/walks.json` and `src/pickup.json`. Normal playback and tests run locally without Python, a model server or weights. To change the source walks, edit the speeds and seeds in `tools/bake_walks.py`. For the reach, edit the targets in `tools/bake_pickup.py`. Both scripts use the [official Kimodo implementation](https://github.com/nv-tlabs/kimodo) on the CPU. The first run downloads the human motion checkpoint from Hugging Face. Both use motion constraints with empty prompts, so no language model is required.

From the project root with Python 3.12 and [uv](https://docs.astral.sh/uv/), run

```sh
uv venv --python 3.12
uv pip install torch==2.16.0 transformers==5.1.0 peft==0.22.0 hydra-core einops 'numpy<2.4' scipy
SKIP_MOTION_CORRECTION_IN_SETUP=1 uv pip install --no-deps 'git+https://github.com/nv-tlabs/kimodo.git@e1c219c99b4b94ba48be1fb6a1cbc64ecee4c954'
.venv/bin/python tools/bake_walks.py
.venv/bin/python tools/bake_pickup.py
npm test
```

The noise seeds select specific takes. Different inference platforms can produce different samples. Inspect both feet in side view after regenerating.

## References and limits

The [overhead crossing](https://www.youtube.com/watch?v=26F_EcacVPU) informed spacing using its preview frames. Frame sequences from [a closer crossing](https://www.pexels.com/video/19329367/), [a sidewalk](https://www.pexels.com/video/15202165/) and [pedestrians at a station](https://www.pexels.com/video/19751858/) informed toe-off, carrying posture and street timing. The style names describe the selected takes and hand-tuned parameters. No motion measurements were extracted from those videos.

The street uses two looping routes on flat ground. Passing, watch checks, glances and stops use local procedural rules. The crowd shares eight base face textures. Spacing uses body clearances and foot targets. Hair, loose clothes and fingers can still intersect in close-ups. Pedestrians between the camera and the subject fade during follow mode.

## Verification

`npm test` checks repeatable generation, limb lengths, contact drift, ground clearance, spacing, knee continuity and live gait edits. It also checks deformed shoes against the ground, all three stationary actions on the 18 default bodies, grip accuracy, recovery and 30 encounters across five crowds. `npm run build` type-checks and builds the static viewer in `dist`. Use `npm run preview` to inspect that build.
