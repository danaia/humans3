import { Vector3 as V, Quaternion as Q, Euler } from 'three'
import { clamp, drift, mix, smooth } from './identity'
import type { Sample } from './motion'
import { Walker } from './crowd'
import { aimArm, gesture, twoLink, walletPose } from './actions'
export { Walker }
export const pi = Math.PI
const { sin, cos } = Math
export const rot = (yaw = 0, pitch = 0, roll = 0) => new Q().setFromEuler(new Euler(pitch, yaw, roll, 'YXZ'))
const forward = (yaw: number) => new V(sin(yaw), 0, cos(yaw))
const across = (yaw: number) => new V(cos(yaw), 0, -sin(yaw))
const wrap = (d: number, l: number) => d - l * Math.floor(d / l + 0.5)
const delta = (a: number, b: number) => wrap(b - a, 2 * pi)
export const sides = [-1, 1]
export const heel = -0.073,
  ball = 0.13,
  toe = 0.208,
  sole = 0.079

// Smooth the maximum near equality. At zero width the exact ground
// constraint takes precedence, including when both feet are in contact.
function smoothMax(a: number, b: number, width: number) {
  const overlap = Math.max(0, width - Math.abs(a - b))
  return Math.max(a, b) + (width > 0 ? (overlap * overlap) / (4 * width) : 0)
}

function footPose(w: Walker, side: number, motion: Sample) {
  const { p, phase: t, prev, now, next } = w
  const stance = side === now.side
  const a = stance ? now : prev
  const b = stance ? now : next
  const age = stance ? t : 1 + t
  const u = stance ? 0 : clamp((t - p.support) / (1 - p.support))
  const power = stance ? next.move : now.move
  const stride = clamp(p.step / (0.8 * p.legs), 0.62, 1.12)
  const leg = side > 0 ? 'Left' : 'Right'
  const angle = motion[`${leg}Pitch`]
  // The two lobes of the ankle rotation are scaled by different steps.
  // Between them the shoe rests flat, suppressing noise in the source take.
  const roll = smooth(0.57, 0.87, age) * power
  const landing = (1 - smooth(0.05, 0.24, age) + smooth(1.56, 1.77, age)) * b.move
  const pitch =
    p.lift *
    (0.85 * (0.56 + 0.44 * stride) * Math.max(0, angle) * roll + 0.76 * stride * Math.min(0, angle) * landing)
  const toePitch = pitch > 0 ? pitch * smooth(0, 0.56, u) : pitch
  const yaw = a.angle + delta(a.angle, b.angle) * smooth(0, 1, u)
  const pivot = pitch < 0 ? heel : ball
  const lever = u ? mix(ball, heel, smooth(0.48, 0.85, u)) : pivot
  const offset = (sole * sin(pitch) + lever * (1 - cos(pitch))) * p.foot

  // Reconstruct the model's forward ankle travel in units of a stride.
  // Ease its endpoints to the two planned, immovable prints.
  const travel = a.print.distanceTo(b.print)
  const arc = sin(pi * u) ** 2
  const model = age / 2 - 0.25 + motion[`${leg}Reach`] - offset / (1.6 * p.legs)
  const ease = smooth(0, 1, u) - 2.5 * u ** 2 * (1 - u) ** 3
  const h = mix(ease, model, 0.85 * arc * smooth(0.2, 0.7, travel))
  const ankle = a.print.clone().lerp(b.print, h).addScaledVector(forward(yaw), offset)
  ankle.addScaledVector(across(yaw), side * 0.031 * arc * smooth(0, 0.52, travel))

  // Blend heel and toe clearance while airborne. A hard switch as pitch
  // crosses zero would snap the ankle up and send a jolt through the knee.
  const air = arc * smooth(0.01, 0.25, travel)
  const tip = ball * sin(pitch) + (toe - ball) * smoothMax(0, sin(toePitch), 0.24 * air)
  const floor = sole * cos(pitch) + smoothMax(heel * sin(pitch), tip, 0.064 * air)
  const lift = sole + p.lift * motion[`${leg}Lift`] * Math.max(a.move, b.move)
  ankle.y = p.foot * (floor + air * smoothMax(0.013, lift - floor, 0.025))
  const q = rot(yaw, pitch)
  const joint = new V(0, -sole * p.foot, ball * p.foot).applyQuaternion(q).add(ankle)
  const contact = new V(0, -sole * p.foot, pivot * p.foot).applyQuaternion(q).add(ankle)
  const free = smooth(0.04, 0.41, u) * (1 - smooth(0.63, 1, u))
  const flex = motion[`${leg}Knee`] * smooth(0, 0.85, travel) * smooth(0.05, 0.5, u) * 0.88
  return { ankle, q, joint, toeQ: rot(yaw, toePitch), contact, pivot, planted: u === 0, yaw, free, flex }
}

export function pose(w: Walker) {
  const { p, time: t, phase: u, now, next, prev } = w
  const { pos, yaw } = w.center
  const g = gesture(w)
  const { bend, reach: take, watch, scan } = g
  const facing = rot(yaw)
  const slow = (channel: number, rate = 0.7) => drift(t * rate, p.seed + channel)
  const wave = pi * (u + (now.side < 0 ? 1 : 0))
  const motion = w.motion.sample(wave)
  const drive = mix((now.move + prev.move) * 0.5, (now.move + next.move) * 0.5, smooth(0, 1, u))
  const reach = clamp(p.step / (0.8 * p.legs), 0.58, 1.12)
  const tempo = clamp(p.cadence / 110, 0.76, 1.26)
  const energy = drive * reach * (0.61 + 0.39 * tempo)
  const turn = delta(now.yaw, next.yaw)
  const headLead = mix(delta(prev.yaw, now.yaw), turn, smooth(0, 1, u))

  // The planned route carries the smooth root. Add the small within-stride
  // displacement of the hips, then retarget to this walker's leg lengths.
  const shift =
    motion.shift * (p.shift / 0.035) * drive * (1 + 0.1 * slow(9)) +
    p.favor * drive * (0.075 - 0.062 * cos(2 * wave)) +
    0.023 * scan -
    0.016 * w.caution +
    0.004 * slow(11) +
    (1 - drive) * 0.029 * slow(29, 0.39)
  const surge = motion.surge * 0.58 * energy
  const pelvis = pos.clone().addScaledVector(across(yaw), shift).addScaledVector(forward(yaw), surge)
  if (take)
    pelvis.lerp(new V(take[0], 0, take[2]).multiplyScalar(p.scale).applyQuaternion(facing).add(pos), bend)
  const tilt = motion.hipRoll * (p.roll / 0.086) * drive + 0.018 * slow(31, 0.42) * (1 - drive)
  const pelvisQ = rot(
    yaw + motion.hipYaw * (p.twist / 0.11) * energy,
    0.04 + motion.lean * drive + 0.6 * bend * (take?.[3] ?? 0),
    tilt,
  )
  const hips = sides.map((s) => new V(p.hip * s, 0, 0).applyQuaternion(pelvisQ))
  const feet = sides.map((s) => footPose(w, s, motion))
  const rise = motion.rise * (p.rise / 0.044) * drive
  let y = p.legs * 0.992 + sole * p.foot - 0.006 + (rise - 0.017 * drive) * reach
  if (take) y = mix(y, take[1] * p.scale, bend)
  for (let i = 0; i < 2; i++) {
    const foot = feet[i]
    const offset = hips[i].clone().add(pelvis).sub(foot.ankle)
    // Airborne, preserve knee flexion by lifting the shoe. During load
    // transfer the planted shoe takes priority and the pelvis gives way.
    const bend = 2 * p.thigh * p.shin * (1 - cos(foot.flex))
    const lengthSq = (p.legs * 0.996) ** 2 - foot.free * bend
    const maxHeight = Math.sqrt(Math.max(0, lengthSq - offset.x ** 2 - offset.z ** 2)) - offset.y
    const correction = smoothMax(0, y - maxHeight, 0.034)
    const lift = foot.free * correction
    foot.ankle.y += lift
    foot.joint.y += lift
    foot.contact.y += lift
    y -= correction - lift
  }
  pelvis.y = y

  const breath = sin(1.68 * t + p.seed) * 0.003
  const sway = motion.sway * drive - 0.092 * headLead * drive + 0.058 * w.caution + p.favor * 0.3 * drive
  let pitch =
    p.lean * (0.6 + 0.4 * drive) + 0.052 * (tempo - 1) * drive + 0.021 * slow(12, 0.4) + motion.lean * drive
  pitch += 0.095 * watch
  if (take) pitch = mix(pitch, take[3] * 1.075, bend)
  const twist =
    motion.chestYaw * energy * (1 + 0.1 * slow(33)) +
    0.28 * scan +
    0.13 * watch +
    (take?.[4] ?? 0) * bend +
    0.32 * w.caution * (1 - bend)
  const chestQ = rot(yaw + twist + 0.024 * slow(13) + 0.115 * headLead, pitch, motion.chestRoll * drive)
  const spine = pelvis
    .clone()
    .add(new V(0, p.trunk * 0.34, 0).applyQuaternion(rot(yaw, pitch * (0.58 + 0.34 * bend), sway * 0.55)))
  const chest = spine.clone().add(new V(0, p.trunk * 0.66 + breath, 0).applyQuaternion(rot(yaw, pitch, sway)))
  // Make up for different arm lengths by sinking farther into the knees.
  // Both prints stay fixed while the hand closes on the ground target.
  if (take) {
    const shoulder = new V(-p.shoulder, -0.014, 0.009).applyQuaternion(chestQ).add(chest)
    const target = new V(-0.3, 0.15, 0.4).multiplyScalar(p.scale).applyQuaternion(facing).add(pos)
    const offset = shoulder.sub(target)
    const maxY = Math.sqrt(Math.max(0, (p.arm + p.forearm - 0.025) ** 2 - offset.x ** 2 - offset.z ** 2))
    const correction =
      smoothMax(0, offset.y - maxY, 0.02) * smooth(0.33, 0.46, g.u) * smooth(0.635, 0.51, g.u)
    for (const point of [pelvis, spine, chest]) point.y -= correction
  }
  const glance = slow(25, 0.4)
  const attention = 1 - Math.max(watch, bend, Math.abs(scan))
  const headQ = rot(
    yaw +
      0.48 * headLead +
      motion.look * drive +
      0.036 * slow(16) +
      0.92 * scan -
      0.18 * bend +
      attention * (w.gaze + 0.68 * glance * smooth(0.31, 0.73, Math.abs(glance)) * (1 - Math.abs(w.caution))),
    p.gaze + motion.nod * drive + 0.042 * slow(17, 0.35) + watch * 0.68 + bend * (0.53 + pitch * 0.6),
    sway * 0.28 + 0.027 * slow(18, 0.43),
  )
  const head = chest
    .clone()
    .add(
      new V(0, 0.149 * p.scale, 0.035 * p.scale).applyQuaternion(
        rot(yaw, pitch * (0.57 + 0.37 * bend), sway * 0.3),
      ),
    )
  head.y -= 0.18 * rise
  const limbs = sides.map((s, i) => {
    const hip = hips[i].add(pelvis)
    const foot = feet[i]
    const knee = twoLink(hip, foot.ankle, forward(yaw + s * (p.out * 0.5 + 0.16 * bend)), p.thigh, p.shin)
    const shoulder = new V(s * p.shoulder, -0.014, 0.009).applyQuaternion(chestQ).add(chest)
    const holding = p.bag && s === 1
    const side = s > 0 ? 'Left' : 'Right'
    const arm = motion[`${side}Upper`]
    const fore = motion[`${side}Fore`]
    const armPhase = ((arm - 0.14) * drive) / 0.27
    const tuck = Math.max(0, s * w.caution)
    const amplitude = (1 - 0.65 * tuck) * (p.swing / 0.29) * energy * (1 + s * p.asym + 0.11 * slow(19 + i))
    const armPitch = holding
      ? 0.24 + 0.026 * armPhase
      : 0.14 + (arm - 0.14) * amplitude + 0.025 * slow(21 + i)
    const flare =
      s * (0.13 + p.bend - 0.093 * tuck) + motion[`${side}UpperSide`] * drive * 0.72 + 0.016 * slow(27 + i)
    // The hand on a backpack strap travels with the rib cage in a crouch.
    const upperQ = holding ? chestQ.clone().multiply(rot(0, armPitch, s * 0.039)) : rot(yaw, armPitch, flare)
    const flex = holding
      ? 2.49
      : mix(p.flex, (arm - fore) * 0.8 + (p.flex - 0.19) * 0.55, drive) + 0.044 * slow(23 + i)
    const foreSide = -s * 0.045 + motion[`${side}ForeSide`] * drive * 0.68
    const foreQ = holding
      ? chestQ.clone().multiply(rot(-s * 0.29, armPitch - flex, -s * 0.059))
      : rot(yaw, armPitch - flex, foreSide)
    if (!holding && (bend || (s < 0 && watch))) aimArm(w, g, s, pos, facing, chest, shoulder, upperQ, foreQ)
    const elbow = shoulder.clone().add(new V(0, -p.arm, 0).applyQuaternion(upperQ))
    const wrist = elbow.clone().add(new V(0, -p.forearm, 0).applyQuaternion(foreQ))
    const handQ = foreQ
      .clone()
      .multiply(
        rot(-s * 0.21, (holding ? -0.68 : 0.11) + 0.078 * s * sin(wave - 0.43 - p.lag) * drive, 0.065 * s),
      )
    if (bend && s < 0) handQ.slerp(facing, bend)
    const curl = holding
      ? 1.04
      : 0.34 -
        0.16 * armPhase +
        0.14 * slow(32 + i) +
        (s < 0 ? 0.76 * smooth(0.42, 0.49, g.u) * smooth(0.95, 0.86, g.u) * bend : 0)
    return { hip, knee, foot, shoulder, elbow, wrist, upperQ, foreQ, handQ, curl }
  })
  const wallet = walletPose(w, g.u, limbs[0].wrist, facing)
  return { wallet, pos, yaw, pelvis, pelvisQ, spine, chest, chestQ, head, headQ, limbs }
}
export type Pose = ReturnType<typeof pose>
