"""Generate Stride's compact periodic gait curves with NVIDIA Kimodo."""
import json
from pathlib import Path

import numpy as np
from scipy.signal import find_peaks

# In the same order as the profiles in identity.ts. Speed in m/s and noise seed.
TAKES = [
    (1.40, 55),  # Elegant
    (1.10, 24),  # Relaxed
    (1.32, 57),  # Purposeful
    (1.23, 33),  # Reserved
    (1.52, 53),  # Brisk
    (1.01, 60),  # Leisurely
]


def strikes(joints):
    # Maximum forward reach precedes heel strike by about one 30 Hz frame.
    hips = (joints["LeftLeg"] + joints["RightLeg"]) / 2
    events = []
    for side, name in enumerate(("Left", "Right")):
        reach = joints[name + "Foot"][:, 2] - hips[:, 2]
        peaks, _ = find_peaks(reach, distance=20, prominence=0.25)
        events.extend((i + 1, side) for i in peaks if 8 < i < len(hips) - 9)
    if len(events) < 4:
        raise ValueError("Expected at least four steps")
    times, feet = np.array(sorted(events)).T
    if not np.all(np.diff(feet)):
        raise ValueError("Expected alternating steps")
    frames = np.arange(times[0], times[-1])
    phase = np.interp(frames, times, np.arange(len(times)) + feet[0])
    return frames, phase * np.pi


def bake(motion, names):
    joints = dict(zip(names, motion["posed_joints"].astype(float).transpose(1, 0, 2)))
    frames, phase = strikes(joints)
    curves = {}

    def fit(key, values, order=3, center=False):
        # Fit across several steps. A low harmonic count rejects frame noise,
        # and the loop has the same velocity and acceleration at both ends.
        columns = [np.ones_like(phase)]
        for n in range(1, order + 1):
            columns.extend([np.cos(n * phase), np.sin(n * phase)])
        coeff = np.linalg.lstsq(np.array(columns).T, values[frames], rcond=None)[0]
        if center:
            coeff[0] = 0
        curves[key] = coeff.round(6).tolist()

    def pair(part):
        a, b = joints["Left" + part], joints["Right" + part]
        return (a + b) / 2, a - b

    hips, pelvis = pair("Leg")
    shoulders, chest = pair("Arm")
    spine = shoulders - hips
    # Follow Kimodo's path/body split. Only the motion relative to its
    # smoothed ground path should be layered onto a new route.
    path = motion["smooth_root_pos"]
    fit("shift", hips[:, 0] - path[:, 0], center=True)
    fit("rise", hips[:, 1], 4, center=True)
    fit("surge", hips[:, 2] - path[:, 2], center=True)
    for key, axis in (("hip", pelvis), ("chest", chest)):
        fit(key + "Yaw", np.arctan2(-axis[:, 2], axis[:, 0]), center=True)
        fit(key + "Roll", np.arctan2(axis[:, 1], axis[:, 0]), center=True)
    fit("lean", np.arctan2(spine[:, 2], spine[:, 1]), center=True)
    fit("sway", np.arctan2(-spine[:, 0], spine[:, 1]), center=True)
    eyes, _ = pair("Eye")
    gaze = eyes - joints["Head"]
    fit("look", np.arctan2(gaze[:, 0], gaze[:, 2]), center=True)
    fit("nod", np.arctan2(-gaze[:, 1], np.hypot(gaze[:, 0], gaze[:, 2])), center=True)

    speed = np.polyfit(np.arange(len(hips)), hips[:, 2], 1)[0]
    stride = speed * (frames[-1] - frames[0]) * 2 * np.pi / (phase[-1] - phase[0])
    for side, name in enumerate(("Left", "Right")):
        def joint(part):
            return joints[name + part]

        for part, start, end in (("Upper", "Arm", "ForeArm"), ("Fore", "ForeArm", "Hand")):
            x, y, z = (joint(end) - joint(start)).T
            fit(name + part, np.arctan2(-z, -y), 4)
            # Preserve the sideways sweep. The neutral elbow spacing belongs
            # to the generated body, which has different shoulder proportions.
            fit(name + part + "Side", np.arctan2(x, np.hypot(y, z)), center=True)

        ankle = joint("Foot")
        thigh = joint("Shin") - joint("Leg")
        shin = ankle - joint("Shin")
        cosine = np.sum(thigh * shin, axis=1) / (np.linalg.norm(thigh, axis=1) * np.linalg.norm(shin, axis=1))
        fit(name + "Knee", np.arccos(np.clip(cosine, -1, 1)), 5)
        # The bend plane is ill-conditioned near extension. Its normal
        # naturally weights the fit towards frames with a flexed knee.
        normal = np.cross(thigh, shin)
        fit(name + "Pole", np.arctan2(-normal[:, 2], np.maximum(0.055, normal[:, 0])))
        toe = joint("ToeBase") - ankle
        contacts = motion["foot_contacts"]
        flat = contacts[:, side * (contacts.shape[1] // 2)].astype(bool)
        if not flat.any():
            raise ValueError("No heel contacts in take")
        # Elevation is independent of toe-out. Measuring against world Z
        # alone exaggerates toe-down rotation as the shoe turns out.
        pitch = np.arctan2(-toe[:, 1], np.hypot(toe[:, 0], toe[:, 2]))
        fit(name + "Pitch", pitch - np.median(pitch[flat]), 6)
        fit(name + "Lift", ankle[:, 1] - np.median(ankle[flat, 1]), 6)
        # Keep the swing foot's individual sideways arc relative to the
        # planted shoe. The runtime supplies stance width and step length.
        lateral = ankle[:, 0] - path[:, 0]
        fit(name + "Sweep", lateral - np.median(lateral[flat]), 4)
        fit(name + "Reach", (ankle[:, 2] - path[:, 2]) / stride, 5, center=True)
    return curves


def load_kimodo():
    import torch

    # Kimodo still decorates two FK helpers with the pre-2.16 name.
    if not hasattr(torch.jit, "script"):
        torch.jit.script = torch.jit._script.script

    from kimodo import load_model

    def no_text(prompts):
        # Kimodo uses zero conditioning for empty prompts. A dense path is
        # sufficient for a walk, so there is no need to run the text encoder.
        assert not any(prompts)
        return torch.zeros(len(prompts), 1, 4096), [0] * len(prompts)

    torch.set_num_threads(6)
    return load_model("Kimodo-SOMA-RP-v1.2", device="cpu", text_encoder=no_text)


def generate():
    import torch

    model = load_kimodo()
    from kimodo.constraints import Root2DConstraintSet

    frames = torch.arange(6 * model.fps)
    with torch.no_grad():
        for speed, seed in TAKES:
            torch.manual_seed(seed)
            path = torch.stack((frames * 0.0, frames * speed / model.fps), dim=-1)
            track = Root2DConstraintSet(model.skeleton, frames, path)
            motion = model("", len(frames), 40, constraint_lst=[track], cfg_type="regular",
                           cfg_weight=2.0, return_numpy=True)
            yield bake(motion, model.output_skeleton.bone_order_names)


if __name__ == "__main__":
    output = Path(__file__).resolve().parents[1] / "src" / "walks.json"
    output.write_text(json.dumps(list(generate()), allow_nan=False, separators=(",", ":")) + "\n")
