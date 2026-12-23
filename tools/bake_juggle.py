"""Bake the planted base and shoulder response for a three-ball cascade."""
import json
from pathlib import Path

import numpy as np
import torch
from scipy.ndimage import gaussian_filter1d

from bake_walks import load_kimodo


def generate():
    model = load_kimodo()
    from kimodo.constraints import EndEffectorConstraintSet

    sk = model.skeleton
    idx = sk.bone_index
    # Six full hand cycles at 30 fps plus one cycle at either end.
    period = 22
    size = period * 8
    frames = torch.arange(0, size, 2)
    phase = frames * (2 * torch.pi / period)
    hips = torch.stack((.019 * phase.cos(), 1 + .009 * (2 * phase).cos(),
                        .012 * phase.sin()), 1)
    pos = torch.zeros(len(frames), len(idx), 3)
    rot = torch.eye(3).repeat(len(frames), len(idx), 1, 1)
    pos[:, idx["Hips"]] = hips
    names = []
    for name, side in (("Left", 1), ("Right", -1)):
        pos[:, idx[name + "Leg"]] = hips + torch.tensor([.10 * side, -.08, .03])
        pos[:, idx[name + "Foot"]] = torch.tensor([.132 * side, .073, .03 * side])
        pos[:, idx[name + "ToeBase"]] = torch.tensor([.15 * side, .026, .133 + .03 * side])
        # Outer catch, down and in to load, then up through the inside toss.
        hand = torch.stack((.232 * side + .105 * phase.cos(),
                            1.16 - .125 * side * phase.sin(),
                            .30 - .017 * phase.cos() * side), 1)
        pos[:, idx[name + "Hand"]] = hand
        pos[:, idx[name + "HandMiddleEnd"]] = hand + torch.tensor([0., 0., .16])
        rot[:, idx[name + "Hand"]] = torch.tensor([[0., side, 0.], [0., 0., 1.], [side, 0., 0.]])
        names += [name + "Foot", name + "Hand"]
    targets = EndEffectorConstraintSet(sk, frames, pos, rot, hips[:, [0, 2]], joint_names=names)
    torch.manual_seed(32)
    with torch.no_grad():
        motion = model("", size, 40, constraint_lst=[targets], cfg_type="regular",
                       cfg_weight=2., return_numpy=True)
    j = dict(zip(model.output_skeleton.bone_order_names,
                 motion["posed_joints"].astype(float).transpose(1, 0, 2)))
    base = (j["LeftLeg"] + j["RightLeg"]) / 2
    spine = (j["LeftArm"] + j["RightArm"]) / 2 - base
    shoulders = j["LeftArm"] - j["RightArm"]
    tracks = np.column_stack((base, np.arctan2(spine[:, 2], spine[:, 1]),
                              np.arctan2(-shoulders[:, 2], shoulders[:, 0]),
                              np.arctan2(shoulders[:, 1], shoulders[:, 0])))
    # Crossfade equivalent phases, then smooth on the loop, preserving
    # the differences between repetitions but removing absolute offsets.
    loop = tracks[period:-period].copy()
    weight = .5 + .5 * np.cos(np.arange(period) * np.pi / period)
    loop[:period] += weight[:, None] * (tracks[-period:] - loop[:period])
    loop = gaussian_filter1d(loop, 1.6, axis=0, mode="wrap")
    return (loop - loop.mean(axis=0)).round(5).tolist()


if __name__ == "__main__":
    output = Path(__file__).resolve().parents[1] / "src" / "juggle.json"
    output.write_text(json.dumps(generate(), allow_nan=False, separators=(",", ":")) + "\n")
