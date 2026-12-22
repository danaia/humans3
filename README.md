# Stride

Eight procedurally generated adults share a city crossing. They walk using motion generated offline with [NVIDIA Kimodo](https://research.nvidia.com/labs/sil/projects/kimodo/). Run the viewer with Node 22.12 or later, npm and a browser with WebGL 2.

```sh
npm ci
npm run dev
```

## Watch a walk

- Click a walker or press 1–8. Use the arrows to change walkers and Esc to return to the street.
- Click the walk label beneath a followed person to compare six gaits on the same body. Cadence is the preferred number of steps per minute. Step length is the distance between alternate footfalls in a straight walk. People shorten their steps in turns and traffic. Changes ease in during playback.
- Use the camera menu for side, front, rear or overhead views. Drag to orbit and scroll or pinch to zoom.
- Choose 0.25× to study foot roll. Playback speed changes the clock for the whole crowd. Space pauses, period advances 1/30 second, S shows the skeleton, R generates the next cast and F toggles full screen. Reduced motion starts paused.

## How it works

Each walker gets a repeatable seed and a blend of two gait profiles, following the approach from the reef generator in `clouds/reef`. Interpolated noise varies cadence, step length, arm swing and glances. It acts on future steps and pose parameters. A planted foot retains its world-space anchor.

The six styles use [Kimodo-SOMA-RP-v1.2](https://huggingface.co/nvidia/Kimodo-SOMA-RP-v1.2). Each source take follows a six-second straight path at a specified speed. The converter aligns alternating heel strikes and fits periodic curves to the 3D joint trajectories across several strides. The browser samples those curves at the current stride phase for weight transfer, torso rotation, gaze, arm swing, knee bend, foot roll and ankle travel. Changing gait blends the curves without restarting the step.

The simulation advances in steps of at most 1/120 second and includes the fractional step on each display frame. It plans world-space footfalls and carries the body's velocity through them. Two-link inverse kinematics adapts the legs to each body and a separate toe joint lets the heel lift while the forefoot stays down. Each body is built from cross sections and skinned to a generated rig. The local JPEGs are generated surface textures for the faces and storefront.

## Regenerate the motion curves (optional)

The viewer includes `src/walks.json`. Normal playback and tests run locally without Python, a model server or weights. To change the source walks, edit the speeds and seeds in `tools/bake_walks.py`. The script uses the [official Kimodo implementation](https://github.com/nv-tlabs/kimodo) on the CPU. The first run downloads the human motion checkpoint from Hugging Face. Only path constraints are used, so no language model is required.

From the project root with Python 3.12 and [uv](https://docs.astral.sh/uv/), run

```sh
uv venv --python 3.12
uv pip install torch==2.16.0 transformers==5.1.0 peft==0.22.0 hydra-core einops 'numpy<2.4' scipy
SKIP_MOTION_CORRECTION_IN_SETUP=1 uv pip install --no-deps 'git+https://github.com/nv-tlabs/kimodo.git@e1c219c99b4b94ba48be1fb6a1cbc64ecee4c954'
.venv/bin/python tools/bake_walks.py
npm test
```

The noise seeds select specific takes. Different inference platforms can produce different samples. Inspect both feet in side view after regenerating.

## References and limits

The [overhead crossing](https://www.youtube.com/watch?v=26F_EcacVPU) informed spacing using its preview frames. Frame sequences from [a closer crossing](https://www.pexels.com/video/19329367/), [a sidewalk](https://www.pexels.com/video/15202165/) and [pedestrians at a station](https://www.pexels.com/video/19751858/) informed toe-off, carrying posture and street timing. The style names describe the selected takes and hand-tuned parameters. No motion measurements were extracted from those videos.

Turns, passing, stops and the carried-bag pose are procedural adaptations of the walking cycles. The street uses two looping paths and flat ground. Hair and clothes move with the rig and can intersect in close-ups. Pedestrians between the camera and the subject fade during follow mode.

## Verification

`npm test` checks repeatable generation, limb lengths, contact drift, ground clearance, spacing, knee continuity and live gait edits. It also checks deformed shoe vertices against the ground. `npm run build` type-checks and builds the static viewer in `dist`. Use `npm run preview` to inspect that build.
