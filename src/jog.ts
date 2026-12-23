import { Vector3 } from 'three'
import type { Walker } from './crowd'
import { clamp, drift, mix, seededRandom } from './identity'
import { horizon, interval } from './traffic'

// Sample diagonal routes across the crosswalk. Prefer an open entrance
// and a change of direction when the previous trip fades from view.
export function nextRoute(w: Walker, others: Walker[], end: number) {
  const random = seededRandom(w.p.seed ^ Math.imul(w.trips + 1, 0x65bc73))
  let best = Infinity, selected = { dir: 1, lane: -2 }
  for (const dir of [-1, 1]) {
    for (const side of [-1, 1]) {
      // Enter between the opposing lanes when approaching against traffic.
      const lane = side * (side === dir ? 2.08 + .68 * random() : 1.48 + .29 * random())
      const start = new Vector3(-dir * end, 0, lane)
      let score = random() + (dir === w.dir ? .44 : 0)
      for (const o of others) {
        if (o === w) continue
        const pos = o.center.pos
        score += 10 * Math.max(0, 2.6 - start.distanceTo(pos))
        // A queue just past the entrance leaves little room to weave.
        // Prefer a different corner over joining it at jogging speed.
        const ahead = (pos.x - start.x) * dir
        if (ahead >= 0 && ahead < 5.8 && Math.abs(pos.z - lane) < 1.45)
          score += o.action || o.speed < .3 ? .88 : .16
      }
      if (score < best) {
        best = score
        selected = { dir, lane }
      }
    }
  }
  return selected
}

export function jogSteer(change: number, last: number, stride: number) {
  const limit = Math.min(.305, stride * .55)
  return clamp(clamp(.38 * change + .25 * last, last - .16, last + .16), -limit, limit)
}

// At each touchdown compare sweeping around a person with easing off and
// passing behind them. Use the crowd's cached forecast, then let the normal
// continuous foot and body reservations decide whether the first step fits.
export function jogCourse(w: Walker, nearby: Walker[], previousTarget: number) {
  const { now, p, lane, dir } = w
  const low = -2.89, high = 2.89
  const exit = -Math.sign(lane) * (Math.sign(lane) === dir ? 1.63 : 2.53 + .3 * drift(w.trips, p.seed + 38))
  const ideal = (d: number) => mix(lane, exit, clamp((d + 8) / 16))
  const preferred = ideal(now.d + 2.5)
  const speed = p.step * p.cadence / 60
  const duration = now.duration
  let cost = Infinity, target = preferred, pace = 1
  const segments = horizon / interval
  const path = Array.from({ length: segments + 1 }, () => new Vector3())
  const aims = [
    preferred, previousTarget, now.off, low, high, preferred - .52, preferred + .52,
    preferred - 1, preferred + 1, now.off - .85, now.off + .85, now.off - .32, now.off + .32,
  ]
  for (const scale of [1, .84, .64, .42, .23]) {
    for (const aim of aims) {
      if (aim < low || aim > high) continue
      const change = aim - now.off
      let score = 2.6 * (1 - scale) ** 2 + .22 * (aim - preferred) ** 2 +
        .038 * (aim - previousTarget) ** 2 + .018 * change ** 2
      if (score >= cost) continue
      // Integrate the same lateral acceleration limit used by the
      // final footstep. A wide destination cannot imply a sudden sidestep.
      let lateral = now.off - w.prev.off, off = now.off, d = now.d, sample = 1
      path[0].copy(now.pos)
      for (let start = 0; sample <= segments; start += duration) {
        const length = speed * duration * scale
        lateral = jogSteer(aim - off, lateral, length)
        const forward = Math.sqrt(Math.max(0, length * length - lateral * lateral))
        while (sample <= segments && sample * interval <= start + duration) {
          const u = (sample * interval - start) / duration
          path[sample].set(dir * (d + forward * u), 0, off + lateral * u)
          sample++
        }
        off += lateral
        d += forward
      }
      for (const other of nearby) {
        const positions = other.forecast.path
        let x = path[0].x - positions[0].x, z = path[0].z - positions[0].z
        // Score the closest approach within each interval. Two walkers
        // can cross in between forecast samples without sharing a waypoint.
        for (let i = 1; i <= segments && score < cost; i++) {
          const nx = path[i].x - positions[i].x, nz = path[i].z - positions[i].z
          const dx = nx - x, dz = nz - z
          const u = clamp(-(x * dx + z * dz) / (dx * dx + dz * dz + 1e-12))
          const gap = Math.hypot(x + dx * u, z + dz * u) - other.clearance - w.clearance
          const risk = 4 * Math.max(0, .35 - gap) ** 2 + 40 * Math.max(0, .18 - gap) ** 2
          score += (.79 - .31 * i * interval) * risk
          x = nx
          z = nz
        }
        if (score >= cost) break
      }
      if (score < cost) {
        cost = score
        target = aim
        pace = scale
      }
    }
  }
  return { target, pace, low, high, yielding: false }
}

// The footfall clock keeps the opposite arm in phase. Give each arm a
// separate, smoothly varying set of ranges. Slow shifts in carriage span
// several strides, while the forearm lags a little differently on each beat.
export function jogArm(w: Walker, side: number, wave: number, tuck: number) {
  const step = w.count + w.phase
  const seed = w.p.seed + side * 313
  const vary = (channel: number, rate: number) => drift(step * rate + 1.37, seed + channel)
  const carriage = vary(1, .19)
  const reach = vary(2, .32)
  const ease = vary(3, .14)
  const open = 1 - tuck
  const balance = clamp(-side * w.bank * 7) * open
  const phase = wave - .22 - .18 * vary(4, .37)
  const pump = side * Math.cos(phase)
  const lag = .19 + .12 * vary(5, .29)
  const wrist = side * Math.cos(phase - lag)
  const swing = (.36 + .115 * reach + .05 * ease) * (1 - .56 * tuck)
  const back = .305 + swing * pump + .115 * tuck - .065 * carriage * open
  const flex = 1.49 + .19 * carriage + .09 * vary(6, .43) - .115 * wrist
  // Open the outside elbow for balance. Keep the inside arm compact
  // when a passing shoulder takes up that space.
  return {
    back,
    fore: back - flex + swing * (wrist - pump),
    flare: .035 + open * (.105 + .066 * vary(7, .22)) + .072 * balance,
    inward: .23 - .175 * wrist + .1 * vary(8, .24) - .11 * balance,
    palm: .17 * ease + .075 * vary(9, .49),
    // Keep a loose fist through the arm swing, easing the grip on each return.
    curl: 1.02 - .17 * ease + .08 * vary(10, .31) - .055 * wrist,
    rise: .009 * carriage + .006 * balance,
    draw: -.012 * pump + .006 * reach,
  }
}
