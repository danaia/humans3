"""Constrain a Kimodo phone check, from the right hip to reading height."""
import json
from pathlib import Path

import numpy as np
import torch

from bake_pickup import bake
from bake_walks import load_kimodo


def generate():
    model = load_kimodo()
    from kimodo.constraints import EndEffectorConstraintSet

    sk = model.skeleton
    idx = sk.bone_index
    frames = torch.tensor([0, 9, 19, 29, 48, 65, 80, 93, 108, 119])
    hips = torch.tensor([
        [0, 1., 0], [.018, 1., 0], [.037, 1., .01], [.045, 1., .007],
        [.032, 1., .002], [-.023, 1., 0], [-.034, 1., .008],
        [-.03, 1., .009], [-.012, 1., 0], [0, 1., 0],
    ])
    hand = torch.tensor([
        [-.197, .94, .106], [-.202, .96, .125], [-.163, 1.07, .27], [-.096, 1.201, .324],
        [-.105, 1.23, .339], [-.139, 1.204, .318], [-.144, 1.185, .322],
        [-.152, 1.135, .314], [-.2, .95, .145], [-.2, .94, .112],
    ])
    pos = torch.zeros(len(frames), len(idx), 3)
    rot = torch.eye(3).repeat(len(frames), len(idx), 1, 1)
    pos[:, idx["Hips"]] = hips
    for name, side in (("Left", 1), ("Right", -1)):
        pos[:, idx[name+"Leg"]] = hips + torch.tensor([.10*side, -.08, .03])
        pos[:, idx[name+"Foot"]] = torch.tensor([.108*side, .073, .035*side])
        pos[:, idx[name+"ToeBase"]] = torch.tensor([.13*side, .026, .133+.035*side])

    # Rotate the fingertips from palm-down to the reading grip.
    pos[:, idx["RightHand"]] = hand
    angle = torch.tensor([0, .36, 1.15, 1.85, 1.98, 1.96, 1.88, 1.63, .54, 0.])
    sn, cs = angle.sin(), angle.cos()
    wrist = rot[:, idx["RightHand"]]
    wrist[:, 0, 0], wrist[:, 1, 0], wrist[:, 2, 0] = 0, cs, -sn
    wrist[:, 0, 1], wrist[:, 1, 1] = -1, 0
    wrist[:, 1, 2], wrist[:, 2, 2] = sn, cs
    pos[:, idx["RightHandMiddleEnd"]] = hand - .157*wrist[:, :, 0]
    targets = EndEffectorConstraintSet(sk, frames, pos, rot, hips[:, [0, 2]],
                                       joint_names=["LeftFoot", "RightFoot", "RightHand"])
    torch.manual_seed(41)
    with torch.no_grad():
        motion = model("", 120, 40, constraint_lst=[targets], cfg_type="regular",
                       cfg_weight=2., return_numpy=True)
    return bake(motion, model.output_skeleton.bone_order_names)


if __name__ == "__main__":
    output = Path(__file__).resolve().parents[1] / "src" / "phone.json"
    output.write_text(json.dumps(generate(), allow_nan=False, separators=(",", ":")) + "\n")
