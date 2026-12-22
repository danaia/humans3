import { Vector3 as V } from 'three'
import { cast, identity, clamp, drift, mix, noise, smooth, type Person } from './identity'
import { Motion } from './motion'
import { Attention, type Passer } from './attention'
import { conversation } from './conversation'

const { sin, cos, PI: pi } = Math
const forward = (yaw: number) => new V(sin(yaw), 0, cos(yaw))
const across = (yaw: number) => new V(cos(yaw), 0, -sin(yaw))
const wrap = (d: number, l: number) => d - l * Math.floor(d / l + 0.5)
const delta = (a: number, b: number) => wrap(b - a, 2 * pi)
const edge = 3.5
// The first braking step leaves a fraction of its velocity for the
// settling step. Use the same proportions when predicting a pickup.
const brakeStride = (p: Person) => 0.58 + 0.06 * p.agility
const brakeSpeed = 0.54
const settleDistance = 0.43
const finalLead = brakeSpeed * settleDistance
const innerLane = { low: -0.06, high: 1.19 }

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

// Sidewalk observers share the same rig and personal space as the walkers.
// The seated reader rests on the low shop step in street.ts.
const sidewalk = [
  { x: -6.12, z: -2.41, yaw: 1.83, seated: false },
  { x: 6.98, z: -0.9, yaw: -1.92, seated: false },
  { x: -6.57, z: -8.46, yaw: 0.19, seated: true },
]
export function population(seed: number) {
  const people = cast(seed)
  const readers = [4, 2, 7].map((face, i) => identity(seed * 176747 + 13463 * i, face, 1, people.length + i))
  const crowd = [...people, ...readers].map((p, i) => new Walker(p, i))
  const speaker = new Walker(identity(8111 * seed, 4, 0, 21), crowd.length, 1)
  const friend = new Walker(identity(5639 * seed, 1, 1, 22), crowd.length + 1, -1)
  speaker.join(friend)
  friend.join(speaker)
  return [...crowd, speaker, friend]
}

export const handStyles = ['Natural', 'Free swing', 'One pocket', 'Both pockets', 'Hand to chest'] as const
export type HandStyle = (typeof handStyles)[number]
export const actions = {
  phone: 'Check phone',
  look: 'Stop and look',
  pickup: 'Pick up phone',
}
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
  readonly station: (typeof sidewalk)[number] | undefined
  handStyle: HandStyle = 'Natural'
  strap = 0
  pocket = 0
  leftPocket = 0
  chestHand = 0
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
  private settled = 0
  readonly carry = new V()
  carryYaw = 0
  private pace = 0
  momentum = 0
  get acceleration() {
    return this.pace - this.momentum
  }
  private passing: Walker | null = null
  private passSide = 0
  private steppingOut = 0
  private scanAt = 0
  readonly attention: Attention
  private obstruction = 0
  private closeGoal = 0
  private shoulderTurn = 0
  get gaze() {
    return this.attention.yaw
  }
  caution = 0
  // Keep separate clearances for the two arms. A person can be threading
  // a gap with someone close on each side, even while looking at just one.
  readonly tuck = [0, 0]
  readonly armTuck = [0, 0]
  private armGoal = [0, 0]
  peer: Walker | null = null
  companion: Walker | null = null
  dialogue: ReturnType<typeof conversation> | null = null
  join(friend: Walker) {
    this.companion = friend
    this.dialogue = conversation(this.time, this.pairSide, this.p.seed + friend.p.seed)
  }
  private until = 0
  constructor(
    readonly p: Person,
    readonly id: number,
    readonly pairSide = 0,
  ) {
    if (pairSide) p.cadence = (pairSide > 0 ? 111 : 104) + 4 * (p.phase - 0.5)
    this.original = p.style
    this.motion = new Motion(p)
    this.attention = new Attention(p)
    this.target = { ...p }
    this.station = sidewalk[id - starts.length]
    const [x, back, outer] = starts[id] ?? [0, 0, 1]
    this.radius = pairSide ? 5.3 : outer ? 2.29 : 0.51
    this.dir = outer ? 1 : -1
    this.clearance = Math.max(
      0.301,
      0.312 + (p.shoulder - 0.18) * 0.72 + 0.014 * p.mass + (p.bag ? 0.014 : 0),
    )
    this.updateHands(1)
    if (this.station) {
      const { x, z } = this.station
      const r = Math.hypot(x - Math.sign(x) * edge, z)
      const angle = Math.atan2(x - Math.sign(x) * edge, z)
      const d = angle >= 0 ? 2 * edge + angle * this.radius : angle * this.radius
      this.phase = 0
      this.nextEvent = Infinity
      this.prev = this.plan(d, r - this.radius, 0, -1, -1)
      this.now = this.plan(d, r - this.radius, 0, 1, 0)
      this.next = this.plan(d, r - this.radius, 0, -1, 1)
      return
    }
    this.phase = id === 0 ? 0.022 : p.phase
    if (pairSide) {
      if (pairSide < 0) this.phase = (this.phase + 0.42) % 1
      this.nextEvent = Infinity
      const t = -this.phase * this.stepTime(1, 0)
      this.prev = this.pairedStep(t - this.stepTime(-1, -1), -1, -1)
      this.now = this.pairedStep(t, 1, 0, this.prev)
      this.next = this.pairedStep(t + this.now.duration, -1, 1, this.now)
      this.pace = this.momentum = this.next.move
      return
    }
    const off = 0.12 + 0.47 * p.phase
    const r = this.radius + off
    const start = back * (2 * edge + pi * r) + edge + (back ? -x : x)
    const stride = p.step * (Math.abs(x) > edge - 0.45 ? (r < 1.6 ? 0.63 : 0.86) : 1)
    const d = (n: number) => remapDistance(start + (n - this.phase) * stride, r, this.radius)
    const side = id % 2 === 0 ? -1 : 1
    this.prev = this.plan(d(-1), off, stride / p.step, -side, -1)
    this.now = this.plan(d(0), off, stride / p.step, side, 0, this.prev)
    this.next = this.plan(d(1), off, stride / p.step, -side, 1, this.now)
    this.pace = this.momentum = this.next.move
    this.nextEvent = id === 1 ? 1.3 : 4 + id * 1.74 + 5 * p.phase
  }
  private stepTime(side: number, n: number) {
    const p = this.p
    return (60 / p.cadence) * (1 + 0.038 * drift(0.42 * n, p.seed + 3) + side * (p.asym * 0.28 + p.favor))
  }

  // Sample the same path clock at each person's own landing times. The
  // outside foot covers a longer arc without dragging either planted shoe.
  private pairedStep(t: number, side: number, n: number, from?: Step) {
    const d = 4.76 + 1.1 * t + 0.105 * sin(0.57 * t) + 0.078 * sin(1.13 * t + this.p.phase * 6 + this.pairSide)
    const off = this.pairSide * 0.49 + 0.063 * drift(0.53 * t, this.p.seed + 44)
    const distance = from ? route(d, this.radius, this.dir, off).pos.distanceTo(from.pos) : 1.13 * 60 / this.p.cadence
    return this.plan(d, off, distance / this.p.step, side, n, from)
  }

  private plan(d: number, off: number, move: number, side: number, n: number, from?: Step): Step {
    const p = this.p
    const path = route(d, this.radius, this.dir, off)
    if (this.station) path.yaw = this.station.yaw
    const restWidth = 0.165 + 0.062 * p.patience + 0.048 * (p.size - 0.8)
    // The braking foot lands near its final stagger. Let the hips catch up
    // to it instead of shuffling that foot backwards once the body stops.
    const swing = this.action ? 0 : move
    const width = mix(restWidth, p.width, swing) + 0.013 * swing * noise(n * 0.74, p.seed + 1)
    const lead = p.step * move * (this.action ? finalLead : 0.503 + 0.012 * noise(n, p.seed))
    const arc = this.radius + off
    const ahead = remapDistance(remapDistance(d, this.radius, arc) + lead, arc, this.radius)
    const print = route(ahead, this.radius, this.dir, off)
    if (this.station) {
      print.yaw = path.yaw
      if (this.station.seated) print.pos.addScaledVector(forward(path.yaw), p.thigh * 0.98)
    }
    // Turn into a lane change. Lead with the outside foot, then close
    // the trailing foot instead of crossing the ankles during a sidestep.
    const sideTravel = from ? -this.dir * (off - from.off) : 0
    const steer =
      from && move > 0
        ? mix(from.steer, clamp(Math.atan2(sideTravel, Math.max(0.24, p.step * move)), -0.4, 0.4), 0.56)
        : 0
    const angle = print.yaw + steer + side * (p.out + 0.025 * move * noise(n, p.seed + 2))
    print.pos.addScaledVector(across(print.yaw), width * 0.5 * side)
    const stagger = (p.phase < 0.5 ? 1 : -1) * (0.027 + 0.065 * (1 - p.patience))
    print.pos.addScaledVector(forward(print.yaw), side * stagger * (1 - swing) ** 2)
    if (from && move > 0) {
      const normal = across((from.angle + angle) * 0.5)
      const sep = side * print.pos.clone().sub(from.print).dot(normal)
      const min = mix(0.135, 0.066, smooth(0.17, 0.49, p.step * move))
      if (sep < min) print.pos.addScaledVector(normal, side * (min - sep))
    }
    const duration = this.stepTime(side, n)
    // Store a shared tangent at each footfall. The next step can then change
    // length or direction without changing the velocity at this contact.
    const velocity = new V()
    let yawRate = 0
    if (from && move > 0) {
      const speed = path.pos.distanceTo(from.pos) / from.duration
      const lateral = (-this.dir * (off - from.off)) / from.duration
      velocity.copy(forward(path.yaw)).multiplyScalar(Math.sqrt(Math.max(0, speed ** 2 - lateral ** 2)))
      velocity.addScaledVector(across(path.yaw), lateral * 0.72)
      const heading = (s: number) => route(s, this.radius, this.dir, off).yaw
      yawRate = (delta(heading(d - 0.3), heading(d + 0.3)) * (d - from.d)) / (0.6 * from.duration)
      if (this.action) {
        velocity.multiplyScalar(brakeSpeed)
        yawRate *= brakeSpeed
      }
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
      (this.action === 'phone' ? 4.6 + this.p.patience * 1.8 : this.action === 'pickup' ? 3.54 : 2.65) *
      (1.1 - 0.19 * this.p.agility)
    )
  }
  get status() {
    if (this.companion) return this.dialogue && this.dialogue.speaking > 0.1 ? 'Talking' : 'Listening'
    if (this.station) return this.station.seated ? 'Seated' : 'Standing'
    if (this.action) return this.actionTime < 0 ? 'Slowing down' : actions[this.action]
    if (this.peer) return 'Close pass'
    if (this.speed < 0.15) return 'Yielding'
    if (this.passing) return 'Passing'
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

  // Follow the accepted step, then look through the next bend or lane
  // change. Sampling the route is read-only: never plan a speculative step.
  private preview(pos: V, yaw: number) {
    if (this.station || !this.next.move) return 0
    const { now, next, radius, dir, p } = this
    const r = radius + next.off
    const at = remapDistance(mix(now.d, next.d, this.phase), radius, r)
    const stride = p.step * mix(0.56, 1, clamp(next.move))
    const bearing = (steps: number) => {
      const off = next.off + (next.off - now.off) * Math.min(steps - 1 + this.phase, 1.25)
      const d = remapDistance(at + steps * stride, r, radius)
      const point = route(d, radius, dir, off).pos.sub(pos)
      return clamp(delta(yaw, Math.atan2(point.x, point.z)), -0.74, 0.74)
    }
    return mix(bearing(1.45), bearing(2.9 + p.attention), 0.54)
  }

  private notice(others: Walker[]) {
    const { pos, yaw } = this.center
    const ahead = forward(yaw)
    const lateral = across(yaw)
    const turnAhead = this.preview(pos, yaw)
    const speed = this.speed
    const available =
      !this.action && !this.peer && speed > 0.48 && this.obstruction < 0.16 && Math.abs(turnAhead) < 0.42
    let passer: Passer | undefined
    let social = 0
    let best = 0,
      id = -1,
      interest = 0,
      bearing = 0,
      down = 0,
      risk = 0
    this.armGoal.fill(0)
    this.closeGoal = 0
    if (this.peer && (this.time > this.until || this.gap(this.peer) < -1.05)) this.endPass()
    for (const other of others) {
      if (other === this || other === this.companion || pos.distanceToSquared(other.now.pos) > 24) continue
      const target = other.center
      const relative = target.pos.sub(pos)
      const aheadBy = relative.dot(ahead)
      const side = relative.dot(lateral)
      if (aheadBy < -0.75 || Math.abs(side) > 2.75) continue
      // Time and distance of closest approach at current velocities.
      const direction = forward(target.yaw)
      const facing = direction.dot(ahead)
      const inView = direction.dot(relative) < 0
      const otherSpeed = other.speed
      const v = direction.multiplyScalar(otherSpeed).addScaledVector(ahead, -speed)
      const eta = clamp(-relative.dot(v) / (v.lengthSq() + 0.001), 0, 1.35)
      const range = relative.length()
      const closing = -relative.dot(v) / Math.max(0.1, range)
      const miss = relative.addScaledVector(v, eta).length()
      const arm = side < 0 ? 0 : 1
      const proximity =
        smooth(1.28, 0.71, Math.min(range, miss + 0.54 * eta)) * smooth(0.16, 0.46, Math.abs(side))
      this.armGoal[arm] = Math.max(this.armGoal[arm], proximity)
      const urgency = smooth(1.62, 0.67, miss) * smooth(1.35, 0, eta)
      // Notice a crossing trajectory before shoulders have to move. Prefer
      // the current fixation until another person clearly needs attention.
      const aheadWeight = smooth(-0.35, 0.35, aheadBy)
      const approaching = smooth(-0.15, 0.74, closing)
      const space = miss - this.clearance - other.clearance
      const crossing = other === this.peer ? 1 : smooth(0.48, -0.06, space) * (0.22 + 0.78 * approaching)
      const threat = crossing * smooth(3.9, 0.9, range) * aheadWeight
      risk = Math.max(risk, threat)
      // Both people must be looking roughly toward one another and have
      // room to pass. Finish an existing glance before choosing another.
      if (
        available &&
        !other.action &&
        !other.peer &&
        otherSpeed > 0.45 &&
        other.obstruction < 0.16 &&
        facing < -0.35 &&
        aheadBy > 0 &&
        inView &&
        range < 3.35 &&
        space > 0.21 &&
        space < 1.67 &&
        eta < 1.22 &&
        Math.abs(side) < 2.35
      ) {
        const returning = other.attention.greeting === this.id
        const priority =
          (this.attention.greeting === other.id ? 6 : 0) +
          (returning ? 3 : 0) +
          (3.35 - range) * smooth(0.28, 1.27, aheadBy)
        if (priority > social) {
          social = priority
          passer = {
            id: other.id,
            bearing: clamp(Math.atan2(side, aheadBy), -0.86, 0.86),
            down: Math.atan2(this.p.height - other.p.height, range),
            ahead: aheadBy,
            returning,
          }
        }
      }
      const nearby = smooth(3.2, 0.84, range) * aheadWeight
      const involved = other === this.peer || other === this.passing
      const obstacle = other === this.passing ? 0.29 + 0.32 * this.attention.frustration : 0
      const score =
        clamp(threat + nearby * (0.24 * this.p.attention + obstacle)) *
        (involved ? 1 : 0.53 + 0.21 * this.p.attention)
      const priority = score * (other.id === this.attention.watching ? 1.24 : 1)
      if (priority > best) {
        best = priority
        id = other.id
        // Return to the free lane as the other person draws level.
        interest = score * (0.42 + 0.58 * smooth(-0.05, 0.7, aheadBy))
        const lead = Math.min(eta, 0.14)
        bearing = clamp(
          Math.atan2(side + lead * v.dot(lateral), Math.max(0.32, aheadBy + lead * v.dot(ahead))),
          -0.84,
          0.84,
        )
        const bend =
          other.action === 'pickup'
            ? smooth(0, 0.32, other.actionTime / other.duration) *
              smooth(0.92, 0.54, other.actionTime / other.duration)
            : 0
        const height = this.p.height - other.p.height + 0.85 * bend + (other.station?.seated ? 0.48 : 0)
        down = clamp(Math.atan2(height, Math.max(0.85, range)), -0.19, 0.56)
      }
      const turn = (other === this.peer ? 1 : urgency) * smooth(1.65, 0.72, range)
      if (turn > Math.abs(this.closeGoal)) this.closeGoal = clamp(side / 0.27, -1, 1) * turn
    }
    if (this.companion && this.dialogue) {
      const friend = this.companion
      const offset = friend.center.pos.sub(pos)
      const look = this.dialogue.glance * (1 - risk)
      bearing = clamp(Math.atan2(offset.dot(lateral), offset.dot(ahead)), -1.32, 1.32)
      down = Math.atan2(this.p.height - friend.p.height, offset.length())
      this.attention.notice(this.time, turnAhead, look > 0.4 ? friend.id : -1, look, bearing, down, risk)
    } else this.attention.notice(this.time, turnAhead, id, interest, bearing, down, risk, passer)
  }

  private easeApproach(next: Step, nearby: Walker[]) {
    if (this.action || !next.move) return 0
    // Slow into a narrowing gap while the foot is still in the air.
    const heading = forward(next.yaw)
    let brake = 0
    for (const o of nearby) {
      const rel = o.next.pos.clone().sub(next.pos)
      const front = rel.dot(heading)
      if (front <= 0 || front > 1.55) continue
      const side = rel.addScaledVector(heading, -front).length()
      const gap = this.clearance + o.clearance
      const obstacle = smooth(gap + 0.1, gap - 0.2, side)
      const room =
        front +
        0.43 * Math.max(0, o.next.velocity.dot(heading)) -
        Math.sqrt(Math.max(0, gap ** 2 - side ** 2))
      brake = Math.max(brake, obstacle * smooth(0.46, 0.05, room))
    }
    next.velocity.multiplyScalar(1 - brake)
    next.yawRate *= 1 - brake
    return brake
  }

  // Reserve each new step against the other pedestrians' committed motion.
  // After their last known contact assume they may stay put indefinitely.
  // Check the closest point along each relative segment, not just its ends.
  private clear(next: Step, nearby: Walker[]) {
    const plant = next.print.clone().addScaledVector(forward(next.angle), 0.066 * this.p.foot)
    const back = this.prev.print.clone().addScaledVector(forward(this.prev.angle), 0.066 * this.p.foot)
    const swing = plant.clone().sub(back)
    const path = Array.from({ length: 7 }, (_, i) => pathAt(this.now, next, i / 6).pos)
    const duration = this.now.duration
    for (const other of nearby) {
      // A long stride can put the shoe well outside the torso cylinder.
      // A stopping walker will also bring the trailing foot into a staggered
      // stance. Reserve its heel now, before a passer commits their toe.
      const soles = [other.now, other.next]
      if (other.now.move && !other.next.move) {
        const { d, off } = other.next
        soles.push(other.plan(d, off, 0, other.now.side, other.count + 1))
      }
      for (const step of soles) {
        const mid = step.print.clone().addScaledVector(forward(step.angle), 0.066 * other.p.foot)
        const fraction = clamp(mid.clone().sub(back).dot(swing) / (swing.lengthSq() + 1e-8))
        const closest = back.clone().addScaledVector(swing, fraction)
        if (closest.distanceToSquared(mid) < (0.166 * (this.p.foot + other.p.foot)) ** 2 && fraction > 0.001)
          return false
      }
      // A crouch projects the head and reaching hand forward. Leave
      // room in that direction without blocking a shoulder-to-shoulder pass.
      const atContact = next.pos.clone().sub(other.next.pos).normalize()
      const ahead = (w: Walker, sign: number) => {
        const extent = w.action === 'pickup' ? 0.21 : w.station || w.action === 'phone' ? 0.14 : 0.06
        return extent * Math.max(0, sign * atContact.dot(forward(w.next.yaw))) ** 2
      }
      const clearance = this.clearance + other.clearance + 0.031 + ahead(other, 1) + ahead(this, -1)
      let prev = path[0].clone().sub(other.center.pos)
      // A new reach can expand someone's reserved space during a step.
      // Always permit an escape that only increases the current separation.
      const limit = Math.min(clearance ** 2, prev.lengthSq() - 1e-8)
      // The other person may still be finishing a longer stride after our
      // landing. Reserve this footprint through both ends of double support.
      if (next.pos.distanceToSquared(other.next.pos) < limit) return false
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
  // Score both sides where we expect to draw level, including oncoming
  // traffic. Keep the chosen side until the rear foot is past the obstacle.
  private passingSide(o: Walker, nearby: Walker[], low: number, high: number) {
    const gap = this.gap(o)
    const speed = (this.p.step * this.p.cadence) / 60
    const eta = clamp(gap / Math.max(0.35, speed - o.speed), 0.35, 2.3)
    if (this.dir > 0 && Math.abs(o.next.pos.x) < 2.82 && gap > 1.6) high = 1.14
    const score = (side: number) => {
      const aim = o.next.off + side * (o.clearance + this.clearance + 0.086)
      const off = clamp(aim, low, high)
      let cost = Math.abs(this.now.off - off) + 14 * Math.abs(off - aim)
      for (const n of nearby) {
        if (n === o) continue
        const along = this.gap(n) + eta * (n.dir * this.dir * n.speed - speed)
        const across = this.radius + off - n.radius - n.next.off
        cost += 3 * Math.max(0, 1.15 - Math.hypot(along, across))
      }
      return cost
    }
    return score(-1) < score(1) ? -1 : 1
  }

  private navigate(nearby: Walker[]) {
    const { p, now } = this
    // Borrow a little of the opposing lane to round a stopped walker.
    // Keep the regular boundary on blind bends and with oncoming traffic.
    const detour = nearby.some((o) => o.dir === this.dir && o.action && Math.abs(this.gap(o)) < 2.6)
    const open =
      detour && !nearby.some((o) => o.dir !== this.dir && o.offset > 0.17 && Math.abs(this.gap(o)) < 2.6)
    const extra = open ? 0.33 * smooth(4, 3, Math.abs(now.pos.x)) : 0
    const low = this.dir > 0 ? -0.57 - extra : innerLane.low
    let high = this.dir > 0 ? 0.82 + 0.32 * smooth(3.7, 2.81, Math.abs(now.pos.x)) : innerLane.high + extra
    // Reserve the inside route early where someone is standing on the curb.
    // Adjacent walkers can still pass on its inside before the bend.
    for (const o of nearby)
      if (o.station && o.dir === this.dir) {
        const gap = this.gap(o)
        const room = o.next.off - this.clearance - o.clearance - 0.13
        high = Math.min(high, mix(0.86, room, smooth(3.15, 1.23, gap) * smooth(-1.55, -0.6, gap)))
      }
    const speed = (p.step * p.cadence) / 60
    let target = clamp(0.245 + 0.26 * drift(this.count * 0.17, p.seed + 15) + 0.26 * (p.phase - 0.5), 0, 0.59)
    let pace = 1
    let obstacle: Walker | null = null,
      nearest = Infinity
    for (const o of nearby) {
      const gap = this.gap(o)
      if (o.dir !== this.dir) {
        if (gap < -0.74 || gap > 3.25) continue
        const width = (this.radius + now.off - o.radius - o.next.off) * this.dir
        const risk = smooth(3.25, 1.15, gap) * smooth(1.04, 0.59, width)
        target += this.dir * risk * 0.32
        pace = Math.min(pace, 1 - risk * (0.29 - 0.17 * p.agility))
        continue
      }
      if (gap <= 0 || gap > 3.6) continue
      if (o.station) continue
      const stopping = !!o.action || o.speed < 0.3
      const closing = stopping ? speed : speed - o.speed
      const lookahead = clamp(1.42 + closing * (2.05 + 0.48 * p.attention), 1.12, 3.55)
      if (gap < lookahead && gap < nearest && (stopping || closing > 0.15 || gap < 1.15)) {
        obstacle = o
        nearest = gap
      }
    }
    if (this.passing) {
      const gap = this.gap(this.passing)
      const room = this.passSide > 0 ? high - this.passing.next.off : this.passing.next.off - low
      if (
        gap > 0.36 &&
        ((now.move === 0 && this.prev.move === 0) ||
          (room < this.clearance + this.passing.clearance + 0.04 && gap > 1.25))
      )
        this.passSide = this.passingSide(this.passing, nearby, low, high)
      if (
        gap < -1.04 ||
        gap > 3.65 ||
        (gap > 1.4 && this.passing.speed > speed + 0.05) ||
        (obstacle && obstacle !== this.passing && nearest < 1.48)
      )
        this.passing = null
    }
    if (!this.passing && obstacle) {
      this.passing = obstacle
      this.passSide = this.passingSide(obstacle, nearby, low, high)
    }
    if (this.passing && !this.peer) {
      const o = this.passing
      const gap = this.gap(o)
      const room = this.clearance + o.clearance + 0.064 + 0.042 * p.patience
      const berth = clamp(o.next.off + this.passSide * room, low, high)
      const arc = smooth(4, 1.82, gap) * smooth(-1.13, -0.44, gap)
      target = mix(target, berth, arc)
      const remaining = Math.max(0, room - Math.abs(now.off - o.next.off))
      if (gap > 0 && remaining > 0.04) {
        // Spread the turn over multiple footfalls and decelerate only as
        // much as needed to open a gap for the next leading foot.
        const steps = Math.max(1, remaining / 0.185)
        const available = (gap - 0.42) / steps + (o.action ? 0 : o.speed * now.duration * 0.84)
        pace = Math.min(pace, clamp(available / p.step, 0.39, 1))
      }
    }
    if (this.peer) {
      const gap = this.gap(this.peer)
      const closing = p.step + this.peer.speed * now.duration
      const turn = smooth(2.95 + closing, 1.04 + closing, gap)
      const berth = 1.72 + this.dir * (this.clearance + this.peer.clearance + 0.085) * 0.5
      target = mix(1.72, berth, turn) - this.radius
      pace = Math.min(pace, 1 - turn * (0.12 + 0.17 * p.patience))
    }
    return { target: clamp(target, low, high), pace, low, high }
  }

  private advance(others: Walker[]) {
    this.prev = this.now
    this.now = this.next
    const { now, p } = this
    this.carry.set(0, 0, 0)
    this.carryYaw = 0
    ++this.count
    if (this.companion) {
      this.next = this.pairedStep(this.time + (1 - this.phase) * now.duration, -now.side, this.count, now)
      return
    }
    const nearby = others.filter((o) => o !== this && !o.companion && o.now.pos.distanceToSquared(now.pos) < 16)
    const course = this.navigate(nearby)
    const { low, high } = course
    let { target, pace } = course
    const stopping = !!this.action
    const settling = stopping && now.move <= 0.65
    if (stopping) {
      // Brake over two contacts. The last short step absorbs the remaining
      // velocity, reaching zero just as the trailing shoe comes to rest.
      const waiting = this.action === 'phone' || this.action === 'look'
      const edge = now.off < 0.32 ? Math.max(-0.09, low) : Math.min(high, 0.88)
      target = waiting && !settling ? edge : now.off
      pace = settling
        ? (settleDistance * now.velocity.length() * now.duration) / p.step
        : now.move * brakeStride(p)
    }
    const bend = Math.abs(
      delta(now.yaw - now.steer, route(now.d + p.step, this.radius, this.dir, now.off).yaw),
    )
    const free = Math.min(1 / (1 + 0.34 * bend), now.move + 0.34 + 0.15 * p.agility)
    const move = Math.min(free, pace)
    const stride =
      p.step * (1 + 0.043 * drift(this.count * 0.38, p.seed + 4) + now.side * (p.asym * 0.2 + p.favor * 0.62))
    const passing = this.peer || this.passing
    const shift = passing ? 0.16 + 0.05 * p.agility : 0.102 + 0.039 * p.agility
    // Steer across several steps. A change of mind should first bring the
    // current side travel close to zero before setting off the other way.
    const last = now.off - this.prev.off
    const intent = (target - now.off) * (passing ? 0.72 : 0.46)
    const steer = (change: number) => clamp(clamp(change, last - shift, last + shift), -shift, shift)
    const lateral = settling ? 0 : steer(intent + 0.25 * last)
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
      return this.plan(d, off, settling ? 0 : power, -now.side, this.count, now)
    }
    // Prefer the planned route, then try shorter steps or a free side.
    const options = [
      [move, lateral],
      [move * 0.84, lateral],
      [move * 0.65, lateral],
      [move, 0],
      [move * 0.53, 0],
      [move * 0.39, lateral * 0.55],
      [move * 0.29, 0],
    ]
    if (!stopping) {
      for (const off of [low, high].sort((a, b) => Math.abs(a - target) - Math.abs(b - target))) {
        const step = clamp(off - now.off, -shift, shift)
        if (Math.abs(step) > 0.035 && last * step >= -0.01)
          options.push(
            [Math.max(0.54 * move, Math.abs(step) / stride + 0.08), step],
            [Math.abs(step) / stride, step],
          )
      }
    }
    options.push([move * 0.16, 0])
    for (const [amount, side] of options) {
      if (amount < 0.06 || (move < 0.06 && now.side * this.dir * side < 0)) continue
      const proposed = candidate(amount, clamp(side, -stride * amount, stride * amount))
      const brake = this.easeApproach(proposed, nearby)
      if ((settling || proposed.move > 0.04) && this.clear(proposed, nearby)) {
        // Only a loss imposed by traffic counts. Ignore short strides on
        // a bend, deliberate stops and the natural ramp back up to speed.
        const lost = 1 - amount / free
        this.obstruction = stopping ? 0 : Math.max(0.83 * brake, smooth(0.035, 0.7, lost))
        this.next = proposed
        return
      }
    }
    // When a sudden stop has boxed us against one edge, plant diagonally
    // back into the free lane once, then complete the pass on that side.
    if (!stopping && this.passing && this.count >= this.steppingOut && now.move < 0.3) {
      const lateral = steer(clamp(now.off + shift * this.passSide, low, high) - now.off)
      if (now.side * this.dir * lateral > 0.11) {
        const off = now.off + lateral
        const routeR = this.radius + now.off
        const d = remapDistance(remapDistance(now.d, this.radius, routeR) - 0.145, routeR, this.radius)
        const proposed = this.plan(d, off, 0.18, -now.side, this.count)
        if (this.clear(proposed, nearby)) {
          this.steppingOut = this.count + 6
          this.obstruction = 1
          this.next = proposed
          return
        }
      }
    }
    // If another walker closes the gap, keep the planted shoe fixed.
    // Pass the remaining momentum to the torso for this weight transfer.
    this.carry.copy(now.velocity)
    this.carryYaw = now.yawRate
    this.obstruction = stopping ? 0 : 1
    now.velocity.set(0, 0, 0)
    now.yawRate = 0
    this.next = this.plan(now.d, now.off, 0, -now.side, this.count)
    if (stopping && now.move === 0 && this.prev.move === 0) {
      this.phase = 0
      this.actionTime = 0
    }
  }

  // Hands enter and leave a habitual pose without restarting the stride.
  setHands(style: HandStyle, immediate: boolean) {
    this.handStyle = style
    if (immediate) this.updateHands(1)
  }
  private updateHands(blend: number) {
    const { p, handStyle: style } = this
    const natural = style === 'Natural'
    const free = natural && !this.station && !this.pairSide && !p.bag && !this.action
    // A pocket is a short rest for one hand. Offset each person's window
    // so they resume swinging independently, even in a synchronized crowd.
    const cycle = (this.time / (21 + 10 * p.patience) + p.phase) % 1
    const rest = free && (p.temperament === 'Easygoing' || p.temperament === 'Focused') && cycle < 0.19
    const both = style === 'Both pockets'
    const pocket = both || style === 'One pocket' || (rest && p.asym >= 0)
    const adjusts = free && p.temperament === 'Observant'
    const beat = sin(this.time * (0.33 + p.attention * 0.17) + p.phase * 21)
    const chest = style === 'Hand to chest' ? 1 : adjusts ? smooth(0.86, 0.995, beat) : 0
    const move = (v: number, target: number) => v + clamp(target - v, -blend, blend)
    this.strap = move(this.strap, Number(p.bag && style !== 'Free swing' && !both))
    this.pocket = move(this.pocket, Number(pocket && !this.station))
    this.leftPocket = move(this.leftPocket, Number(both || (rest && p.asym < 0)))
    this.chestHand = move(this.chestHand, this.station ? 0 : chest)
  }
  get avoiding() {
    return this.passing
  }
  get rest() {
    return this.settled
  }

  tick(dt: number, others: Walker[]) {
    this.time += dt
    if (this.companion) this.dialogue = conversation(this.time, this.pairSide, this.p.seed + this.companion.p.seed)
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
    for (let i = 0; i < 2; i++) {
      const rate = this.armGoal[i] > this.tuck[i] ? 10 : 5
      this.tuck[i] = mix(this.tuck[i], this.armGoal[i], 1 - Math.exp(-dt * rate))
    }
    // Getting squeezed on both sides can be frustrating even when the
    // next step still fits. Passing one person in a free lane is fine.
    const squeeze = this.station || this.action ? 0 : Math.min(this.tuck[0], this.tuck[1])
    this.attention.tick(dt, Math.max(this.obstruction, 0.8 * squeeze))
    // Ease into a change of side in two stages. Keep arm clearance
    // responsive even while the rib cage is unwinding.
    const turn = this.closeGoal * (1 - 0.88 * Math.min(...this.tuck))
    this.shoulderTurn = mix(this.shoulderTurn, turn, 1 - Math.exp(-dt * 14))
    const follow = (this.shoulderTurn - this.caution) * (1 - Math.exp(-dt * 11))
    this.caution += clamp(follow, -3.1 * dt, 3.1 * dt)
    // A newly noticed passer changes the target immediately. The upper
    // arm follows the shoulder with a short lag, avoiding a wrist jerk.
    for (let i = 0; i < 2; i++) {
      const target = Math.max(this.tuck[i], i ? this.caution : -this.caution)
      this.armTuck[i] = mix(this.armTuck[i], target, 1 - Math.exp(-dt * 17))
    }
    // The trunk and arms carry speed through a change of stride. Use
    // two time scales so braking and restarting also have a direction.
    const speed = this.speed
    const pace = clamp((60 * speed) / (this.p.step * this.p.cadence))
    this.pace = mix(this.pace, pace, 1 - Math.exp(-dt * 10))
    this.momentum = mix(this.momentum, this.pace, 1 - Math.exp(-dt * (3.65 + 1.6 * this.p.agility)))
    this.settled = mix(this.settled, speed < 0.15 ? 1 : 0, 1 - Math.exp(-dt * (2.7 + 2 * this.p.agility)))
    this.updateHands(dt * (1.36 + 0.39 * this.p.agility))
    if (this.station) return
    if (this.automatic && !this.action && !this.peer && this.time >= this.nextEvent) {
      const choice = noise(this.count, this.p.seed + 326)
      const droppedObject = (this.id === 1 && this.time < 3) || choice > 0.93
      const rush = 0.65 * (1 - this.p.patience) - 0.35 * this.p.attention
      const event = droppedObject ? 'pickup' : choice < -0.43 || choice + rush > 0.22 ? 'phone' : 'look'
      // Finish the bend before choosing to stop, so the inside line stays open.
      const crowded = others.some(
        (o) => o !== this && !o.companion && o.dir === this.dir && o.now.pos.distanceToSquared(this.now.pos) < 1.6,
      )
      const busy =
        crowded ||
        Math.abs(this.next.pos.x) > 3.25 ||
        others.some((o) => o.action && (event === o.action || o.now.pos.distanceToSquared(this.now.pos) < 5))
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
      if (
        a.station ||
        b.station ||
        a.companion ||
        b.companion ||
        a.speed < 0.3 ||
        b.speed < 0.3 ||
        a.dir === b.dir ||
        a.action ||
        b.action ||
        a.peer ||
        b.peer
      )
        continue
      const gap = a.gap(b)
      if (gap < 2.8 || gap > 9 || b.gap(a) < 2.4) continue
      const p = a.center,
        q = b.center
      const alignment = 1 + cos(p.yaw - q.yaw)
      const midX = (p.pos.x + q.pos.x) / 2
      const score =
        Math.abs(gap - 5.15) +
        alignment * 4 +
        Math.abs(midX) * 1.32 +
        Math.max(0, Math.max(Math.abs(p.pos.x), Math.abs(q.pos.x)) - 3.6) * 1.8 +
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

// Direct the same situation the autonomous planner encounters at a pickup.
// Only the person reaching down gets a command. The passer chooses the route.
export function walkAround(crowd: Walker[], follow: number) {
  let pair: Walker[] = []
  let best = Infinity
  for (const a of crowd)
    for (const b of crowd) {
      if (a === b || a.station || b.station || a.companion || b.companion || a.dir !== b.dir || a.peer || b.peer || a.action || b.action)
        continue
      const gap = a.gap(b)
      if (gap < 2.3 || gap > 6.8 || a.speed < 0.59) continue
      // Aim to draw level during the reach. The person in front finishes
      // their current stride and takes a shorter braking step first.
      const speed = (a.p.step * a.p.cadence) / 60
      const finish = b.now.duration * (1 - b.phase)
      const eta = (gap + b.speed * finish + brakeStride(b.p) * (1 + finalLead) * b.p.step) / speed
      const between = crowd.some(
        (n) => n !== a && n !== b && !n.companion && n.dir === a.dir && a.gap(n) > 0 && a.gap(n) < gap,
      )
      const room = Math.max(b.next.off - innerLane.low, innerLane.high - b.next.off)
      const cost =
        Math.abs(eta - (2.95 + finish)) +
        Math.abs(a.offset - b.offset) * 0.65 +
        Math.max(0, Math.abs(b.next.pos.x) - 2.1) * 1.1 +
        Math.max(0, 1.02 - speed) * 2 +
        (b.dir < 0 ? Math.max(0, a.clearance + b.clearance + 0.23 - room) * 6 : 0) +
        (a.avoiding ? 0.65 : 0) +
        (between ? 5 : 0) +
        (a.id === follow ? -2 : 0)
      if (cost < best) {
        pair = [a, b]
        best = cost
      }
    }
  const [a, b] = pair
  if (b) b.request('pickup')
  return a
}
