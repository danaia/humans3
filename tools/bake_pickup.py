"""Bake a two-footed reach from NVIDIA Kimodo in metres, +Z forward."""
import json
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d
import torch

from bake_walks import load_kimodo


def generate():
    model = load_kimodo()
    from kimodo.constraints import EndEffectorConstraintSet

    sk = model.skeleton
    frames = torch.tensor([0, 12, 27, 42, 48, 63, 80, 95])
    hips = torch.tensor([
        [0, 1., 0], [0, 1., 0], [.018, .83, -.08], [.02, .61, -.14],
        [.02, .61, -.14], [.012, .83, -.08], [0, 1., 0], [0, 1., 0],
    ])
    hand = torch.tensor([
        [-.25, .85, .07], [-.25, .85, .07], [-.29, .53, .26], [-.265, .18, .39],
        [-.265, .18, .39], [-.27, .57, .34], [-.25, .89, .18], [-.25, .89, .18],
    ])
    idx = sk.bone_index
    pos = torch.zeros(len(frames), len(idx), 3)
    rot = torch.eye(3).repeat(len(frames), len(idx), 1, 1)
    pos[:, idx["Hips"]] = hips
    for name, side in (("Left", 1), ("Right", -1)):
        pos[:, idx[name + "Leg"]] = hips + torch.tensor([.10 * side, -.08, .03])
        pos[:, idx[name + "Foot"]] = torch.tensor([.125 * side, .073, 0.])
        pos[:, idx[name + "ToeBase"]] = torch.tensor([.14 * side, .026, .133])
    pos[:, idx["RightHand"]] = hand
    pos[:, idx["RightHandMiddleEnd"]] = hand + torch.tensor([.0, -.175, .015])
    rot[:, idx["RightHand"]] = torch.tensor([[0., -1., 0.], [1., 0., 0.], [0., 0., 1.]])
    targets = EndEffectorConstraintSet(sk, frames, pos, rot, hips[:, [0, 2]],
                                       joint_names=["LeftFoot", "RightFoot", "RightHand"])
    torch.manual_seed(13)
    with torch.no_grad():
        motion = model("", 96, 50, constraint_lst=[targets], cfg_type="regular",
                       cfg_weight=2., return_numpy=True)
    return bake(motion, model.output_skeleton.bone_order_names)


def bake(motion, names):
    j = dict(zip(names, motion["posed_joints"].astype(float).transpose(1, 0, 2)))
    hips = (j["LeftLeg"] + j["RightLeg"]) / 2
    spine = (j["LeftArm"] + j["RightArm"]) / 2 - hips
    shoulders = j["LeftArm"] - j["RightArm"]
    pitch = np.arctan2(spine[:, 2], spine[:, 1])
    twist = np.arctan2(-shoulders[:, 2], shoulders[:, 0])
    tracks = np.column_stack((hips, pitch, twist, j["RightHand"], j["LeftHand"]))
    # The browser interpolates the take between samples at 10 Hz.
    return gaussian_filter1d(tracks, 1.4, axis=0)[::3].round(5).tolist()


if __name__ == "__main__":
    output = Path(__file__).resolve().parents[1] / "src" / "pickup.json"
    output.write_text(json.dumps(generate(), allow_nan=False, separators=(",", ":")) + "\n")
