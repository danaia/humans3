import { Vector3 as V } from 'three'
import { identity, clamp, drift, mix, noise, smooth, type Person } from './identity'
import { Motion } from './motion'

const { sin, cos, PI: pi } = Math
const forward = (yaw: number) => new V(sin(yaw), 0, cos(yaw))
const across = (yaw: number) => new V(cos(yaw), 0, -sin(yaw))
const wrap = (d: number, l: number) => d - l * Math.floor(d / l + 0.5)
const delta = (a: number, b: number) => wrap(b - a, 2 * pi)
const edge = 3.5

// Route distance is measured along the centre line. The pavement at each end
// leaves space for a rounded return so a followed walker never has to respawn.
function route(d: number, r: number, dir: number, off: number) {
  const half = 2 * edge + pi * r
  const laps = Math.floor(d / half)
  const u = d - laps * half
  const sign = laps % 2 === 0 ? 1 : -1
  const arc = Math.max(0, (u - 2 * edge) / r)
  const x = Math.min(edge, u - edge) + (r + off) * sin(arc)
  const z = (r + off) * cos(arc)
  return { pos: new V(sign * x, 0, dir * sign * z), yaw: pi / 2 + dir * (arc + pi * laps) }
}

// Convert between centre-line distance and actual travel along a parallel
// route. This prevents a speed jump where an overtaking path exits a turn.
function remapDistance(d: number, from: number, to: number) {
  const half = 2 * edge + pi * from
  const n = Math.floor(d / half)
  return d + (to - from) * (pi * n + Math.max(0, d - n * half - 2 * edge) / from)
}

type Step = {
  d: number
  off: number
  move: number
  duration: number
  side: number
  pos: V
  yaw: number
  velocity: V
  yawRate: number
  steer: number
  print: V
  angle: number
}

const gaitKeys = [
  'cadence',
  'step',
  'width',
  'shift',
  'twist',
  'swing',
  'flex',
  'lean',
  'lift',
  'rise',
  'support',
] as const

// Starting distance along a straight, which side of the crossing, outer route.
const starts = [
  [0.64, 0, 1],
  [-1.86, 0, 1],
  [-2.87, 1, 0],
  [1.43, 1, 0],
  [2.27, 1, 1],
  [-1.62, 1, 1],
  [2.59, 0, 0],
  [-2, 0, 0],
  [3.46, 0, 1],
  [-4.34, 0, 1],
  [-4.17, 1, 1],
  [0.23, 1, 1],
  [6.6, 0, 1],
  [5.16, 1, 1],
  [-0.6, 1, 0],
  [3.92, 1, 0],
  [0.19, 0, 0],
  [-4.1, 0, 0],
]

export const actions = { look: 'Stop and look', watch: 'Check watch', pickup: 'Pick up wallet' }
export type Action = keyof typeof actions

// Hermite paths share a velocity at each contact. Prediction and playback
// must use the same path, including the time spent stationary at its end.
function pathAt(a: Step, b: Step, t: number) {
  const u = clamp(t)
  const start = u * (1 - u) ** 2 * a.duration
  const end = (u - 1) * u * u * a.duration
  const h = smooth(0, 1, u)
  const pos = a.pos.clone().lerp(b.pos, h).addScaledVector(a.velocity, start).addScaledVector(b.velocity, end)
  return { pos, yaw: mix(a.yaw, b.yaw, h) + a.yawRate * start + b.yawRate * end }
}

export class Walker {
  readonly original: number
  readonly motion: Motion
  target: Person
  private changing = false
  setGait(style: number) {
    this.target = identity(this.p.seed, this.p.face, style, this.p.outfit)
    this.changing = true
  }
  adjust(key: 'cadence' | 'step', value: number) {
    this.target[key] = value
    this.changing = true
  }
  readonly radius: number
  readonly dir: number
  readonly clearance: number
  prev: Step
  now: Step
  next: Step
  phase: number
  time = 0
  count = 0
  automatic = true
  action: Action | null = null
  actionTime = -1
  private pending: Action | null = null
  private nextEvent: number
  private passing = 0
  private scanAt = 0
  private lookGoal = 0
  private closeGoal = 0
  gaze = 0
  caution = 0
  peer: Walker | null = null
  private until = 0
  constructor(
    readonly p: Person,
    readonly id: number,
  ) {
    this.original = p.style
    this.motion = new Motion(p)
    this.target = { ...p }
    const [x, back, outer] = starts[id]
    this.radius = outer ? 2.29 : 0.51
    this.dir = outer ? 1 : -1
    this.clearance = 0.394 + (p.shoulder - 0.18) * 0.55 + (p.bag ? 0.015 : 0)
    this.phase = id === 0 ? 0.022 : p.phase
    const off = 0.12 + 0.47 * p.phase
    const r = this.radius + off
    const start = back * (2 * edge + pi * r) + edge + (back ? -x : x)
    const stride = p.step * (Math.abs(x) > edge - 0.45 ? (r < 1.6 ? 0.63 : 0.86) : 1)
    const d = (n: number) => remapDistance(start + (n - this.phase) * stride, r, this.radius)
    const side = id % 2 === 0 ? -1 : 1
    this.prev = this.plan(d(-1), off, stride / p.step, -side, -1)
    this.now = this.plan(d(0), off, stride / p.step, side, 0, this.prev)
    this.next = this.plan(d(1), off, stride / p.step, -side, 1, this.now)
    this.nextEvent = id === 1 ? 1.3 : 4 + id * 1.74 + 5 * p.phase
  }
  private plan(d: number, off: number, move: number, side: number, n: number, from?: Step): Step {
    const p = this.p
    const path = route(d, this.radius, this.dir, off)
    const width = mix(0.245, p.width, move) + 0.013 * move * noise(n * 0.74, p.seed + 1)
    const lead = p.step * move * (0.503 + 0.012 * noise(n, p.seed))
    const arc = this.radius + off
    const ahead = remapDistance(remapDistance(d, this.radius, arc) + lead, arc, this.radius)
    const print = route(ahead, this.radius, this.dir, off)
    // Turn into a lane change. Lead with the outside foot, then close
    // the trailing foot instead of crossing the ankles during a sidestep.
    const sideTravel = from ? -this.dir * (off - from.off) : 0
    const steer =
      from && move > 0
        ? mix(from.steer, clamp(Math.atan2(sideTravel, Math.max(0.19, lead * 1.85)), -0.58, 0.58), 0.69)
        : 0
    const angle = print.yaw + steer + side * (p.out + 0.025 * move * noise(n, p.seed + 2))
    print.pos.addScaledVector(across(print.yaw), width * 0.5 * side)
    if (from && move > 0) {
      const normal = across((from.angle + angle) * 0.5)
      const sep = side * print.pos.clone().sub(from.print).dot(normal)
      const min = mix(0.135, 0.066, smooth(0.17, 0.49, lead * 2))
      if (sep < min) print.pos.addScaledVector(normal, side * (min - sep))
    }
    const duration =
      (60 / p.cadence) * (1 + 0.038 * drift(0.42 * n, p.seed + 3) + side * (p.asym * 0.28 + p.favor))
    // Store a shared tangent at each footfall. The next step can then change
    // length or direction without changing the velocity at this contact.
    const velocity = new V()
    let yawRate = 0
    if (from && move > 0 && !this.action) {
      const speed = path.pos.distanceTo(from.pos) / from.duration
      const lateral = (-this.dir * (off - from.off)) / from.duration
      velocity.copy(forward(path.yaw)).multiplyScalar(Math.sqrt(Math.max(0, speed ** 2 - lateral ** 2)))
      velocity.addScaledVector(across(path.yaw), lateral * 0.72)
      const heading = (s: number) => route(s, this.radius, this.dir, off).yaw
      yawRate = (delta(heading(d - 0.3), heading(d + 0.3)) * (d - from.d)) / (0.6 * from.duration)
    }
    return {
      ...path,
      yaw: path.yaw + steer,
      steer,
      velocity,
      yawRate,
      d,
      off,
      move,
      side,
      print: print.pos,
      angle,
      duration,
    }
  }
  get center() {
    return pathAt(this.now, this.next, this.phase)
  }
  get speed() {
    return this.now.pos.distanceTo(this.next.pos) / this.now.duration
  }
  get offset() {
    return mix(this.now.off, this.next.off, this.phase)
  }
  get duration() {
    return (
      (this.action === 'pickup' ? 3.54 : this.action === 'watch' ? 2.15 : 2.65) *
      (1.1 - 0.19 * this.p.agility)
    )
  }
  get status() {
    if (this.action) return this.actionTime < 0 ? 'Slowing down' : actions[this.action]
    if (this.peer) return 'Close pass'
    if (this.speed < 0.15) return 'Yielding'
    if (this.passing > 0.55) return 'Passing'
    return 'Walking'
  }
  request(action: Action) {
    this.endPass()
    if (this.actionTime >= 0) this.pending = action
    else this.action = action
    this.nextEvent = this.time + 29 + this.p.phase * 31
  }
  private endPass() {
    if (this.peer?.peer === this) this.peer.peer = null
    this.peer = null
  }
  meet(other: Walker) {
    this.peer = other
    this.until = this.time + 7
  }

  // Signed arc distance on the same reference curve, even on the return bends.
  gap(other: Walker) {
    const r = this.radius + this.offset
    const half = 2 * edge + pi * r
    const at = (w: Walker) =>
      mix(remapDistance(w.now.d, w.radius, r), remapDistance(w.next.d, w.radius, r), w.phase)
    const there = other.dir === this.dir ? at(other) : half + 2 * edge - at(other)
    return wrap(there - at(this), 2 * half)
  }

  private notice(others: Walker[]) {
    const { pos, yaw } = this.center
    const ahead = forward(yaw)
    const lateral = across(yaw)
    let best = 0
    this.lookGoal = this.closeGoal = 0
    if (this.peer && (this.time > this.until || this.gap(this.peer) < -1.05)) this.endPass()
    for (const other of others) {
      if (other === this || pos.distanceToSquared(other.now.pos) > 24) continue
      const target = other.center
      const relative = target.pos.sub(pos)
      const aheadBy = relative.dot(ahead)
      const side = relative.dot(lateral)
      if (aheadBy < -0.75 || Math.abs(side) > 2.75) continue
      // Time and distance of closest approach at current velocities.
      const v = forward(target.yaw).multiplyScalar(other.speed).addScaledVector(ahead, -this.speed)
      const eta = clamp(-relative.dot(v) / (v.lengthSq() + 0.001), 0, 1.35)
      const range = relative.length()
      const miss = relative.addScaledVector(v, eta).length()
      const urgency = smooth(1.62, 0.67, miss) * smooth(1.35, 0, eta)
      const interest =
        (other === this.peer ? 1 : urgency + this.p.attention * 0.26) * smooth(3.6, 0.75, range)
      if (interest > best) {
        best = interest
        this.lookGoal = clamp(Math.atan2(side, Math.max(0.35, aheadBy)), -0.85, 0.85) * interest
      }
      const turn = (other === this.peer ? 1 : urgency) * smooth(2.05, 0.85, range)
      if (turn > Math.abs(this.closeGoal)) this.closeGoal = (side < 0 ? -1 : 1) * turn
    }
  }

  // Reserve each new step against the other pedestrians' committed motion.
  // After their last known contact assume they may stay put indefinitely.
  // Check the closest point along each relative segment, not just its ends.
  private clear(next: Step, nearby: Walker[]) {
    const plant = next.print.clone().addScaledVector(forward(next.angle), 0.066 * this.p.foot)
    const path = Array.from({ length: 7 }, (_, i) => pathAt(this.now, next, i / 6).pos)
    const duration = this.now.duration
    for (const other of nearby) {
      // A long stride can put the shoe well outside the torso cylinder.
      // Reserve the other person's next sole as well as their support foot.
      for (const step of [other.now, other.next]) {
        const mid = step.print.clone().addScaledVector(forward(step.angle), 0.066 * other.p.foot)
        if (plant.distanceToSquared(mid) < (0.157 * (this.p.foot + other.p.foot)) ** 2) return false
      }
      const padding = this.action === 'pickup' || other.action === 'pickup' ? 0.13 : 0
      const clearance = this.clearance + other.clearance + 0.025 + padding
      let prev = path[0].clone().sub(other.center.pos)
      // A new reach can expand someone's reserved space during a step.
      // Always permit an escape that only increases the current separation.
      const limit = Math.min(clearance ** 2, prev.lengthSq() - 1e-8)
      for (let i = 1; i < path.length; i++) {
        const t = other.phase + (duration * i) / (6 * other.now.duration)
        const relative = path[i].clone().sub(pathAt(other.now, other.next, t).pos)
        const change = relative.clone().sub(prev)
        const u = clamp(-prev.dot(change) / (change.lengthSq() + 1e-12))
        if (prev.addScaledVector(change, u).lengthSq() < limit) return false
        prev = relative
      }
    }
    return true
  }
  private advance(others: Walker[]) {
    this.prev = this.now
    this.now = this.next
    const { now, p } = this
    ++this.count
    const nearby = others.filter((o) => o !== this && o.now.pos.distanceToSquared(now.pos) < 16)
    let target = clamp(0.23 + 0.23 * drift(this.count * 0.17, p.seed + 15) + 0.21 * (p.phase - 0.5), 0, 0.58)
    let pace = 1
    let pass = 0
    for (const o of nearby) {
      const gap = this.gap(o)
      if (o.dir !== this.dir) {
        if (gap < -0.85 || gap > 3.7) continue
        const width = (this.radius + now.off - o.radius - o.offset) * this.dir
        if (width < 1.28) {
          const risk = smooth(3.7, 1.25, gap) * smooth(1.28, 0.78, width)
          target += this.dir * risk * 0.38
          pace = Math.min(pace, 1 - risk * (0.45 - 0.2 * p.agility))
        }
        continue
      }
      const inside = o.next.off < 0.4 || (o.next.off < 0.55 && now.off > o.offset)
      if (gap > -1.28 && gap < 0 && this.passing > 0.55 && inside) pass = 1
      if (gap <= 0 || gap > 3.1) continue
      const approaching = o.speed + 0.07 < (p.step * p.cadence) / 60 || o.action || gap < 1.6
      if (approaching) {
        const amount = smooth(2.9 - 0.58 * p.patience, 1.22, gap)
        if (inside) pass = Math.max(pass, amount)
        else target *= 1 - amount
      }
      if (Math.abs(o.offset - now.off) < 0.65) {
        const space = gap - (0.915 + p.patience * 0.15)
        pace = Math.min(pace, clamp((space + o.speed * now.duration * 0.81) / p.step))
      }
    }
    this.passing = mix(this.passing, pass, pass > 0 ? 0.91 : 0.52)
    target = mix(target, 0.85, this.passing)
    if (this.peer) {
      // A shared line of travel prompts a late sidestep. Commit early enough
      // for the outside foot to land before the two shoulders pass.
      const gap = this.gap(this.peer)
      const closing = p.step + this.peer.speed * now.duration
      const yieldNow = smooth(1.64 + closing, 0.44 + closing, gap)
      const median = 1.72 - this.radius
      target = mix(median, this.dir > 0 ? 0.01 : 0.84, yieldNow)
      pace = Math.min(pace, 1 - yieldNow * (0.22 + 0.24 * p.patience))
    } else target = clamp(target, 0, 0.85)
    const stopping = !!this.action
    if (stopping) {
      target = now.off
      pace = now.move > 0.56 ? Math.min(0.46, pace) : 0
    }
    const bend = Math.abs(
      delta(now.yaw - now.steer, route(now.d + p.step, this.radius, this.dir, now.off).yaw),
    )
    const move = Math.min(1 / (1 + 0.43 * bend), pace, now.move + 0.34 + 0.15 * p.agility)
    const stride =
      p.step * (1 + 0.043 * drift(this.count * 0.38, p.seed + 4) + now.side * (p.asym * 0.2 + p.favor * 0.62))
    const shift = (0.13 + 0.09 * p.agility) * (this.peer ? 1.65 : 1)
    // Filter small course reversals without delaying an imminent encounter.
    const intent = target - now.off
    const lateral = clamp(
      this.peer || stopping ? intent : 0.67 * intent + 0.22 * (now.off - this.prev.off),
      -shift,
      shift,
    )
    const stepSide = (offset: number) => {
      const closing = now.side * this.dir * offset < 0
      if (!closing) return offset
      const planted = now.print.clone().sub(now.pos)
      const room = 0.078 + Math.max(0, now.side * planted.dot(across(now.yaw - now.steer)))
      return clamp(offset, -room, room)
    }
    const candidate = (amount: number, offset: number) => {
      offset = stepSide(offset)
      const off = now.off + offset
      const r = this.radius + (off + now.off) * 0.5
      let distance = Math.sqrt(Math.max(0, (amount * stride) ** 2 - offset ** 2))
      const reach = p.legs * (0.411 - 0.048 * bend)
      let d = now.d
      for (let i = 0; i < 4; i++) {
        d = remapDistance(remapDistance(now.d, this.radius, r) + distance, r, this.radius)
        const excess = route(d, this.radius, this.dir, off).pos.distanceTo(now.print) - reach
        if (excess <= 0.001) break
        distance = Math.max(0, distance - excess)
      }
      const power = Math.min(amount, Math.hypot(distance, offset) / stride)
      return this.plan(d, off, power, -now.side, this.count, now)
    }
    // Prefer the planned route, then try shorter steps or a free side.
    const options = [
      [move, lateral],
      [move * 0.69, lateral],
      [move, 0],
      [move * 0.53, 0],
      [move * 0.24, 0],
    ]
    if (!stopping) {
      for (const off of [0, 0.85].sort((a, b) => Math.abs(a - target) - Math.abs(b - target))) {
        const step = clamp(off - now.off, -shift, shift)
        if (Math.abs(step) > 0.035 && (now.off - this.prev.off) * step >= -0.01)
          options.push([Math.abs(step) / stride, step])
      }
    }
    for (const [amount, side] of options) {
      if (amount < 0.06 || (move < 0.06 && now.side * this.dir * side < 0)) continue
      const proposed = candidate(amount, clamp(side, -stride * amount, stride * amount))
      if (proposed.move > 0.04 && this.clear(proposed, nearby)) {
        this.next = proposed
        return
      }
    }
    now.velocity.set(0, 0, 0)
    now.yawRate = 0
    this.next = this.plan(now.d, now.off, 0, -now.side, this.count)
    if (stopping && now.move === 0 && this.prev.move === 0) {
      this.phase = 0
      this.actionTime = 0
    }
  }

  tick(dt: number, others: Walker[]) {
    this.time += dt
    if (this.changing) {
      const blend = 1 - Math.exp(-dt * 3.25)
      this.changing = false
      for (const key of gaitKeys) {
        const gap = this.target[key] - this.p[key]
        if (Math.abs(gap) < 0.00001) this.p[key] = this.target[key]
        else {
          this.p[key] += gap * blend
          this.changing = true
        }
      }
      this.motion.blend(this.target.style, this.changing ? blend : 1)
    }
    if (this.time >= this.scanAt) {
      this.notice(others)
      this.scanAt = this.time + 0.11 - 0.057 * this.p.attention
    }
    this.gaze = mix(this.gaze, this.lookGoal, 1 - Math.exp(-dt * 6))
    this.caution = mix(this.caution, this.closeGoal, 1 - Math.exp(-dt * 6.5))
    if (this.automatic && !this.action && !this.peer && this.time >= this.nextEvent) {
      const choice = noise(this.count, this.p.seed + 326)
      const droppedObject = (this.id === 1 && this.time < 3) || choice > 0.93
      const rush = 0.65 * (1 - this.p.patience) - 0.35 * this.p.attention
      const event = droppedObject ? 'pickup' : choice + rush > 0.22 ? 'watch' : 'look'
      const busy = others.some(
        (o) => o.action && (event === o.action || o.now.pos.distanceToSquared(this.now.pos) < 5),
      )
      if (busy) this.nextEvent = this.time + 4 + 6 * this.p.phase
      else this.request(event)
    }
    if (this.actionTime >= 0) {
      this.actionTime += dt
      if (this.actionTime < this.duration) return
      this.actionTime = -1
      this.action = this.pending
      this.pending = null
      this.phase = 0
      this.advance(others)
      return
    }
    this.phase += dt / this.now.duration
    if (this.phase >= 1) {
      this.phase = ((this.phase - 1) * this.now.duration) / this.next.duration
      this.advance(others)
    }
  }
}

// Find an oncoming pair with time to react, preferring a followed pedestrian.
export function closePass(crowd: Walker[], follow: number) {
  let best = Infinity
  let pair: Walker[] = []
  for (const a of crowd)
    for (const b of crowd) {
      if (a.dir === b.dir || a.action || b.action || a.peer || b.peer) continue
      const gap = a.gap(b)
      if (gap < 2.8 || gap > 9 || b.gap(a) < 2.4) continue
      const p = a.center,
        q = b.center
      const alignment = 1 + cos(p.yaw - q.yaw)
      const score =
        Math.abs(gap - 5.4) +
        alignment * 4 +
        Math.abs(p.pos.x + q.pos.x) * 0.4 +
        (a.id === follow ? -3.5 : 0) -
        p.pos.z * 0.19 +
        (a.speed * b.speed < 0.49 ? 4 : 0) +
        a.dir * (a.offset - b.offset)
      if (score < best) {
        best = score
        pair = [a, b]
      }
    }
  const [a, b] = pair
  if (a && b) {
    a.meet(b)
    b.meet(a)
  }
  return a ?? crowd.find((w) => w.peer)
}
