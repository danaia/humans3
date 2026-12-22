import { Vector3 as V, Quaternion as Q } from 'three'
import type { Walker } from './crowd'
import { clamp, mix, smooth } from './identity'
import pickup from './pickup.json'

// Kimodo's non-looping two-foot reach, sampled in the stance frame.
// Cubic interpolation preserves velocity when crossing a sample.
function reachAt(u: number) {
  const t = u * (pickup.length - 1)
  const i = Math.floor(t)
  const f = t - i
  const at = (n: number) => pickup[clamp(i + n, 0, pickup.length - 1)]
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
  const reach = bend ? reachAt(u) : null
  const grip = bend ? smooth(0.36, 0.47, u) * smooth(0.61, 0.505, u) : 0
  const pocket = bend ? smooth(0.7, 0.85, u) : 0
  return { u, scan, watch, bend, reach, grip, pocket }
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
export function aimArm(
  w: Walker,
  g: ReturnType<typeof gesture>,
  side: number,
  pos: V,
  facing: Q,
  chest: V,
  shoulder: V,
  upperQ: Q,
  foreQ: Q,
) {
  const p = w.p
  const k = p.scale
  const right = side < 0
  const local = (x: number, y: number, z: number) => new V(x, y, z).multiplyScalar(k).applyQuaternion(facing)
  let goal: V
  if (g.reach) {
    const [, , , , , rx, ry, rz, lx, ly, lz] = g.reach
    // The right fingers must close around the same point for every build.
    goal = right
      ? local(rx, ry, rz)
          .lerp(local(-0.3, 0.15, 0.4), g.grip)
          .lerp(local(-0.225, 1.005, 0.126), g.pocket)
      : local(lx, ly, lz)
    goal.add(pos)
  } else {
    goal = local(0.018, -0.207, 0.306).add(chest)
  }
  const reach = p.arm + p.forearm
  const direction = goal.clone().sub(shoulder)
  // Ease into full extension before the analytic solve goes singular.
  const spare = reach - direction.length()
  const slack = spare > 0.02 ? spare : 0.005 + Math.max(0, spare + 0.01) ** 2 / 0.06
  goal.copy(shoulder).add(direction.setLength(reach - slack))
  const pole = local(side * 0.72, -0.72, -0.9)
  const elbow = twoLink(shoulder, goal, pole, p.arm, p.forearm)
  const align = (a: V, b: V) =>
    new Q().setFromUnitVectors(down, b.clone().sub(a).normalize()).multiply(facing)
  const upper = align(shoulder, elbow)
  const fore = align(elbow, goal)
  if (g.watch) {
    // Roll the forearm so that the dial on its outside faces the eyes.
    const axis = goal.clone().sub(elbow).normalize()
    const normal = new V(-1, 0, 0).applyQuaternion(fore)
    const eye = chest.clone().sub(goal)
    eye.y += 0.16 * k
    const angle = Math.atan2(axis.dot(normal.clone().cross(eye)), normal.dot(eye))
    fore.premultiply(new Q().setFromAxisAngle(axis, angle))
  }
  const weight = g.bend || g.watch
  upperQ.slerp(upper, weight)
  foreQ.slerp(fore, weight)
}

export function walletPose(w: Walker, u: number, wrist: V, facing: Q) {
  if (w.action !== 'pickup' || (w.actionTime < 0 && w.next.move > 0.56) || u >= 0.91) return null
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
