import { Vector3 as V, Quaternion as Q } from 'three'
import type { Walker } from './crowd'
import { clamp, mix, smooth, drift } from './identity'
import pickup from './pickup.json'
import phone from './phone.json'

// Kimodo's planted gestures, sampled in the stance frame.
// Cubic interpolation preserves velocity when crossing a sample.
function takeAt(track: number[][], u: number) {
  const t = u * (track.length - 1)
  const i = Math.floor(t)
  const f = t - i
  const at = (n: number) => track[clamp(i + n, 0, track.length - 1)]
  const a = at(-1),
    b = at(0),
    c = at(1),
    d = at(2)
  return b.map(
    (v, j) => mix(v, c[j], smooth(0, 1, f)) + f * (1 - f) * ((1 - f) * (c[j] - a[j]) - f * (d[j] - v)) * 0.5,
  )
}

export function gesture(w: Walker) {
  const u = clamp(w.actionTime / w.duration)
  const look = w.action === 'look' ? smooth(0, 0.18, u) * smooth(1, 0.77, u) : 0
  const scan = look * (w.p.phase < 0.5 ? -1 : 1) * mix(1, -0.77, smooth(0.33, 0.63, u))
  const watch = w.action === 'watch' ? smooth(0, 0.3, u) * smooth(1, 0.73, u) : 0
  const bend = w.action === 'pickup' ? smooth(0, 0.23, u) * smooth(1, 0.77, u) : 0
  const reach = bend ? takeAt(pickup, u) : null
  const grip = bend ? smooth(0.36, 0.47, u) * smooth(0.61, 0.505, u) : 0
  const pocket = bend ? smooth(0.7, 0.85, u) : 0
  const idle = !!w.station
  const reading = idle ? 1 : w.action === 'phone' ? smooth(0, 0.135, u) * smooth(1, 0.87, u) : 0
  const clock = w.time * (0.61 + 0.3 * w.p.phase) + w.p.phase * 45
  // Stay inside the take's reading interval while waiting on the sidewalk.
  const frame = idle ? 0.5 + 0.205 * Math.sin(clock) : u
  const check = reading ? takeAt(phone, frame) : null
  const raised = check ? smooth(0.11, 0.29, frame) * smooth(0.93, 0.73, frame) : 0
  const visible = check ? smooth(0.095, 0.155, frame) * smooth(0.91, 0.835, frame) : 0
  const scroll =
    raised * smooth(-0.32, 0.24, drift(1.43 * w.time, w.p.seed + 325)) * Math.sin(8.4 * w.time + w.p.seed)
  const lookUp = idle ? smooth(0.63, 0.94, Math.cos(clock * 0.69)) : 0
  return { u, scan, watch, bend, reach, grip, pocket, check, reading, raised, visible, scroll, lookUp }
}

export function twoLink(start: V, end: V, pole: V, upper: number, lower: number) {
  const axis = end.clone().sub(start)
  const d = axis.length()
  axis.divideScalar(d)
  pole.addScaledVector(axis, -axis.dot(pole)).normalize()
  const mid = (d * d + upper * upper - lower * lower) / (2 * d)
  return start
    .clone()
    .addScaledVector(axis, mid)
    .addScaledVector(pole, Math.sqrt(Math.max(0, upper * upper - mid * mid)))
}

const down = new V(0, -1, 0)
// Right palm points toward the body, fingertips across the back of the phone.
const gripQ = new Q(-0.5, 0.5, 0.5, 0.5)
const turn = (x: number, y: number, z: number, a: number) => new Q().setFromAxisAngle(new V(x, y, z), a)

type ArmFrame = {
  pos: V
  facing: Q
  pelvis: V
  pelvisQ: Q
  chest: V
  chestQ: Q
  shoulder: V
  knee: V
  upperQ: Q
  foreQ: Q
}

export function aimArm(w: Walker, g: ReturnType<typeof gesture>, side: number, frame: ArmFrame) {
  const { pos, facing, pelvis, pelvisQ, chest, chestQ, shoulder, knee, upperQ, foreQ } = frame
  const p = w.p
  const k = p.scale
  const right = side < 0
  const local = (x: number, y: number, z: number) => new V(x, y, z).multiplyScalar(k).applyQuaternion(facing)
  const solve = (goal: V, pole: V, weight: number, dial = false) => {
    const reach = p.arm + p.forearm
    const direction = goal.clone().sub(shoulder)
    // Ease into full extension before the analytic solve goes singular.
    const spare = reach - direction.length()
    const slack = spare > 0.02 ? spare : 0.005 + Math.max(0, spare + 0.01) ** 2 / 0.06
    goal.copy(shoulder).add(direction.setLength(reach - slack))
    const elbow = twoLink(shoulder, goal, pole, p.arm, p.forearm)
    const align = (a: V, b: V) =>
      new Q().setFromUnitVectors(down, b.clone().sub(a).normalize()).multiply(facing)
    const upper = align(shoulder, elbow)
    const fore = align(elbow, goal)
    if (dial) {
      // Roll the forearm so that the dial on its outside faces the eyes.
      const axis = goal.clone().sub(elbow).normalize()
      const normal = new V(-1, 0, 0).applyQuaternion(fore)
      const eye = chest.clone().sub(goal)
      eye.y += 0.16 * k
      const angle = Math.atan2(axis.dot(normal.clone().cross(eye)), normal.dot(eye))
      fore.premultiply(new Q().setFromAxisAngle(axis, angle))
    }
    upperQ.slerp(upper, weight)
    foreQ.slerp(fore, weight)
  }

  const pocket = smooth(0, 1, right ? w.pocket : w.leftPocket)
  const chestHold = right ? smooth(0, 1, w.chestHand) : 0
  let palm = facing.clone()
  let weight = pocket
  let close = 0.24
  if (pocket) {
    const seam = (p.hip + 0.097 * k) * (0.69 + 0.31 * p.size)
    const goal = new V(side * (seam * 0.974), 0.058 * k, 0.066 * k).applyQuaternion(pelvisQ).add(pelvis)
    solve(goal, local(side * (0.46 - 0.41 * w.tuck[right ? 0 : 1]), 0.18, -1), pocket)
    palm = pelvisQ
      .clone()
      .multiply(turn(0, 0, 1, -side * 0.55))
      .multiply(turn(1, 0, 0, 0.49))
  }
  if (chestHold) {
    const z = 0.156 * k * (0.68 + 0.32 * p.size) + 0.014 * p.athletic
    const goal = new V(-0.125 * k, -0.133 * k, z).applyQuaternion(chestQ).add(chest)
    solve(goal, local(-0.49, -1, -0.45), chestHold)
    palm.slerp(
      chestQ
        .clone()
        .multiply(turn(0, 0, 1, 0.47))
        .multiply(gripQ),
      chestHold,
    )
    weight = Math.max(pocket, chestHold)
    close = 0.1
  }
  if (w.station?.seated && !right) {
    const goal = local(0.005, 0.092, -0.092).add(knee)
    solve(goal, local(0.73, -0.79, -0.41), 1)
    palm = facing
      .clone()
      .multiply(turn(1, 0, 0, -1.52))
      .multiply(turn(0, 1, 0, -1.32))
    weight = 1
  }

  const pole = local(side * 0.72, -0.72, -0.9)
  if (g.reach) {
    const [, , , , , rx, ry, rz, lx, ly, lz] = g.reach
    const goal = right
      ? local(rx, ry, rz)
          .lerp(local(-0.3, 0.15, 0.4), g.grip)
          .lerp(local(-0.225, 1.005, 0.126), g.pocket)
      : local(lx, ly, lz)
    solve(goal.add(pos), pole, g.bend)
  } else if (right && g.watch) solve(local(0.018, -0.207, 0.306).add(chest), pole, g.watch, true)
  else if (right && g.check) {
    const [, , , , , x, y, z] = g.check
    const goal = local(
      x + 0.065 * g.raised,
      y - 0.92 + (w.station?.seated ? 0.044 : 0),
      z + 0.026 * g.raised,
    ).add(pelvis)
    solve(goal, local(-0.46, -1, -0.77), g.reading)
  }

  return { palm, weight, close }
}

export function phoneGrip(facing: Q, g: ReturnType<typeof gesture>) {
  return facing
    .clone()
    .multiply(turn(1, 0, 0, 0.75 + (1 - g.raised) * 0.77))
    .multiply(turn(0, 0, 1, 0.095 + 0.034 * g.scroll))
    .multiply(gripQ)
}
export function phonePose(w: Walker, g: ReturnType<typeof gesture>, wrist: V, hand: Q) {
  if (!g.visible) return null
  const rotation = hand.clone().multiply(gripQ.clone().invert())
  const position = new V(0.072, 0.055, -0.027).multiplyScalar(w.p.scale).applyQuaternion(rotation).add(wrist)
  return { position, rotation, scale: g.visible * w.p.scale }
}

export function walletPose(w: Walker, u: number, wrist: V, facing: Q) {
  if (w.action !== 'pickup' || w.next.move > 0 || u >= 0.91) return null
  const held = u >= 0.48
  const k = w.p.scale
  const rotation = held ? facing : new Q().setFromAxisAngle(new V(0, 1, 0), w.next.yaw - w.next.steer)
  const offset = held ? new V(0.022, -0.132, 0) : new V(-0.278, 0.018, 0.4)
  const position = offset
    .multiplyScalar(k)
    .applyQuaternion(rotation)
    .add(held ? wrist : w.next.pos)
  return { position, rotation, scale: k * smooth(0.91, 0.84, u) }
}
