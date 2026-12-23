import { Vector3 } from 'three'
import { clamp, mix, smooth } from './identity'
import { frontAxle } from './rollator'
import type { Walker } from './crowd'

// Sample the committed footfall and the continuation of each route once.
// The closest point between samples is solved continuously in relative space.
export const interval = .25
export const horizon = 2
const segments = horizon / interval

export class Forecast {
  readonly path = Array.from({ length: segments + 1 }, () => new Vector3())
  refreshAt = 0
  pace = 1
  offset = 0
  left = 0
  right = 0
  focus = -1
  interest = 0
  eta = Infinity

  reset() {
    this.refreshAt = 0
    this.pace = 1
    this.offset = this.left = this.right = this.interest = 0
    this.focus = -1
    this.eta = Infinity
  }

  // Check both passing lanes against the same prediction as the other
  // walkers. The waypoint is the point where we expect to draw level.
  distanceTo(waypoint: Vector3, seconds: number) {
    const k = clamp(seconds / interval, 0, segments)
    const i = Math.min(Math.floor(k), segments - 1)
    const a = this.path[i], b = this.path[i + 1]
    return Math.hypot(waypoint.x - mix(a.x, b.x, k - i), waypoint.z - mix(a.z, b.z, k - i))
  }
}

// A single writer builds a complete snapshot before the first walker moves.
// Body motion still settles every simulation tick between these scans.
export function forecastTraffic(crowd: Walker[], time: number) {
  for (const w of crowd) {
    const plan = w.forecast
    plan.reset()
    plan.refreshAt = time + 1 / 12
    for (let i = 0; i <= segments; i++) {
      w.predict(i * interval, plan.path[i])
      // Predict the centre of the extended footprint. Hard reservations
      // still check both the chassis and the person's body separately.
      if (w.p.rollator) plan.path[i][w.axis] += w.dir * frontAxle * .45
    }
  }
  for (let i = 0; i < crowd.length; i++) {
    const a = crowd[i]
    for (let j = 0; j < i; j++) {
      const b = crowd[j]
      if (a.companion === b || (a.station && b.station)) continue
      compare(a, b)
    }
  }
}

function compare(a: Walker, b: Walker) {
  const p = a.forecast.path, q = b.forecast.path
  const clearance = a.clearance + b.clearance
  const buffer = clearance + .55
  const range = p[0].distanceToSquared(q[0])
  // Reject remote walkers before testing the individual time intervals.
  if (range > (buffer + p[0].distanceTo(p[segments]) + q[0].distanceTo(q[segments])) ** 2) return
  let x = q[0].x - p[0].x, z = q[0].z - p[0].z
  let best = range, eta = 0, dx = x, dz = z
  for (let i = 1; i <= segments; i++) {
    const nx = q[i].x - p[i].x, nz = q[i].z - p[i].z
    const vx = nx - x, vz = nz - z
    const u = clamp(-(x * vx + z * vz) / (vx * vx + vz * vz + 1e-12))
    const rx = x + u * vx, rz = z + u * vz
    const d = rx * rx + rz * rz
    if (d < best) {
      best = d
      dx = rx
      dz = rz
      eta = (i - 1 + u) * interval
    }
    x = nx
    z = nz
  }
  if (!eta || best >= buffer * buffer) return
  const risk = smooth(buffer, clearance - .08, Math.sqrt(best)) * smooth(2.25, 1.18, eta)
  const crossing = a.axis !== b.axis
  // At closest approach the person with more distance remaining to the
  // intersection is behind. Break near ties consistently in favour of X.
  const gapA = (a.axis === 'x' ? dx : dz) * a.dir
  const gapB = -(b.axis === 'x' ? dx : dz) * b.dir
  const yieldA = crossing && (Math.abs(gapA - gapB) < .14 ? a.axis === 'z' : gapA > gapB)
  respond(a, b, dx, dz, eta, risk, yieldA)
  respond(b, a, -dx, -dz, eta, risk, crossing && !yieldA)
}

function respond(w: Walker, other: Walker, dx: number, dz: number, eta: number, risk: number, yieldWay: boolean) {
  if (w.station || w.action) return
  const plan = w.forecast
  const at = plan.path[0], there = other.forecast.path[0]
  const ahead = (there[w.axis] - at[w.axis]) * w.dir
  if (ahead <= 0) return
  const crossing = w.axis !== other.axis
  const oncoming = !crossing && w.dir !== other.dir
  // Use the side occupied at the pass, except for transverse traffic
  // where the shoulder facing the approaching walker needs to clear first.
  const lateral = w.axis === 'x' ? 'z' : 'x'
  const separation = w.axis === 'x' ? dz : dx
  const side = crossing ? there[lateral] - at[lateral] :
    Math.abs(separation) > .12 ? separation : other.lane - w.lane || w.dir
  const local = side * (w.axis === 'x' ? -w.dir : w.dir)
  const prepare = risk * smooth(2.1, .3, eta) * smooth(.08, .55, ahead)
  if (local > 0) plan.left = Math.max(plan.left, prepare)
  else plan.right = Math.max(plan.right, prepare)
  const interest = risk * smooth(.06, .48, ahead)
  if (interest > plan.interest) {
    plan.interest = interest
    plan.focus = other.id
    plan.eta = eta
  }
  // Only alter future steps. The hard foot and body checks still run at
  // every contact, including when someone's plans change after this scan.
  if (w.companion || w.peer || other.station || other === w.avoiding) return
  if (crossing) {
    if (yieldWay || other.companion || other.action) plan.pace = Math.min(plan.pace, 1 - .59 * Math.sqrt(risk))
  } else if (oncoming) {
    plan.offset -= Math.sign(side) * risk * .27
    plan.pace = Math.min(plan.pace, 1 - .14 * risk)
  } else if (w.speed > other.speed + .08 || other.action) {
    plan.pace = Math.min(plan.pace, 1 - .28 * risk)
  }
}
