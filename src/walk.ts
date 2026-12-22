import { Vector3 as V, Quaternion as Q, Euler } from 'three'
import { clamp, drift, mix, smooth, type Person } from './identity'
import type { Sample } from './motion'
import { Walker } from './crowd'
import { aimArm, callTarget, gesture, twoLink, pickupWrist, phoneTarget, phonePose } from './actions'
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
  // Cross through level smoothly in flight. During contact the pivot
  // must rest exactly on the heel or ball of the shoe.
  const flightArc = sin(pi * u)
  const rocker = (x: number) => smoothMax(0, x, 0.19 * flightArc)
  const push = 0.09 * smooth(0.67, 1, age) * smooth(1.33, 1, age)
  const pitch = (0.7 + 0.3 * p.lift) * (
    (0.83 + 0.16 * stride) * (rocker(angle) + push) * roll - 0.9 * stride * rocker(-angle) * landing
  )
  const toePitch = pitch > 0 ? pitch * smooth(0, 0.56, u) : pitch
  // Lead a change of direction with the unweighted toe. The supporting
  // shoe keeps its previous heading until it leaves the ground.
  const turn = delta(a.angle, b.angle)
  const pivoting = smooth(0.14, 0.63, Math.abs(turn))
  const yaw = a.angle + turn * smooth(0, 1 - 0.16 * pivoting, u)
  const pivot = pitch < 0 ? heel : ball
  const lever = u ? mix(ball, heel, smooth(0.48, 0.85, u)) : pivot
  const offset = (sole * sin(pitch) + lever * (1 - cos(pitch))) * p.foot

  // Reconstruct the model's forward ankle travel in units of a stride.
  // Ease its endpoints to the two planned, immovable prints.
  const travel = a.print.distanceTo(b.print)
  const arc = flightArc ** 2
  const model = age / 2 - 0.25 + motion[`${leg}Reach`] - offset / (1.6 * p.legs)
  const ease = smooth(0, 1, u) - 1.75 * u ** 2 * (1 - u) ** 3
  const h = mix(ease, model, 0.53 * arc * smooth(0.2, 0.7, travel))
  const ankle = a.print.clone().lerp(b.print, h).addScaledVector(forward(yaw), offset)
  const sweep = clamp(side * motion[`${leg}Sweep`] * p.scale, -0.018, 0.048)
  const lateral = (0.018 + 0.54 * sweep + 0.018 * pivoting) * (1 - w.tuck[side < 0 ? 0 : 1])
  ankle.addScaledVector(across(yaw), side * lateral * arc * smooth(0, 0.52, travel))

  // Blend heel and toe clearance while airborne. A hard switch as pitch
  // crosses zero would snap the ankle up and send a jolt through the knee.
  const clearance = smooth(0.01, 0.25, travel)
  const air = arc * clearance
  const tip = ball * sin(pitch) + (toe - ball) * smoothMax(0, sin(toePitch), 0.24 * air)
  const floor = sole * cos(pitch) + smoothMax(heel * sin(pitch), tip, 0.088 * air)
  // Gathering the feet after yielding can be much shorter than the last
  // stride. Keep the free shoe low on that small recovery step.
  const swing = Math.min(Math.max(a.move, b.move), 0.12 + travel / (1.85 * p.step))
  // Most of the model's ankle lift comes from rolling over the toes.
  // Fit the remaining clearance between takeoff and landing.
  const lift = sole + motion[`${leg}Lift`] * swing * (0.49 + 0.21 * p.lift)
  const flight = smooth(0, 0.3, u) * smooth(1, 0.75, u) * clearance
  ankle.y = p.foot * (floor + flight * smoothMax(0.013, lift - floor, 0.039))
  const q = rot(yaw, pitch)
  const joint = new V(0, -sole * p.foot, ball * p.foot).applyQuaternion(q).add(ankle)
  const contact = new V(0, -sole * p.foot, pivot * p.foot).applyQuaternion(q).add(ankle)
  const free = smooth(0.025, 0.4, u) * smooth(1, 0.62, u)
  const flex = motion[`${leg}Knee`]
  const pole = motion[`${leg}Pole`]
  return { ankle, q, joint, toeQ: rot(yaw, toePitch), contact, pivot, planted: u === 0, yaw, free, flex, pole, swing }
}

// Fit the free swing to the moving silhouette, in heading space with
// positive X pointing out from either hip. Rotate the links, never translate
// the wrist. As the hand swings clear fore/aft it can cross back in naturally.
function swingClearance(
  p: Person,
  shoulder: V,
  back: V,
  hip: V,
  knee: V,
  pitch: number,
  flare: number,
  forePitch: number,
  foreSide: number,
  curl: number,
  tuck: number,
) {
  const { arm, forearm, scale: k, sleeve } = p
  const cloth = k * p.fit * (0.53 + 0.47 * p.size)
  const elbowZ = shoulder.z - arm * sin(pitch) * cos(flare)
  const elbowY = shoulder.y - arm * cos(pitch) * cos(flare)
  const room = (y: number, z: number, pad: number) => {
    const ribs = mix(p.midriff, p.socket - 0.026 * sleeve, smooth(0.19 * k, p.trunk - 0.143 * sleeve, y))
    const seat = mix(p.seat, ribs, smooth(0, 0.19 * k, y))
    const hem = p.tucked ? 0 : 0.025 * k * smooth(0, 0.055 * k, y) * smooth(0.19 * k, 0.08 * k, y)
    const lumbar = smooth(0, 0.18 * k, y)
    const front = z - lumbar * back.z
    const torso =
      lumbar * back.x + seat + hem + pad - 0.46 * (seat + pad) * (front / (0.155 * p.depth + pad)) ** 2
    const t = clamp((hip.y - y) / Math.max(0.2, hip.y - knee.y))
    const dz = z - mix(hip.z, knee.z, t)
    const radius = mix(0.106, 0.089, t) * cloth + pad
    const thigh = mix(hip.x, knee.x, t) + radius * (1 - 0.45 * (dz / (0.13 * cloth + pad)) ** 2)
    return mix(torso, thigh, smooth(0.016 * k, -0.098 * k, y))
  }
  const outer = (x: number, at: number) => smoothMax(x, at, 0.046 * k)
  const elbow = outer(shoulder.x + arm * sin(flare), room(elbowY, elbowZ, (p.jacket ? 0.06 : 0.055) * sleeve))
  const y = elbowY - forearm * cos(forePitch) * cos(foreSide)
  const z = elbowZ - forearm * sin(forePitch) * cos(foreSide)
  const wrist = elbow + forearm * sin(foreSide)
  // Test the forearm, palm and curled fingertips independently. Convert
  // each required clearance to a lateral wrist target by its lever length.
  const mid = room((elbowY + y) * 0.5, (elbowZ + z) * 0.5, (p.bag ? 0.062 : 0.057) * sleeve)
  const palm = room(y - 0.072 * k * cos(forePitch), z - 0.072 * k * sin(forePitch), 0.038 * k)
  const tip = room(
    y - 0.14 * k * cos(forePitch),
    z - 0.14 * k * sin(forePitch),
    k * (0.021 + 0.071 * curl + 0.007 * tuck),
  )
  let limit = room(y, z, (p.bag ? 0.041 : 0.034) * k)
  limit = outer(limit, mix(elbow, palm, forearm / (forearm + 0.064 * k)))
  limit = outer(limit, mix(elbow, tip, forearm / (forearm + 0.13 * k)))
  const out = outer(wrist, limit) - wrist
  // Share a correction across the elbow and wrist to avoid a flick
  // of the hand when the bulk of the sleeve brushes the waistband.
  const gap = outer(0, mid - (elbow + wrist + out) * 0.5)
  const upper = elbow + 0.13 * out + 0.79 * gap
  const hand = wrist + 1.033 * out + 0.57 * gap
  const angle = (x: number) => Math.asin(clamp(x, -0.8, 0.8))
  return { flare: angle((upper - shoulder.x) / arm), foreSide: angle((hand - upper) / forearm) }
}

export function pose(w: Walker) {
  const { p, time: t, phase: u, now, next, prev } = w
  const { pos, yaw } = w.center
  const carry = now.duration * u * (1 - u) ** 4
  const g = gesture(w)
  const { bend, reach: take, scan } = g
  const facing = rot(yaw)
  const slow = (channel: number, rate = 0.7) => drift(t * rate, p.seed + channel)
  const wave = pi * (u + (now.side < 0 ? 1 : 0))
  const motion = w.motion.sample(wave)
  const transfer = smooth(0, 1, u)
  const drive = mix((now.move + prev.move) * 0.5, (now.move + next.move) * 0.5, transfer)
  const reach = clamp(p.step / (0.8 * p.legs), 0.58, 1.12)
  const tempo = clamp(p.cadence / 110, 0.76, 1.26)
  const energy = drive * reach * (0.61 + 0.39 * tempo)
  const upperDrive = mix(drive, w.momentum, 0.46)
  const upperEnergy = upperDrive * reach * (0.61 + 0.39 * tempo)
  const turn = delta(now.yaw, next.yaw)
  const headLead = mix(delta(prev.yaw, now.yaw), turn, transfer)

  // Carry the last step into the supporting hip. As the trailing shoe
  // settles, the knees soften and the upper body finishes moving forward.
  const unloading = prev.move * (1 - now.move) ** 2 * (1 - transfer)
  const loading = now.move * (1 - next.move) ** 2 * transfer
  const brake = loading + unloading

  // The planned route carries the smooth root. Add the small within-stride
  // displacement of the hips, then retarget to this walker's leg lengths.
  // Shift weight onto the loaded leg before turning a shoulder through
  // the gap. When resting, rock much more slowly from one hip to the other.
  const seated = w.station?.seated
  const rest = smooth(0, 1, w.rest) * (1 - bend)
  const blocked = w.attention.frustration * (1 - bend) * (1 - g.reading)
  const breath = sin((1.42 + 0.41 * p.agility) * t + p.seed + 0.4 * slow(51, 0.33))
  const balance =
    rest *
    (seated ? 0.22 : 1) *
    ((p.phase - 0.5) * 0.049 +
      0.024 * sin(t * (0.78 + 0.36 * p.agility) + p.seed) +
      blocked * (p.asym < 0 ? -0.017 : 0.017))
  // Load the new foot just after contact. The pelvis travels a few
  // millimetres farther over that leg while the rib cage counterbalances.
  const weight = (1 + 0.19 * p.mass - 0.12 * p.agility) * (1 + 0.14 * slow(52, 0.54))
  const load = sin(wave - 0.18) * drive * weight
  const pivot = clamp(0.52 * headLead, -0.24, 0.24) * drive
  const shift =
    motion.shift * (0.5 + p.shift / 0.083) * drive * (1 + 0.07 * slow(9)) +
    0.002 * load +
    p.favor * drive * (0.075 - 0.062 * cos(2 * wave)) +
    0.023 * scan -
    0.016 * w.caution +
    0.004 * slow(11) +
    balance +
    0.024 * now.side * (loading - unloading) +
    (1 - drive) * 0.012 * slow(29, 0.39) +
    g.reading * (g.check?.[0] ?? 0) * 0.6
  const surge = motion.surge * 0.34 * energy + (0.021 * brake - 0.012 * w.acceleration) * p.scale
  const pelvis = pos.clone().addScaledVector(across(yaw), shift).addScaledVector(forward(yaw), surge)
  // A sudden yield cancels the next footfall. Continue at the incoming
  // velocity at contact, then absorb it over the planted leg within this step.
  pelvis.addScaledVector(w.carry, carry)
  if (take)
    pelvis.lerp(new V(take[0], 0, take[2]).multiplyScalar(p.scale).applyQuaternion(facing).add(pos), bend)
  const tilt =
    motion.hipRoll * (0.35 + p.roll / 0.13) * drive +
    0.005 * load +
    0.018 * slow(31, 0.42) * (1 - drive) +
    balance * 0.82
  const hipTurn = motion.hipYaw * (0.53 + p.twist / 0.24) * energy
  const pelvisQ = rot(
    yaw + hipTurn + 0.28 * pivot + 0.082 * w.caution * (1 - bend),
    0.04 + motion.lean * drive + 0.6 * bend * (take?.[3] ?? 0),
    tilt,
  )
  const hips = sides.map((s) => new V(p.hip * s, 0, 0).applyQuaternion(pelvisQ))
  const feet = sides.map((s) => footPose(w, s, motion))
  const rise = motion.rise * (p.rise / 0.044) * drive * (0.95 - 0.1 * blocked)
  let y = p.legs * 0.992 + sole * p.foot - 0.006 + (rise - 0.007 * drive) * reach
  if (seated) y = 0.425 + 0.099 * p.scale
  else y += rest * (0.009 + 0.006 * p.agility - 0.009 * blocked) - 0.011 * brake
  if (take) y = mix(y, take[1] * p.scale, bend)
  // A sudden yield can leave a shoe well in front of the pelvis. As it
  // lifts, release the old leg's height constraint over the weight transfer
  // so the supporting knee straightens gradually instead of springing up.
  const gather = smooth(0.45, 0.05, now.move) * smooth(0.22, 0.65, prev.move)
  if (gather > 0 && !seated) {
    const hip = hips[now.side < 0 ? 1 : 0]
    const dx = now.pos.x + (pelvis.x - pos.x) + hip.x - prev.print.x
    const dz = now.pos.z + (pelvis.z - pos.z) + hip.z - prev.print.z
    const height = Math.sqrt(Math.max(0, p.legs ** 2 - dx * dx - dz * dz)) + sole * p.foot - hip.y
    const hold = smooth(0, p.support + 0.04, u) * smooth(0.83, p.support + 0.04, u)
    y -= gather * hold * smoothMax(0, y - height, 0.012)
  }
  // As the heel lands, both feet constrain the pelvis. Narrow the soft
  // reach margin so the leading knee can extend, then ease it back as
  // weight settles onto that leg. Keep the extra flex on short steps.
  const landing = cos(wave) ** 2 * smooth(0.35, 1, drive)
  const margin = mix(0.026 - 0.008 * landing, 0.009, rest)
  // Both legs start from the same reference pelvis. Share each reach
  // correction between the swinging ankle and the supporting hip.
  let drop = 0
  for (let i = 0; i < 2; i++) {
    const foot = feet[i]
    const offset = hips[i].clone().add(pelvis).sub(foot.ankle)
    // The law of cosines converts Kimodo's knee angle into a desired
    // hip-to-ankle reach. Keep a little flex even at full extension.
    const span = p.legs ** 2 - offset.x ** 2 - offset.z ** 2
    const target = foot.flex * mix(0.55 * drive, 0.89 * foot.swing, foot.free)
    const folded = 2 * p.thigh * p.shin * (1 - cos(Math.hypot(0.085, target)))
    const limit = Math.sqrt(Math.max(0, span - folded)) - offset.y
    const correction = smoothMax(0, y - limit, margin)
    const lift = foot.free * correction
    // A smooth upper bound avoids switching abruptly between legs.
    drop = Math.hypot(drop, correction - lift)
    foot.ankle.y += lift
    foot.joint.y += lift
    foot.contact.y += lift
  }
  pelvis.y = y - drop

  const sway =
    motion.sway * upperDrive +
    0.006 * load -
    0.092 * headLead * drive +
    0.068 * w.caution +
    p.favor * 0.3 * drive +
    0.48 * balance
  let pitch =
    p.lean * (0.26 + 0.35 * drive) +
    0.033 * (tempo - 1) * drive +
    0.021 * slow(12, 0.4) +
    motion.lean * upperDrive +
    0.024 * w.acceleration -
    0.006 * breath -
    0.016 * blocked +
    0.035 * brake
  pitch += (g.check?.[3] ?? 0) * g.reading * 0.82 + (seated ? 0.16 : 0) + 0.011 * rest * slow(45)
  if (take) pitch = mix(pitch, take[3] * 1.075, bend)
  // Short shuffling steps turn the trunk together. A full stride lets
  // the shoulders counter-rotate and start a change of heading first.
  const strideTurn = smooth(0.32, 1, reach * upperDrive)
  const twist =
    mix(hipTurn, motion.chestYaw * upperEnergy, 0.68 + 0.32 * strideTurn) * (1 + 0.08 * slow(33)) +
    (w.dialogue ? 0.21 : 0.08) * w.attention.headYaw * (1 - bend) * (1 - g.reading) +
    0.28 * scan +
    (take?.[4] ?? 0) * bend +
    0.46 * w.caution * (1 - bend) * (1 - 0.55 * g.reading) +
    0.062 * rest * slow(43, 0.48) +
    g.reading * (g.check?.[4] ?? 0) * 0.64
  const roll = motion.chestRoll * upperDrive - 0.009 * load - 0.42 * balance
  const chestQ = rot(yaw + twist + 0.021 * slow(13) + 0.48 * pivot, pitch, roll)
  // The lower back curves slightly forward, then the rib cage settles
  // back above the hips. Release that counter-curve during a full bend.
  const lumbar = p.scale * 0.012 * (1 - bend)
  const spine = pelvis
    .clone()
    .add(
      new V(0, p.trunk * 0.34, lumbar).applyQuaternion(rot(yaw, pitch * (0.58 + 0.34 * bend), sway * 0.55)),
    )
  // Let the lumbar and thoracic segments absorb part of the contact
  // correction so a long step doesn't pull the eyes down with the hips.
  const absorb = 0.016 * Math.tanh(drop / 0.02) * drive
  spine.y += 0.4 * absorb
  const chest = spine
    .clone()
    .add(new V(0, p.trunk * 0.66 + 0.0035 * breath, -lumbar).applyQuaternion(rot(yaw, pitch, sway)))
  chest.y += 0.6 * absorb
  // Make up for different arm lengths by sinking farther into the knees.
  // Both prints stay fixed while the hand closes on the ground target.
  if (take) {
    const shoulder = new V(-p.socket, -0.014, p.shoulderSet).applyQuaternion(chestQ).add(chest)
    const target = pickupWrist.clone().multiplyScalar(p.scale).applyQuaternion(facing).add(pos)
    const offset = shoulder.sub(target)
    const maxY = Math.sqrt(Math.max(0, (p.arm + p.forearm - 0.025) ** 2 - offset.x ** 2 - offset.z ** 2))
    const correction =
      smoothMax(0, offset.y - maxY, 0.02) * smooth(0.33, 0.46, g.u) * smooth(0.635, 0.51, g.u)
    for (const point of [pelvis, spine, chest]) point.y -= correction
  }
  const read = g.raised * (1 - g.lookUp)
  const pickup =
    w.action === 'pickup' && !next.move
      ? w.actionTime < 0 && now.move
        ? smooth(0, 0.88, u)
        : smooth(0.94, 0.69, g.u)
      : 0
  const face = w.attention.face(t, read, pickup, scan)
  if (w.dialogue) {
    const { jaw, emphasis, speaking, response, glance } = w.dialogue
    face.jaw += jaw
    face.press *= 1 - speaking
    face.lift += 0.17 * emphasis + 0.08 * response
    face.smile += 0.15 * glance + 0.19 * response
    face.nod += 0.125 * response - 0.053 * emphasis
  }
  const freeLook = 1 - Math.max(bend, pickup, read, Math.abs(scan))
  const turnHead =
    motion.look * drive +
    0.026 * slow(16) +
    0.92 * scan -
    0.12 * read -
    0.18 * bend +
    freeLook * w.attention.headYaw * (w.callSide ? 0.55 : 1)
  const nod =
    p.gaze +
    motion.nod * drive +
    0.027 * slow(17, 0.35) +
    read * 0.69 +
    freeLook * w.attention.headDown +
    bend * (0.53 + pitch * 0.6) +
    0.38 * pickup * (1 - bend) +
    face.nod
  const listen = w.dialogue ? -w.callSide * (0.072 + 0.038 * (1 - w.dialogue.speaking)) : 0
  const headQ = rot(yaw + turnHead, nod, sway * 0.28 + 0.027 * slow(18, 0.43) + listen)
  // Residual gaze is relative to the rotating skull. As the head catches
  // up, the irises recenter instead of adding the same turn twice.
  const eyeYaw = freeLook * w.gaze + 1.08 * g.eyeScan - turnHead
  const eyePitch =
    nod -
    p.gaze -
    freeLook * w.attention.down -
    bend * (0.53 + pitch * 0.6) -
    0.69 * read -
    0.38 * pickup * (1 - bend)
  // The base of the neck follows the upper back. The upper cervical
  // segment shares the turn with the head, keeping the gaze independent
  // of the chest and carrying the chin forward when looking down.
  const neck = new V(0, p.neckRise, p.neckSet).applyQuaternion(chestQ).add(chest)
  const neckQ = chestQ.clone().slerp(headQ, 0.43)
  const head = new V(0, p.earRise - p.neckRise, p.headSet - p.neckSet).applyQuaternion(neckQ).add(neck)
  head.y -= 0.18 * rise
  const localQ = facing.clone().invert()
  const local = (point: V, side: number) => {
    const v = point.clone().sub(pelvis).applyQuaternion(localQ)
    v.x *= side
    return v
  }
  const device = w.callSide ? callTarget(w, head, headQ) : phoneTarget(w, g, pos, facing, pelvis, pelvisQ)
  const limbs = sides.map((s, i) => {
    const hip = hips[i].add(pelvis)
    const foot = feet[i]
    const steering = delta(yaw, foot.yaw)
    const kneeYaw = yaw + 0.43 * steering + 0.61 * drive * foot.pole + s * (0.16 * bend + (seated ? 0.14 : 0))
    const knee = twoLink(hip, foot.ankle, forward(kneeYaw), p.thigh, p.shin)
    const strap = s === 1 ? smooth(0, 1, w.strap) : 0
    const side = s > 0 ? 'Left' : 'Right'
    const arm = motion[`${side}Upper`]
    const fore = motion[`${side}Fore`]
    const armPhase = ((arm - 0.14) * upperDrive) / 0.27
    const tuck = w.armTuck[i]
    // Each arm has its own slow rhythm. A small elbow draw leads the
    // wrist roll, and the fingers close gently as the arm relaxes.
    const tone = slow(64 + i, 0.57)
    const lift = smooth(0.26, 0.87, tone)
    const trail = sin(wave - 0.43 - p.lag) * s * upperDrive
    const calling = w.callSide === s
    const free = calling ? 0 : (1 - bend) * (1 - strap) * (s < 0 ? 1 - g.reading : 1)
    // Elevation and protraction pivot at the sternum. The sleeve and
    // shoulder socket share the rotation, leaving the collar in place.
    const holding = calling ? 1 : s < 0 ? g.reading : strap
    const shrug =
      free *
        (0.005 * lift -
          0.004 * trail +
          0.003 * tuck +
          0.002 * breath +
          blocked * (s * p.asym * 0.022 + 0.004)) +
      0.005 * holding
    const protract = free * (0.008 * tuck - 0.009 * armPhase) + (calling ? -0.018 : 0.012 * holding)
    const lever = (s * p.scale) / p.socket
    const clavicleQ = chestQ.clone().multiply(rot(-lever * protract, 0, lever * shrug))
    const shoulder = new V(s * p.socket, -0.014, p.shoulderSet).applyQuaternion(clavicleQ).add(chest)
    const amplitude =
      (1 - 0.65 * tuck) * (0.36 + p.swing / 0.49) * upperEnergy * (1 + s * p.asym + 0.09 * slow(19 + i))
    const origin = local(shoulder, s)
    // In a squeeze, guide the elbow back along the ribs. Compensate for
    // chest rotation so the hand stays near the rear of the hip.
    const armPitch = mix(
      0.14 + (arm - 0.11) * amplitude + 0.025 * slow(21 + i) - 0.052 * lift,
      0.445 + 0.065 * armPhase + (0.66 * origin.z) / p.arm,
      tuck,
    )
    // Let the elbow open on the backswing. Carrying the forearm's
    // delayed curve through the reversal keeps the wrist from marching.
    const flex =
      mix(p.flex, 0.64 * (arm - fore) + 0.23 * p.flex, upperDrive) -
      0.067 * armPhase +
      0.035 * slow(23 + i) +
      0.12 * lift +
      0.028 * trail +
      0.035 * blocked
    const forePitch = mix(
      armPitch - flex,
      -0.122 + 0.055 * armPhase + 0.034 * trail + (0.26 * origin.z) / p.forearm,
      tuck,
    )
    let curl = mix(0.35 - 0.13 * armPhase + 0.12 * slow(32 + i) + 0.11 * lift, 1.04, strap)
    const angles = swingClearance(
      p,
      origin,
      local(spine, s),
      local(hip, s),
      local(knee, s),
      armPitch,
      0.111 + p.bend - 0.096 * tuck + s * motion[`${side}UpperSide`] * drive * 0.61 + 0.023 * slow(27 + i),
      forePitch,
      -0.038 - 0.038 * tuck + s * motion[`${side}ForeSide`] * drive * 0.53,
      curl,
      tuck,
    )
    const upperQ = rot(yaw, armPitch, s * angles.flare)
    const foreQ = rot(yaw, forePitch, s * angles.foreSide)
    // The hand on a backpack strap travels with the rib cage in a crouch.
    if (strap) {
      const pull = 0.24 + 0.026 * armPhase + 0.018 * tone
      upperQ.slerp(chestQ.clone().multiply(rot(0, pull, s * 0.075)), strap)
      foreQ.slerp(chestQ.clone().multiply(rot(-s * 0.29, pull - 2.49, -s * 0.059)), strap)
    }
    const directed = w.dialogue || (s < 0 ? w.pocket || w.chestHand || device : w.leftPocket || seated)
    const restHand =
      directed || (bend && strap < 1)
        ? aimArm(w, g, s, {
            device,
            pos,
            facing,
            pelvis,
            pelvisQ,
            chest,
            chestQ,
            shoulder,
            knee,
            upperQ,
            foreQ,
          })
        : null
    const elbow = shoulder.clone().add(new V(0, -p.arm, 0).applyQuaternion(upperQ))
    const wrist = elbow.clone().add(new V(0, -p.forearm, 0).applyQuaternion(foreQ))
    const handQ = foreQ
      .clone()
      .multiply(
        rot(
          -s * (0.21 + free * (0.084 * trail + 0.13 * slow(70 + i, 0.56))),
          mix(0.095 + 0.082 * trail - 0.072 * tone, -0.68, strap),
          s * (0.051 + 0.033 * tone - 0.067 * tuck * free),
        ),
      )
    const texting = s < 0 ? g.reading : 0
    const handWeight = (restHand?.weight ?? 0) * (1 - Math.max(bend, texting, s < 0 ? g.carrying : 0))
    // Let the forearm come off the backpack strap before rolling the
    // palm into a pocket. This keeps the wrist on one rotation arc.
    if (restHand) handQ.slerp(restHand.palm, strap ? smooth(0.48, 1, handWeight) : handWeight)
    if (s < 0 && device) handQ.slerp(device.palm, Math.max(g.reading, g.carrying))
    const pinch = s < 0 ? g.grasp : 0
    if (restHand) curl = mix(curl, restHand.close, handWeight)
    curl = mix(curl, 0.49, texting)
    return {
      hip,
      knee,
      kneeYaw,
      foot,
      shoulder,
      clavicleQ,
      elbow,
      wrist,
      upperQ,
      foreQ,
      handQ,
      curl,
      pinch,
      calling,
      slide: g.slide,
      texting,
    }
  })
  const phone = phonePose(device, limbs[w.callSide > 0 ? 1 : 0].wrist, p.scale)
  // The loose hem trails the weight transfer by part of a step.
  const hemQ = pelvisQ.clone().slerp(chestQ, p.tucked ? 0.08 : 0.32)
  if (!p.tucked) {
    const swing = wave - p.lag
    hemQ.multiply(
      rot(0.041 * sin(swing) * energy, 0.014 * cos(2 * swing) * drive, 0.025 * cos(swing) * drive),
    )
  }
  return {
    time: t,
    face,
    eyeYaw,
    eyePitch,
    handsetFocus: Math.max(read, pickup),
    reading: read,
    swing: wave,
    energy,
    phone,
    pos,
    yaw,
    pelvis,
    pelvisQ,
    hemQ,
    spine,
    chest,
    chestQ,
    neck,
    neckQ,
    head,
    headQ,
    limbs,
  }
}
export type Pose = ReturnType<typeof pose>
