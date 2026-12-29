import { departure, finish, smokerStation, stamp, support } from './smoke'
import { Vector3 as V } from 'three'
import { cast, identity, clamp, drift, mix, noise, smooth, type Person } from './identity'
import { embrace, partnerPlace } from './couple'
import { stage, audiencePlace, sitting, cues, applause } from './audience'
import { Routine } from './juggle'
import { jogCourse, jogSteer, nextRoute } from './jog'
import { frameReach, frontAxle, supportedStep } from './rollator'
import { Motion } from './motion'
import { Forecast, forecastTraffic, interval } from './traffic'
import { Attention, type Passer } from './attention'
import { conversation, phoneCall } from './conversation'

const { sin, cos, PI: pi } = Math
const forward = (yaw: number) => new V(sin(yaw), 0, cos(yaw))
const across = (yaw: number) => new V(cos(yaw), 0, -sin(yaw))
const wrap = (d: number, l: number) => d - l * Math.floor(d / l + 0.5)
const delta = (a: number, b: number) => wrap(b - a, 2 * pi)
// The first braking step leaves a fraction of its velocity for the
// settling step. Use the same proportions when predicting a pickup.
const brakeStride = (p: Person) => 0.58 + 0.06 * p.agility
const brakeSpeed = 0.54
const settleDistance = 0.43
const finalLead = brakeSpeed * settleDistance

// Travel is signed along the street (x) or sidewalk (z). The perpendicular
// coordinate is always in world metres, also when comparing opposing flows.
type Axis = 'x' | 'z'
const ends = { x: 11.2, z: 35.4 }
const fadeLength = 1.7
const pairLane = 5.3
const pairApproach = 1.8
const pairWidth = 1.52

type Step = {
  d: number
  off: number
  move: number
  duration: number
  side: number
  pos: V
  yaw: number
  velocity: V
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

// Axis, direction, starting coordinate and preferred lane. Stagger the
// approaches on both sidewalks and leave clear gaps between crossings.
const starts: [Axis, number, number, number][] = [
  ['x',  1,  0.64,  2.42],
  ['x',  1, -1.86,  2.42],
  ['x', -1, -3.95,  0.84],
  ['x', -1,  3.21,  0.84],
  ['x', -1,  2.45, -2.42],
  ['x', -1, -2.32, -2.42],
  ['x',  1,  4.45, -0.84],
  ['x',  1, -2.42, -0.84],
  ['x',  1,  4.74,  2.42],
  ['x',  1, -4.34,  2.42],
  ['z',  1, -5.95, -6.22],
  ['x', -1,  6.14, -2.42],
  ['z', -1, -7.13,  6.22],
  ['z', -1,  4.85,  6.22],
  ['x', -1, -0.60,  0.84],
  ['x', -1,  6.40,  0.84],
  ['z',  1,  0.45, -6.22],
  ['x',  1, -7.42, -0.84],
]

// Sidewalk observers share the same rig and personal space as the walkers.
// The seated reader rests on the low shop step in street.ts.
const sidewalk = [
  { x: -8.05, z: -3.97, yaw: 1.83, seated: false },
  { x: 8.25, z: -4.05, yaw: -1.92, seated: false },
  { x: -7.97, z: -8.46, yaw: 0.19, seated: true },
]
export function population(seed: number) {
  const people = cast(seed)
  const readers = [4, 2, 7].map((face, i) => identity(seed * 176747 + 13463 * i, face, 1, people.length + i))
  const crowd = [...people, ...readers].map((p, i) => new Walker(p, i))
  const speaker = new Walker(identity(8111 * seed, 4, 0, 21), crowd.length, 1)
  const friend = new Walker(identity(5639 * seed, 1, 1, 22), crowd.length + 1, -1)
  speaker.join(friend)
  friend.join(speaker)
  const right = new Walker(identity(16567 * seed, 7, 0, 23), crowd.length + 2, 0, -1)
  const left = new Walker(identity(33149 * seed, 2, 2, 24), crowd.length + 3, 0, 1)
  crowd.push(speaker, friend, right, left)
  // Append to preserve the readers, conversation and call shortcuts.
  const routes: [Axis, number, number, number][] = [
    ['x', -1,  0.12, -2.42],
    ['z',  1,  4.56, -6.22],
    ['x',  1,  0.21, -0.84],
    ['z', -1,  7.01,  6.22],
  ]
  for (const [i, route] of routes.entries()) {
    const id = crowd.length
    const p = identity(seed * 79337 + i * 4133, 8 + i, [0, 5, 4, 1][i], id)
    crowd.push(new Walker(p, id, 0, 0, route))
  }
  const kai = identity(169139, 12, 4, crowd.length)
  // Keep the same build and face when regenerating the crowd.
  kai.seed ^= Math.imul(seed, 0x75191)
  crowd.push(new Walker(kai, crowd.length, 0, 0, ['x', 1, -5.55, -1.87]))
  const arthur = identity(83031, 13, 5, crowd.length)
  crowd.push(new Walker(arthur, crowd.length, 0, 0, ['x', 1, 2.7, 2.98], seed * 7213))
  const nico = identity(73932, 2, 1, crowd.length)
  crowd.push(new Walker(nico, crowd.length, 0, 0, undefined, seed * 9731))
  const show = crowd.at(-1)!.routine
  for (const [face, key] of [[14, 32613], [15, 33713]]) {
    const child = new Walker(identity(key, face, 1, crowd.length), crowd.length)
    child.show = show
    crowd.push(child)
  }
  // Continue each sidewalk through the plaza. Seed both the arriving
  // and departing stretches so the block is already active at startup.
  const approaches = [
    // z, face, gait. Each flow keeps to the same side through the crossing.
    [-15.7, 11, 2], [15.9, 6, 5], [-22.6, 1, 0], [26.8, 8, 3],
    [-31.5, 4, 1], [33.2, 10, 0], [22.4, 2, 5], [-19.2, 7, 1],
  ]
  for (const [i, [z, face, style]] of approaches.entries()) {
    const dir = i % 2 ? -1 : 1
    const p = identity(seed * 90217 + i * 2137, face, style, crowd.length)
    crowd.push(new Walker(p, crowd.length, 0, 0, ['z', dir, z, -dir * 6.22]))
  }
  const smoker = identity(61526, 5, 0, 42)
  crowd.push(new Walker(smoker, crowd.length))
  const woman = new Walker(identity(69702, 7, 1, crowd.length), crowd.length)
  const man = new Walker(identity(69084, 2, 1, crowd.length + 1), crowd.length + 1)
  woman.partner = man
  man.partner = woman
  crowd.push(woman, man)
  return crowd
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
function pathAt(a: Step, b: Step, t: number, pos = new V()) {
  const u = clamp(t)
  const start = u * (1 - u) ** 2 * a.duration
  const end = (u - 1) * u * u * a.duration
  const h = smooth(0, 1, u)
  pos.copy(a.pos).lerp(b.pos, h).addScaledVector(a.velocity, start).addScaledVector(b.velocity, end)
  return { pos, yaw: mix(a.yaw, b.yaw, h) }
}

export class Walker {
  readonly original: number
  readonly motion: Motion
  readonly forecast = new Forecast()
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
  readonly routine?: Routine
  show?: Routine
  private approach?: Step[]
  private smokeStart = 0
  get smokerTime() { return this.time - this.smokeStart }
  station: (typeof sidewalk)[number] | undefined
  partner?: Walker
  get reader() {
    return !!this.station && !this.p.couple && !this.p.juggler && !this.p.age && !this.p.smoker
  }
  handStyle: HandStyle = 'Natural'
  strap = 0
  pocket = 0
  leftPocket = 0
  chestHand = 0
  readonly axis: Axis
  lane: number
  private jogTarget: number
  private crossingLane?: number
  private diagonal?: { start: number; end: number; from: number; target: number; until: number }
  private escape?: { target: number; pace: number; until: number; quicken: boolean }
  private searchAgainAt = 0
  private nextTurn = 0
  private turnsConsidered = 0
  bank = 0
  // Count completed trips independently of time and stride phase.
  trips = 0
  dir: number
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
  private pace = 0
  momentum = 0
  get acceleration() {
    return this.pace - this.momentum
  }
  private passing: Walker | null = null
  private passSide = 0
  private considered: Walker | null = null
  private blockedAt = -Infinity
  private encounters = 0
  private burstAt = -Infinity
  private peakBoost = 0
  passBoost = 0
  effort = 0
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
  brace = 0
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
    readonly callSide: -1 | 0 | 1 = 0,
    route = starts[id],
    private readonly rhythmSeed = p.seed,
  ) {
    if (pairSide) p.cadence = (pairSide > 0 ? 111 : 104) + 4 * (p.phase - 0.5)
    this.original = p.style
    this.motion = new Motion(p)
    this.attention = new Attention(p)
    this.target = { ...p }
    if (p.juggler) this.routine = new Routine(p.scale, rhythmSeed)
    this.station = p.couple ? partnerPlace(p) : p.smoker ? smokerStation : p.juggler ? stage : p.age ? audiencePlace(p.age) : sidewalk[id - starts.length]
    // Opposing directions on the back crosswalk keep the callers
    // independent of the two companions and the main crossing.
    const [axis, dir, start, lane] = callSide
      ? ['x' as const, -callSide, callSide < 0 ? -1.25 : 3.35, -pairLane - 0.61 * callSide]
      : route ?? ['x', 1, 0, pairLane]
    if (callSide) this.dialogue = phoneCall(0, callSide, p.seed)
    this.axis = axis
    this.jogTarget = this.lane = lane
    this.dir = dir
    this.nextTurn = 1.6 + 2.4 * p.phase
    this.clearance = p.age ? .29 * p.scale : p.juggler ? .56 : p.rollator ? .37 : Math.max(
      0.301,
      0.312 + (p.shoulder - 0.18) * 0.72 + 0.014 * p.mass + (p.bag ? 0.014 : 0),
    )
    this.updateHands(1)
    if (this.station) {
      this.phase = 0
      this.nextEvent = Infinity
      this.prev = this.plan(0, 0, 0, -1, -1)
      this.now = this.plan(0, 0, 0, 1, 0)
      this.next = this.plan(0, 0, 0, -1, 1)
      if (p.age) {
        this.approach = this.audienceSteps(p.age)
        this.followApproach()
      }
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
    const off = p.rollator ? lane : lane + 0.38 * (p.phase - 0.5)
    const side = id % 2 === 0 ? -1 : 1
    const length = p.rollator ? supportedStep(p, this.rhythmSeed, 0, side).stride : p.step
    const d = (n: number) => dir * start + (n - this.phase) * length
    this.prev = this.plan(d(-1), off, 1, -side, -1)
    this.now = this.plan(d(0), off, 1, side, 0, this.prev)
    this.next = this.plan(d(1), off, 1, -side, 1, this.now)
    this.pace = this.momentum = this.next.move
    this.nextEvent = callSide || p.kai || p.runner || p.rollator ? Infinity : id === 1 ? 1.3 : 4 + id * 1.74 + 5 * p.phase
  }
  // Hand both last footprints to the ordinary gait planner, starting the
  // first stride from the same forefoot that pressed out the ember.
  private leavePole(others: Walker[]) {
    this.station = undefined
    this.lane = -5.25
    const { x, z, yaw } = smokerStation
    const start = (side: number, foot: typeof stamp) => {
      const step = this.plan(x + departure.ahead, z - departure.side, 0, side, 0)
      step.angle = yaw + foot.angle
      step.print.set(x + foot.ahead, 0, z - foot.side).addScaledVector(forward(step.angle), -.13 * this.p.foot)
      return step
    }
    this.now = start(1, support)
    this.next = start(-1, stamp)
    this.advance(others)
  }

  private stepTime(side: number, n: number) {
    const p = this.p
    if (p.rollator) return supportedStep(p, this.rhythmSeed, n, side).duration
    return (60 / p.cadence) * (1 + 0.038 * drift(0.42 * n, p.seed + 3) + side * (p.asym * 0.28 + p.favor))
  }

  private get heading() {
    return this.station?.yaw ?? (this.axis === 'x' ? this.dir * pi / 2 : this.dir > 0 ? 0 : pi)
  }
  private get lateralSign() {
    return this.axis === 'x' ? -this.dir : this.dir
  }
  private point(d: number, off: number) {
    if (this.station) return new V(this.station.x, 0, this.station.z)
    return this.axis === 'x' ? new V(d * this.dir, 0, off) : new V(off, 0, d * this.dir)
  }

  // Sample one clock at two independent sets of footfall times.
  private pairDelay = 0
  private pairDistance(t: number) {
    t -= this.pairDelay
    return 1.26 + 1.1 * t + 0.105 * sin(0.57 * t) - 2 * ends.x * this.trips
  }
  private pairedStep(t: number, side: number, n: number, from?: Step) {
    const clock = t - this.pairDelay
    const d = this.pairDistance(t) + 0.078 * sin(1.13 * clock + this.p.phase * 6 + this.pairSide)
    // Drift together, with a little independent movement inside each
    // stride. Broader companions need more room for their inside arms.
    const center = this.lane + .055 * drift(.53 * clock, 44)
    const spacing = this.clearance + .045 + .025 * drift(.71 * clock, this.p.seed + 44)
    const off = center + this.pairSide * spacing
    const distance = from ? Math.max(0, d - from.d) : 1.13 * 60 / this.p.cadence
    return this.plan(d, off, distance / this.p.step, side, n, from)
  }

  private plan(d: number, off: number, move: number, side: number, n: number, from?: Step): Step {
    const p = this.p
    const pos = this.point(d, off)
    const yaw = this.heading
    const restWidth = p.age ? .285 * p.scale : p.juggler ? .264 : 0.165 + 0.062 * p.patience + 0.048 * (p.size - 0.8)
    // The braking foot lands near its final stagger. Let the hips catch up
    // to it instead of shuffling that foot backwards once the body stops.
    const swing = this.action ? 0 : move
    const width = mix(restWidth, p.width, swing) + 0.013 * swing * noise(n * 0.74, p.seed + 1)
    const lead = p.step * move * (p.runner ? .28 : this.action ? finalLead : 0.503 + 0.012 * noise(n, p.seed))
    const print = pos.clone().addScaledVector(forward(yaw), lead + (this.station?.seated ? p.thigh * 0.98 : 0))
    // Turn into a lane change. Lead with the outside foot, then close
    // the trailing foot instead of crossing the ankles during a sidestep.
    const sideTravel = from ? this.lateralSign * (off - from.off) : 0
    const steer =
      from && move > 0
        ? mix(from.steer, clamp(Math.atan2(sideTravel, Math.max(0.24, p.step * move)), -0.4, 0.4), 0.56)
        : 0
    const angle = yaw + steer + side * (p.out + 0.025 * move * noise(n, p.seed + 2))
    if (p.runner) print.addScaledVector(across(yaw), lead * sin(steer))
    print.addScaledVector(across(yaw), width * 0.5 * side)
    const stagger = p.couple ? .034 : p.age ? .024 * p.scale : p.juggler ? .03 : (p.phase < 0.5 ? 1 : -1) * (0.027 + 0.065 * (1 - p.patience))
    print.addScaledVector(forward(yaw), side * stagger * (1 - swing) ** 2)
    if (from && move > 0) {
      const normal = across((from.angle + angle) * 0.5)
      const sep = side * print.clone().sub(from.print).dot(normal)
      const min = p.runner ? .025 : mix(0.135, 0.066, smooth(0.17, 0.49, p.step * move))
      if (sep < min) print.addScaledVector(normal, side * (min - sep))
    }
    const duration = this.stepTime(side, n)
    // Store a shared tangent at each footfall. The next step can then change
    // length or direction without changing the velocity at this contact.
    const velocity = new V()
    if (from && move > 0) {
      velocity.copy(forward(yaw)).multiplyScalar((d - from.d) / from.duration)
      velocity.addScaledVector(across(yaw), (sideTravel / from.duration) * 0.72)
      if (this.action) velocity.multiplyScalar(brakeSpeed)
    }
    return {
      pos,
      yaw: yaw + steer,
      steer,
      velocity,
      d,
      off,
      move,
      side,
      print,
      angle,
      duration,
    }
  }
  private audienceSteps(age: number) {
    const p = this.p
    const { strides } = cues(age)
    const yaw = this.heading
    // The hips travel halfway between successive footprints. A short
    // first and last transfer let both shoes start and finish together.
    return Array.from({ length: strides + 4 }, (_, i) => {
      const n = i - 1
      const side = n % 2 ? -1 : 1
      const step = this.plan(0, 0, 0, side, n)
      const at = clamp(n - .5, 0, strides)
      step.duration = 60 / p.cadence
      step.pos.addScaledVector(forward(yaw), (at - strides) * p.step)
      step.print.addScaledVector(forward(yaw), (clamp(n, 0, strides) - strides) * p.step)
      if (n > 0 && n <= strides) {
        const speed = n === 1 || n === strides ? .72 : 1
        step.velocity.copy(forward(yaw)).multiplyScalar(speed * p.step / step.duration)
        if (n < strides) {
          step.move = .86 * speed
          step.print.addScaledVector(across(yaw), -side * .069 * p.scale)
        }
      }
      return step
    })
  }
  private approachAt(time: number) {
    const steps = this.approach!
    const elapsed = (time - cues(this.p.age!).start) / steps[0].duration
    const u = clamp(elapsed, 0, steps.length - 3)
    const index = 1 + Math.floor(u)
    const now = steps[index]
    return { prev: steps[index - 1], now, next: elapsed < 0 ? steps[0] : steps[index + 1], phase: u % 1 }
  }
  private followApproach() {
    const { prev, now, next, phase } = this.approachAt(this.time)
    this.prev = prev
    this.now = now
    this.next = next
    this.phase = phase
    if (next === this.approach!.at(-1)) this.approach = undefined
  }
  predict(seconds: number, out: V) {
    if (this.approach) {
      const { now, next, phase } = this.approachAt(this.time + seconds)
      pathAt(now, next, phase, out)
      return
    }
    const { now, next, p } = this
    const remaining = (1 - this.phase) * now.duration
    if (this.station || seconds <= remaining) {
      pathAt(now, next, this.phase + seconds / now.duration, out)
      return
    }
    out.copy(next.pos)
    if (!next.move) return
    // Keep the planned tangent at contact. Lateral motion decays, while
    // forward motion recovers toward the walker's own preferred speed.
    const t = seconds - remaining
    const decay = this.action ? .4 : .87
    const coast = decay * (1 - Math.exp(-t / decay))
    out.addScaledVector(next.velocity, coast)
    if (!this.action) {
      const cruise = p.rollator
        ? supportedStep(p, this.rhythmSeed, this.count + 1, next.side).stride / next.duration
        : this.companion ? 1.1 : p.step * p.cadence / 60
      // The tangent already includes this step's pace. Estimate the
      // remaining burst at the midpoint of the uncommitted interval.
      const extra = this.passBoost ? this.boostAt(this.count - this.burstAt + 1 + t * p.cadence / 120) : 0
      out[this.axis] += this.dir * cruise * (1 + extra) * (t - coast)
      // A following walker can see which side of the group we are taking.
      if (this.escape && this.escape.until > this.time + remaining) {
        const lateral = this.axis === 'x' ? 'z' : 'x'
        const travel = Math.min(t, this.escape.until - this.time - remaining)
        const reach = .18 * travel / next.duration
        const shift = clamp(this.escape.target - next.off, -reach, reach)
        out[lateral] = mix(out[lateral], next.off + shift, smooth(0, .6, travel))
      }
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
    if (this.partner) {
      const { kiss, cuddle } = embrace(this.time)
      return kiss > .94 ? 'Kissing' : cuddle > .72 ? 'Cuddling' : 'Hugging'
    }
    if (this.dialogue) return this.dialogue.speaking > 0.1 ? 'Talking' : 'Listening'
    if (this.p.age) {
      if (this.speed) return 'Walking over'
      if (applause(this.time, this.p.age).raise) return 'Applauding'
      const u = sitting(this.time, this.p.age)
      return u === 0 ? 'Watching' : u < 1 ? 'Sitting down' : 'Seated'
    }
    if (this.routine) return this.routine.name(this.time)
    if (this.p.smoker && this.station) {
      const t = this.smokerTime
      if (t < finish.rise) return 'Smoking'
      if (t < finish.release) return 'Standing up'
      return t < finish.stamp - .4 ? 'Dropping cigarette' : 'Putting it out'
    }
    if (this.station) return this.station.seated ? 'Seated' : 'Standing'
    if (this.action) return this.actionTime < 0 ? 'Slowing down' : actions[this.action]
    if (this.peer) return 'Close pass'
    if (this.speed < 0.15) return 'Yielding'
    if (this.p.rollator) return 'Walking frame'
    if (this.p.runner) return this.speed < 1.3 ? 'Easing off' : 'Jogging'
    if (this.escape && Math.abs(this.next.off - this.now.off) > .065) return 'Moving around crowd'
    if (this.passing) return 'Passing'
    if (this.crossingLane !== undefined && Math.abs(this.now.d) < 5.5) return 'Crossing diagonally'
    if (this.diagonal && Math.abs(this.next.off - this.now.off) > .075) return 'Walking diagonally'
    return 'Walking'
  }
  request(action: Action) {
    if (this.station || this.p.rollator) return
    this.endPass()
    if (this.actionTime >= 0 || !this.canStop) this.pending = action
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

  gap(other: Walker) {
    return this.dir * (other.center.pos[this.axis] - this.center.pos[this.axis])
  }

  get edgeDistance() {
    if (this.station) return Infinity
    const d = this.companion ? this.pairDistance(this.time) : this.center.pos[this.axis]
    const nose = this.p.rollator && d * this.dir > 0 ? frameReach : 0
    return ends[this.axis] - Math.abs(d) - nose
  }
  get opacity() {
    // The smoker returns directly to the pole, far from the edge fade.
    // Use his animation clock so pausing also freezes the return.
    if (this.p.smoker && this.station && this.trips > 0) return smooth(0, 1.3, this.smokerTime)
    return smooth(0.12, fadeLength, this.edgeDistance)
  }
  get canStop() {
    if (this.p.rollator || this.p.runner || this.p.kai || this.station || this.dialogue || this.opacity < 1) return false
    // A stopped phone reader must leave both transverse paths open.
    if (this.axis === 'z' && Math.abs(this.next.pos.z + this.dir * 0.5 - pairLane) < 1.85) return false
    return this.next.d < ends[this.axis] - fadeLength - 0.75
  }

  // Move the three contact frames together, including the planted shoe.
  // Invisible walkers keep their gait, stride phase, identity and event clock.
  private recycle(others: Walker[]) {
    const end = ends[this.axis]
    const exit = this.p.rollator ? end - frameReach : end
    if (this.next.d < exit - 0.2) return
    const d = this.companion ? this.pairDistance(this.time) : this.center.pos[this.axis] * this.dir
    if (d < exit) return
    if (this.p.smoker) {
      // Like the other walkers, cut only once clear of the visible block.
      this.station = smokerStation
      this.smokeStart = this.time
      this.phase = this.count = this.pace = this.momentum = this.passBoost = 0
      this.carry.set(0, 0, 0)
      this.passing = this.considered = null
      this.escape = this.diagonal = undefined
      this.burstAt = this.blockedAt = -Infinity
      this.steppingOut = this.obstruction = 0
      this.endPass()
      this.prev = this.plan(0, 0, 0, -1, -1)
      this.now = this.plan(0, 0, 0, 1, 0)
      this.next = this.plan(0, 0, 0, -1, 1)
      this.trips++
      this.forecast.reset()
      return
    }
    if (!this.p.runner && this.axis === 'x' && !this.dialogue) {
      // Don't reappear directly in the path of the outgoing jogger.
      // Stay beyond the fade until his committed step clears the entrance.
      const entrance = this.point(-end, this.lane)
      if (others.some(o => o.p.runner && this.dir !== o.dir &&
        Math.min(o.now.pos.distanceTo(entrance), o.next.pos.distanceTo(entrance)) < 1.5)) return
    }
    if (this.p.runner) {
      const { dir, lane } = nextRoute(this, others, end)
      this.dir = dir
      this.jogTarget = this.lane = lane
      const origin = -end - this.phase * this.p.step
      const side = this.now.side
      this.prev = this.plan(origin - this.p.step, lane, 1, -side, this.count - 1)
      this.now = this.plan(origin, lane, 1, side, this.count, this.prev)
      this.next = this.plan(origin + this.p.step, lane, 1, -side, this.count + 1, this.now)
      this.bank = 0
      this.trips++
      this.forecast.reset()
      return
    }
    // Rejoin the original lane. If another walker just entered, begin a
    // little farther back behind the facade, leaving a stride of headway.
    let start = this.companion ? d - 2 * end : Math.min(d - exit - end, -end + .025)
    const shift = this.companion ? 0 : this.lane - this.offset
    if (!this.companion) {
      for (const o of others) {
        if (o === this || o.station || o.axis !== this.axis) continue
        const lateral = Math.abs(o.offset - this.lane)
        const longitudinal = o.center.pos[this.axis] * this.dir
        if (o.dir === this.dir && lateral <= 1.15) start = Math.min(start, longitudinal - 1.85)
        // An oncoming walker can leave through this lane after a detour.
        // Start behind the facade with room for them to clear the entrance.
        if (o.dir !== this.dir && lateral < .89 && Math.abs(longitudinal - start) < 1.75) {
          start = Math.min(start, -end - 1.1, longitudinal - 1.15)
        }
      }
    }
    const translation = this.point(start - d, shift)
    for (const step of [this.prev, this.now, this.next]) {
      step.d += start - d
      step.off += shift
      step.pos.add(translation)
      step.print.add(translation)
    }
    this.trips++
    this.chooseCrossing(others)
    this.diagonal = this.escape = undefined
    this.searchAgainAt = this.time
    this.nextTurn = this.time + 2.4 + 2.6 * this.p.phase
    this.considered = null
    this.blockedAt = this.burstAt = -Infinity
    this.forecast.reset()
    this.passing = null
    this.endPass()
  }

  // Look through the next lane change without planning a speculative step.
  private preview(pos: V, yaw: number) {
    if (this.station || !this.next.move) return 0
    const { now, next, p } = this
    const at = pos[this.axis] * this.dir
    const stride = p.step * mix(0.56, 1, clamp(next.move))
    const bearing = (steps: number) => {
      const off = next.off + (next.off - now.off) * Math.min(steps - 1 + this.phase, 1.25)
      const point = this.point(at + steps * stride, off).sub(pos)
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
      const forecast = other.id === this.forecast.focus ? this.forecast.interest : 0
      const score = Math.max(
        clamp(threat + nearby * (0.24 * this.p.attention + obstacle)) *
          (involved ? 1 : 0.53 + 0.21 * this.p.attention),
        forecast * (.34 + .16 * this.p.attention),
      )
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
      // The companions occupy a wider crossing. Once they commit, leave
      // space for both of them before stepping through from the sidewalk.
      if (other.pairSide > 0 && this.axis === 'z') {
        const gap = this.lane - other.pairDistance(other.time)
        if (Math.abs(gap) < pairApproach && Math.abs(next.pos.z - pairLane) <= pairWidth) return false
      }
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
        if (closest.distanceToSquared(mid) < (0.17 * (this.p.foot + other.p.foot)) ** 2 && fraction > 0.001)
          return false
      }
      // A crouch projects the head and reaching hand forward. Leave
      // room in that direction without blocking a shoulder-to-shoulder pass.
      const atContact = next.pos.clone().sub(other.next.pos).normalize()
      const ahead = (w: Walker, sign: number) => {
        const extent = w.action === 'pickup' ? 0.21 : w.station || w.action === 'phone' ? 0.14 : 0.06
        return extent * Math.max(0, sign * atContact.dot(forward(w.next.yaw))) ** 2
      }
      const clearance = this.clearance + other.clearance + 0.064 + ahead(other, 1) + ahead(this, -1)
      // The rollator stays aligned with the lane. Reserve the front
      // wheels as well as the body along each relative motion segment.
      const frame = this.p.rollator ? this : other.p.rollator ? other : null
      const extension = frame && forward(frame.heading).multiplyScalar(
        (frame === this ? 1 : -1) * (frontAxle - .08),
      )
      let prev = path[0].clone().sub(other.center.pos)
      // A new reach can expand someone's reserved space during a step.
      // Always permit an escape that only increases the current separation.
      const limit = Math.min(clearance ** 2, prev.lengthSq() - 1e-8)
      // The other person may still be finishing a longer stride after our
      // landing. Reserve this footprint through both ends of double support.
      if (next.pos.distanceToSquared(other.next.pos) < limit) return false
      const frameLimit = extension ? Math.min(clearance ** 2,
        prev.clone().add(extension).lengthSq() - 1e-8) : 0
      if (extension && next.pos.clone().add(extension).distanceToSquared(other.next.pos) < frameLimit)
        return false
      for (let i = 1; i < path.length; i++) {
        const t = other.phase + (duration * i) / (6 * other.now.duration)
        const relative = path[i].clone().sub(pathAt(other.now, other.next, t).pos)
        const change = relative.clone().sub(prev)
        if (extension) {
          const wheel = prev.clone().add(extension)
          const t = clamp(-wheel.dot(change) / (change.lengthSq() + 1e-12))
          if (wheel.addScaledVector(change, t).lengthSq() < frameLimit) return false
        }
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
    const eta = clamp(gap / Math.max(0.35, speed - o.speed), 0.35, 2)
    const score = (side: number) => {
      const aim = o.next.off + side * (o.clearance + this.clearance + 0.086)
      const off = clamp(aim, low, high)
      let cost = Math.abs(this.now.off - off) + 14 * Math.abs(off - aim)
      const ours = this.point(this.now.d + speed * eta, off)
      for (const n of nearby) {
        if (n !== o) cost += 3 * Math.max(0, 1.15 - n.forecast.distanceTo(ours, eta))
      }
      return cost
    }
    return score(-1) < score(1) ? -1 : 1
  }

  // Look for an oncoming walker or two people converging in our path.
  // A third walker aims outside the whole pair, including the closing gap.
  private meetingAhead(nearby: Walker[], speed: number) {
    const { now, axis, dir } = this
    const lateral = axis === 'x' ? 'z' : 'x'
    const here = this.forecast.path[0]
    const partner = nearby.find(o => {
      if (o.station || o.axis !== axis || o.dir !== dir) return false
      const start = o.forecast.path[0]
      return Math.abs(start[axis] - here[axis]) < .7 && Math.abs(start[lateral] - here[lateral]) < 1.15
    })
    const centre = partner ? (here[lateral] + partner.forecast.path[0][lateral]) / 2 : now.off
    // People walking abreast choose the same side. Opposing flows keep
    // right if neither side has a clear advantage.
    const sideOf = (middle: number) => Math.abs(centre - middle) < .35 ? this.lateralSign : Math.sign(centre - middle)
    let single: Walker | undefined
    for (let i = 2; i < this.forecast.path.length; i++) {
      const at = (now.d + speed * i * interval) * dir
      for (const a of nearby) {
        const start = a.forecast.path[0]
        if (a.station || a === partner || (start[axis] - here[axis]) * dir <= 0) continue
        const first = a.forecast.path[i]
        if (Math.abs(first[axis] - at) > .9 || Math.abs(first[lateral] - now.off) > 1.2) continue
        const oncoming = a.axis === axis && a.dir !== dir
        if (oncoming && Math.abs(first[lateral] - now.off) < this.clearance + a.clearance + .14)
          single ??= a
        for (const b of nearby) {
          if (b === partner || a === b || b.station || a.axis !== b.axis) continue
          const other = b.forecast.path[0]
          if (a.dir === b.dir) {
            if (!oncoming || Math.abs(start[axis] - other[axis]) > .7) continue
          } else if ((other[a.axis] - start[a.axis]) * a.dir <= 0) continue
          const second = b.forecast.path[i]
          if (first.distanceToSquared(second) > 1.5 ** 2) continue
          const middle = (first[lateral] + second[lateral]) / 2
          if (Math.abs(middle - now.off) > .95) continue
          const width = Math.abs(first[lateral] - second[lateral]) / 2
          return { side: sideOf(middle), room: .82 + width, middle, partner }
        }
      }
    }
    if (!single) return
    const middle = single.forecast.path[0][lateral]
    return { side: sideOf(middle), room: .65, middle, partner }
  }

  private findOpening(nearby: Walker[], low: number, high: number, yielding: boolean) {
    const { now, p, time } = this
    const nearEdge = Math.abs(now.d) > ends[this.axis] - 2.1
    if (this.action || this.peer || this.callSide || yielding || (nearEdge && this.settled < .88)) {
      this.escape = undefined
      return
    }
    if (this.escape && time < this.escape.until && (time < this.searchAgainAt || now.move > .32)) {
      return this.escape
    }
    this.escape = undefined
    if (time < this.searchAgainAt) return
    const congestion = nearby.filter(o => {
      const ahead = this.gap(o)
      return ahead > -.4 && ahead < 2.8 && now.pos.distanceToSquared(o.now.pos) < 8
    })
    const speed = p.step * p.cadence / 60
    const committed = this.passing?.action || this.crossingLane !== undefined || this.diagonal
    const meeting = committed ? undefined : this.meetingAhead(nearby, speed)
    if (!meeting && (congestion.length < 2 || (this.obstruction < .28 && this.settled < .22))) return

    // Evaluate the approach, the opening and the space beyond it at the
    // same times as the other walkers' forecast. Test a slower entry as
    // well so someone crossing the gap can go first.
    this.searchAgainAt = time + (meeting ? .35 : .65 + .3 * p.phase)
    const lateral = this.axis === 'x' ? 'z' : 'x'
    const point = new V()
    const side = this.lateralSign
    let best = meeting ? -.25 : -.08
    for (const offset of [.58, -.58, 1.04, -1.04, 1.52, -1.52].map(offset => offset * side)) {
      const target = clamp(now.off + offset, low, high)
      const displacement = target - now.off
      if (Math.abs(displacement) < .34) continue
      if (meeting?.partner && displacement * meeting.side < 0) continue
      for (const pace of [1, .8, .56, .38]) {
        let score = .5 * pace - .12 * Math.abs(displacement) + .025 * Math.sign(offset * side)
        if (meeting) {
          const separation = (target - meeting.middle) * meeting.side
          score -= .35 * Math.max(0, meeting.room - separation)
        }
        let viable = true
        let quicken = pace === 1
        for (const seconds of [.45, .85, 1.25, 1.65, 2]) {
          const approach = clamp(seconds * .18 / (now.duration * Math.abs(displacement)))
          point[this.axis] = this.dir * (now.d + speed * pace * seconds)
          point[lateral] = mix(now.off, target, approach)
          for (const other of nearby) {
            const gap = other.forecast.distanceTo(point, seconds) - this.clearance - other.clearance
            // A closely packed start can still open up. Reject paths that
            // enter somebody's space after the first weight transfer.
            if (gap < (seconds < .5 ? -.1 : .005)) viable = false
            score -= .36 * Math.max(0, .44 - gap)
            // Check the earlier arrival too before committing to a burst.
            if (quicken && other.forecast.distanceTo(point, seconds / 1.2) <
                this.clearance + other.clearance + .10) quicken = false
            if (seconds > .85 && other.axis === this.axis && other.dir === this.dir && other.escape) {
              const shared = Math.abs(other.escape.target - target)
              const ahead = Math.abs(other.next.d - now.d - speed * pace * seconds)
              score -= .14 * smooth(.7, .2, shared) * smooth(1.65, .65, ahead)
            }
          }
        }
        if (!viable || score <= best) continue
        best = score
        this.escape = { target, pace, until: time + 2.4 + .4 * p.phase, quicken }
      }
    }
    if (this.escape) this.diagonal = undefined
    return this.escape
  }

  private chooseCrossing(others: Walker[]) {
    this.crossingLane = undefined
    if (this.axis !== 'x' || this.p.kai || this.p.rollator || this.p.runner || this.dialogue) return
    // Only consider a diagonal on a fresh trip from an outer lane.
    // Reserve the crossing for one diagonal at a time across both flows.
    if (Math.abs(this.lane) < 1.8 || noise(this.trips, this.p.seed + 945) < .88) return
    if (others.some(other => other.crossingLane !== undefined)) return
    this.crossingLane = -.35 * Math.sign(this.lane)
  }

  private diagonalTarget(nearby: Walker[], low: number, high: number, yielding: boolean) {
    const { p, now, time } = this
    if (this.action || this.peer || this.callSide || Math.abs(now.d) > ends[this.axis] - fadeLength - 2.5) {
      this.diagonal = undefined
      return
    }
    // Immediate passes and crosswalk yields take priority over a route change.
    if (this.passing || yielding) return
    if (this.diagonal && time >= this.diagonal.until) this.diagonal = undefined
    if (this.diagonal) return this.diagonal
    if (time < this.nextTurn || now.move < .62 || Math.abs(now.steer) > .12 || (this.axis === 'x' && now.d > 3)) return

    const attempt = this.turnsConsidered++
    this.nextTurn = time + 2.25 + .8 * noise(attempt, p.seed + 812)
    let density = 0
    for (const other of nearby) {
      if (other.station || this.gap(other) < -1.0) continue
      density += smooth(2.85, 1.5, now.pos.distanceTo(other.now.pos))
    }
    const pressure = smooth(.8, 2.5, density)
    const chance = mix(.012, .77, pressure)
    if ((1 + noise(attempt, p.seed + 1684)) * .5 >= chance) return

    const speed = p.step * p.cadence / 60
    const preferred = Math.sign(noise(attempt, p.seed + 5201)) || 1
    let best = -Infinity
    for (const direction of [preferred, -preferred]) {
      const target = clamp(now.off + direction * mix(1.18, 1.75, pressure), low, high)
      const displacement = Math.abs(target - now.off)
      if (displacement < (this.axis === 'x' ? .92 : .52)) continue
      const run = displacement / .48
      let clearance = Infinity
      for (const fraction of [.25, .5, .75, 1]) {
        const seconds = run * fraction / speed
        const point = this.point(now.d + run * fraction, mix(now.off, target, fraction))
        for (const other of nearby) {
          const distance = other.forecast.distanceTo(point, seconds)
          clearance = Math.min(clearance, distance - this.clearance - other.clearance)
        }
      }
      if (clearance < .12) continue
      const score = Math.min(1.3, clearance) + (direction === preferred ? .12 : 0)
      if (score <= best) continue
      best = score
      this.diagonal = { start: now.d, end: now.d + run, from: now.off, target, until: time + run / speed + 2.9 }
    }
    if (this.diagonal) this.nextTurn = this.diagonal.until + 2.2 + 2 * p.phase
    return this.diagonal
  }

  private navigate(nearby: Walker[]) {
    const { p, now } = this
    if (p.rollator) {
      // Follow a straight line on the outside of the crossing. Brake
      // for cross traffic instead of pivoting the wheels sideways.
      let pace = this.forecast.pace
      for (const o of nearby) {
        if (o.axis === this.axis || o.station) continue
        const crossing = o.gap(this)
        const room = this.gap(o) - frontAxle - this.clearance - o.clearance - .17
        // Hold back while a pedestrian is approaching the wheels. Once
        // the frame occupies the crossing, let the other person yield.
        if (room < -.24 || crossing < -.85 || crossing > .86 + 1.7 * o.speed) continue
        pace = Math.min(pace, clamp(room / p.step))
      }
      return { target: this.lane, low: this.lane, high: this.lane, pace, yielding: true }
    }
    // Keep shoulders inside the crosswalk and away from the corner
    // lights, trees and steps. Allow a little extra room for a close pass.
    const oncoming = nearby.some(
      (o) =>
        o.axis === this.axis &&
        o.dir !== this.dir &&
        !o.station &&
        Math.abs(o.next.off - now.off) < 1.3 &&
        Math.abs(this.gap(o)) < 2.65,
    )
    const detour = nearby.some((o) => o.lane === this.lane && o.action)
    const room = oncoming && !detour ? 0.54 : 0.84
    const main = this.axis === 'x' && !this.callSide && !p.smoker
    // Ease inward before the shop columns start at nine metres.
    const margin = this.callSide ? .26 : .78 - .09 * smooth(6.5, 8.4, Math.abs(now.d))
    const crossing = this.crossingLane === undefined ? this.lane :
      mix(this.lane, this.crossingLane, clamp((now.d + p.step + 5.5) / 11))
    const low = main ? clamp(crossing - room, -3.08, 3.08) : this.lane - margin
    const high = main ? Math.min(3.08, crossing + room) : this.lane + margin
    const speed = (p.step * p.cadence) / 60
    const driftAmount = this.crossingLane === undefined ? 1 : .28
    let target = crossing + driftAmount * (0.25 * drift(this.count * 0.17, p.seed + 15) + 0.26 * (p.phase - 0.5))
    target += clamp(this.forecast.offset, -.32, .32)
    let pace = this.forecast.pace
    let yielding = false
    let obstacle: Walker | null = null,
      nearest = Infinity
    for (const o of nearby) {
      if (o.station) continue
      const gap = this.gap(o)
      if (o.axis !== this.axis) {
        // Compare arrival times at the intersection of the two paths.
        // The later arrival shortens the approach, letting the other pass
        // ahead instead of swerving into the path of a third person.
        const cross = o.gap(this)
        if (o.p.rollator) {
          // The front axle reaches the intersection before its user.
          // When it has priority, hold the crossing path outside both
          // wheel tracks until the rear wheels have gone by.
          const front = cross - frontAxle - this.clearance - o.clearance - .17
          if (front < -.24 && cross > -.77 && gap > 0 && gap < 2.1) {
            pace = Math.min(pace, clamp((gap - .94) / p.step))
            yielding = true
          }
          continue
        }
        // A stopped sidewalk queue may be waiting on the walking frame
        // for several seconds. Try the clear side after yielding a moment.
        // The swept foot and body checks still guard every proposed step.
        if (this.axis === 'x' && this.settled > .9 && o.speed < .15 && !o.companion) continue
        // A stationary person has no crossing priority. Keep rounding
        // their footprint instead of abandoning the detour at the curb.
        if (this.escape && o.action && o.speed < .15 && gap > -.6 && gap < 1.85 && Math.abs(cross) < 1.35) {
          this.escape.until = Math.max(this.escape.until, this.time + now.duration * 2)
          this.searchAgainAt = this.time + now.duration
          continue
        }
        if (gap < 0 || gap > 3.4 || cross < -0.7 || cross > 3.4) continue
        // A crossing foot needs room beyond the torso. When both could
        // reach the intersection on their next step, give priority to the
        // person already closer to it. Keep the waiting foot in its lane.
        if (!o.companion && gap > cross && gap > 0.78 && cross < 1.19 && gap < 1.9) {
          // A committed step clearing the intersection lets us roll through
          // on a shortened stride. Still check the entire swept path below.
          const leaving = (o.next.pos[o.axis] - now.pos[o.axis]) * o.dir
          const release = .46 * smooth(.13, .76, leaving)
          pace = Math.min(pace, clamp((gap - 0.92) / p.step, release, 1))
          yielding = true
        }
        const arrival = gap / speed
        const otherArrival = cross / Math.max(0.35, o.speed)
        const delay = arrival - otherArrival
        if (delay > 0 || (delay === 0 && this.axis === 'z')) {
          const risk = smooth(1.18, 0.1, Math.abs(delay)) * smooth(3.4, 1.15, gap)
          pace = Math.min(pace, 1 - risk * 0.55)
        }
        continue
      }
      if (o.dir !== this.dir) {
        if (gap < -0.74 || gap > 3.25) continue
        const width = Math.abs(now.off - o.next.off)
        const risk = smooth(3.25, 1.15, gap) * smooth(1.04, 0.59, width)
        target += Math.sign(this.lane - o.lane) * risk * 0.32
        pace = Math.min(pace, 1 - risk * (0.29 - 0.17 * p.agility))
        continue
      }
      if (gap <= 0 || gap > 3.6 || Math.abs(o.next.off - now.off) > 1.21) continue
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
      const middle = (this.lane + this.peer.lane) * 0.5
      const side = Math.sign(this.lane - this.peer.lane)
      target = middle + side * (this.clearance + this.peer.clearance + 0.085) * 0.5 * turn
      pace = Math.min(pace, 1 - turn * (0.12 + 0.17 * p.patience))
    }
    // A route change may cross the usual passing corridor on the broad
    // crosswalk. Sidewalks retain their normal clearance from the curb.
    const turnLow = main ? Math.min(low, Math.max(-3.08, this.lane - 1.75)) : low
    const turnHigh = main ? Math.max(high, Math.min(3.08, this.lane + 1.75)) : high
    // Give a viable escape route priority over following a slow queue.
    // The committed-foot and swept-body checks still approve each step.
    const canLeaveQueue = this.settled > .88 &&
      !nearby.some(other => (other.p.rollator || other.companion) && Math.abs(this.gap(other)) < 2.6)
    const opening = this.findOpening(nearby, turnLow, turnHigh, yielding && !canLeaveQueue)
    if (opening) {
      const aim = clamp(opening.target, turnLow, turnHigh)
      return { target: aim, pace: opening.pace, low: turnLow, high: turnHigh, yielding: false, diagonal: true }
    }
    const diagonal = !p.smoker && !p.kai && this.crossingLane === undefined
      ? this.diagonalTarget(nearby, turnLow, turnHigh, yielding)
      : undefined
    if (diagonal) {
      const progress = clamp((now.d + p.step * 1.45 - diagonal.start) / (diagonal.end - diagonal.start))
      target = mix(diagonal.from, diagonal.target, progress)
      return { target, pace, low: turnLow, high: turnHigh, yielding, diagonal: true }
    }
    // Come back smoothly if a yield interrupts the route outside the usual lane.
    return { target: clamp(target, low, high), pace, low: Math.min(low, now.off), high: Math.max(high, now.off), yielding }
  }

  // Build over two footfalls, then take three to settle back to the
  // walker's preferred rhythm. Use the same envelope for the shared forecast.
  private boostAt(step: number) {
    if (step >= 5) return 0
    const ease = smooth(0, 2, step) * smooth(5, 2.25, step)
    return Math.min(this.peakBoost * ease, Math.max(0, 154 / this.p.cadence - 1))
  }

  private passingPace(move: number, yielding: boolean) {
    const { p, passing } = this
    if (this.considered !== passing) this.considered = null
    if (this.action || this.dialogue || this.peer || (this.escape && !this.escape.quicken)) {
      this.blockedAt = this.burstAt = -Infinity
      return 0
    }
    if (this.obstruction > .14 && this.now.move < .8) this.blockedAt = this.count
    if (yielding || move < .55 || this.forecast.pace < .85) {
      this.burstAt = -Infinity
      return 0
    }

    if (this.escape) {
      if (this.count - this.burstAt > 8 && move >= .95) {
        this.burstAt = this.count
        this.peakBoost = .14 + .08 * p.agility
      }
      return this.boostAt(this.count - this.burstAt + .5)
    }

    // Give a blocked walker a couple of steps to get out of the queue.
    // Decide once, only after they've started opening a passing lane.
    const recentlyBlocked = this.count - this.blockedAt <= 2
    if (passing && !this.considered && recentlyBlocked && this.count - this.burstAt > 8) {
      const width = this.passSide * (this.now.off - passing.next.off)
      const opening = width >= this.clearance + passing.clearance && move >= Math.max(.6, this.now.move - .06)
      if (!opening || this.gap(passing) < -.55) return 0
      this.considered = passing
      const event = this.encounters++
      const chance = .24 + .42 * (1 - p.patience) + .18 * p.agility
      if (.5 + .5 * noise(event, p.seed + 900) < chance) {
        this.burstAt = this.count
        this.peakBoost = .2 + .055 * p.agility + .05 * noise(event, p.seed + 901)
      }
    }
    return this.boostAt(this.count - this.burstAt + .5)
  }

  private advance(others: Walker[]) {
    this.prev = this.now
    this.now = this.next
    const { now, p } = this
    this.carry.set(0, 0, 0)
    ++this.count
    if (this.companion) {
      this.next = this.pairedStep(this.time + (1 - this.phase) * now.duration, -now.side, this.count, now)
      return
    }
    const range = p.runner ? 10 : 5
    const nearby = others.filter((o) => o !== this && o.now.pos.distanceToSquared(now.pos) < range ** 2)
    const course = p.runner ? jogCourse(this, nearby, this.jogTarget) : this.navigate(nearby)
    if (p.runner) this.jogTarget = course.target
    const { low, high } = course
    let { target, pace } = course
    const stopping = !!this.action
    const settling = stopping && now.move <= 0.65
    if (stopping) {
      // Brake over two contacts. The last short step absorbs the remaining
      // velocity, reaching zero just as the trailing shoe comes to rest.
      const waiting = this.action === 'phone' || this.action === 'look'
      const edge = clamp(this.lane + (now.off < this.lane ? -0.48 : 0.48), low, high)
      target = waiting && !settling ? edge : now.off
      pace = settling
        ? (settleDistance * now.velocity.length() * now.duration) / p.step
        : now.move * brakeStride(p)
    }
    const free = Math.min(1, now.move + 0.34 + 0.15 * p.agility)
    const move = Math.min(free, pace)
    const stride = p.rollator ? supportedStep(p, this.rhythmSeed, this.count, now.side).stride :
      p.step * (1 + 0.043 * drift(this.count * 0.38, p.seed + 4) + now.side * (p.asym * 0.2 + p.favor * 0.62))
    const passing = this.peer || this.passing
    const turning = 'diagonal' in course && course.diagonal
    const shift = p.runner ? .305 : turning ? .209 : passing ? 0.16 + 0.05 * p.agility : 0.102 + 0.039 * p.agility
    // Steer across several steps. A change of mind should first bring the
    // current side travel close to zero before setting off the other way.
    const last = now.off - this.prev.off
    const intent = (target - now.off) * (passing || turning ? 0.72 : 0.46)
    const steer = (change: number) => clamp(clamp(change, last - shift, last + shift), -shift, shift)
    const lateral = p.runner ? jogSteer(target - now.off, last, stride * move) :
      settling || course.yielding ? 0 : steer(intent + 0.25 * last)
    const stepSide = (offset: number) => {
      const closing = now.side * this.lateralSign * offset > 0
      if (!closing || p.runner) return offset
      const planted = now.print.clone().sub(now.pos)
      const room = 0.078 + Math.max(0, now.side * planted.dot(across(now.yaw - now.steer)))
      return clamp(offset, -room, room)
    }
    // His stride is set by the current stance, the duration at landing
    // belongs to the opposite leg and the next footfall.
    const landing = p.rollator ? this.count + 1 : this.count
    const candidate = (amount: number, offset: number) => {
      offset = stepSide(offset)
      const off = now.off + offset
      let distance = Math.sqrt(Math.max(0, (amount * stride) ** 2 - offset ** 2))
      // At toe-off a jogger still has a flight phase ahead. Constrain
      // reach there, not at the following landing as in a walking step.
      const reach = p.legs * (p.runner ? .84 : .411)
      let d = now.d
      for (let i = 0; i < 4; i++) {
        d = now.d + distance
        const excess = this.point(d, off).distanceTo(now.print) - reach
        if (excess <= 0.001) break
        distance = Math.max(0, distance - excess)
      }
      const power = Math.min(amount, Math.hypot(distance, offset) / stride)
      return this.plan(d, off, settling ? 0 : power, -now.side, landing, now)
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
    if (!stopping && !course.yielding) {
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
    // Shorten only the upcoming step. Keep normal foot reach and
    // check the reservation at the faster arrival time. A new
    // obstruction cancels the burst before trying the ordinary options.
    const boost = p.runner || p.rollator ? 0 : this.passingPace(move, course.yielding)
    if (boost > 0) options.unshift([move, lateral, boost])
    this.passBoost = 0
    const duration = now.duration
    for (const [amount, side, extra = 0] of options) {
      if (amount < 0.06 || (move < 0.06 && now.side * this.lateralSign * side > 0)) continue
      now.duration = duration / (1 + extra)
      const proposed = candidate(amount, clamp(side, -stride * amount, stride * amount))
      const brake = this.easeApproach(proposed, nearby)
      const blocked = extra > 0 && (brake > .18 || proposed.move < .45)
      if (!blocked && (settling || proposed.move > 0.04) && this.clear(proposed, nearby)) {
        this.passBoost = extra
        // Preserve the fractional tick carried over from the last contact.
        this.phase *= 1 + extra
        // Only a loss imposed by traffic counts. Ignore short strides on
        // a voluntary stop or the natural ramp back up to speed.
        const lost = 1 - amount / free
        this.obstruction = stopping ? 0 : Math.max(0.83 * brake, smooth(0.035, 0.7, lost))
        this.next = proposed
        return
      }
      if (extra) {
        now.duration = duration
        this.burstAt = -Infinity
      }
    }
    // When a sudden stop has boxed us against one edge, plant diagonally
    // back into the free lane once, then complete the pass on that side.
    if (p.runner && now.move < .3) {
      // A stopped pair can leave neither forward step open. Shift the
      // unweighted foot back and away to let the oncoming person through.
      for (const side of [Math.sign(target - now.off) || 1, -Math.sign(target - now.off) || -1]) {
        const off = clamp(now.off + side * .16, low, high)
        const escape = this.plan(now.d - .18, off, .18, -now.side, this.count)
        if (this.clear(escape, nearby)) {
          this.next = escape
          return
        }
      }
    }
    if (!stopping && !course.yielding && this.passing && this.count >= this.steppingOut && now.move < 0.3) {
      const lateral = steer(clamp(now.off + shift * this.passSide, low, high) - now.off)
      if (now.side * this.lateralSign * lateral < -0.11) {
        const off = now.off + lateral
        const d = now.d - 0.145
        const proposed = this.plan(d, off, 0.18, -now.side, this.count)
        if (this.clear(proposed, nearby)) {
          this.steppingOut = this.count + 6
          this.obstruction = 1
          this.next = proposed
          return
        }
      }
    }
    // When both lanes are blocked for several contacts, step back
    // with the free foot to let the first person through.
    if (!stopping && !p.rollator && !p.runner && !this.peer && this.settled > .97 &&
        this.count >= this.steppingOut && !now.move && !this.prev.move) {
      const side = -now.side * this.lateralSign
      const off = clamp(now.off + side * .15, low, high)
      const back = this.plan(now.d - .13, off, .18, -now.side, this.count)
      if (Math.abs(off - now.off) <= .16 && this.clear(back, nearby)) {
        this.steppingOut = this.count + 4
        this.next = back
        return
      }
    }
    // If another walker closes the gap, keep the planted shoe fixed.
    // Pass the remaining momentum to the torso for this weight transfer.
    this.carry.copy(now.velocity)
    this.obstruction = stopping ? 0 : 1
    now.velocity.set(0, 0, 0)
    this.next = this.plan(now.d, now.off, 0, -now.side, landing)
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
    const free = natural && !p.rollator && !p.runner && !this.station && !this.pairSide && !this.callSide && !p.bag && !this.action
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
    if (others.length) {
      if (this.time >= this.forecast.refreshAt) forecastTraffic(others, this.time)
    } else if (this.forecast.refreshAt) this.forecast.reset()
    this.time += dt
    if (this.approach) this.followApproach()
    if (this.callSide && this.dialogue) {
      const phrase = phoneCall(this.time, this.callSide, this.p.seed)
      // Ease jaw motion between syllables, especially on a short reply.
      phrase.jaw = mix(this.dialogue.jaw, phrase.jaw, 1 - Math.exp(-dt * 22))
      this.dialogue = phrase
    }
    if (this.companion) {
      this.dialogue = conversation(this.time, this.pairSide, this.p.seed + this.companion.p.seed)
      // Both companions shorten their next stride for the same crossing
      // pedestrian. Only the travel clock slows, never their conversation.
      if (this.pairSide > 0) {
        let brake = 0
        for (const o of others) {
          if (o.axis !== 'z') continue
          const gap = o.lane - this.pairDistance(this.time)
          if (gap < pairApproach || gap > 3.5) continue
          const cross = (this.lane - o.center.pos.z) * o.dir
          const after = (this.lane - o.next.pos.z) * o.dir
          if (cross > -pairWidth && after <= pairWidth) {
            brake = Math.max(brake, smooth(3.5, pairApproach + 0.12, gap))
          }
        }
        this.pairDelay += dt * brake
        this.companion.pairDelay = this.pairDelay
      }
    }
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
    const { left, right } = this.forecast
    // Start shifting the upper body before the gap closes. Opposite
    // demands cancel the lean but still draw in both elbows.
    this.brace = mix(this.brace, left - right, 1 - Math.exp(-dt * 7))
    const anticipation = .53 * (left - right)
    const turn = mix(anticipation, this.closeGoal, smooth(0, .5, Math.abs(this.closeGoal))) *
      (1 - 0.88 * Math.min(...this.tuck))
    this.shoulderTurn = mix(this.shoulderTurn, turn, 1 - Math.exp(-dt * 14))
    const follow = (this.shoulderTurn - this.caution) * (1 - Math.exp(-dt * 11))
    this.caution += clamp(follow, -3.1 * dt, 3.1 * dt)
    // A newly noticed passer changes the target immediately. The upper
    // arm follows the shoulder with a short lag, avoiding a wrist jerk.
    for (let i = 0; i < 2; i++) {
      const target = Math.max(this.tuck[i], i ? this.caution : -this.caution, .58 * (i ? left : right))
      this.armTuck[i] = mix(this.armTuck[i], target, 1 - Math.exp(-dt * 17))
    }
    // The trunk and arms carry speed through a change of stride. Use
    // two time scales so braking and restarting also have a direction.
    const speed = this.speed
    const pace = clamp((60 * speed) / (this.p.step * this.p.cadence), 0, 1 + this.passBoost)
    if (this.p.runner) {
      // Lean into the lateral acceleration, then unwind as the feet
      // redirect the momentum back along the lane.
      const turn = this.next.steer - this.now.steer
      const lean = Math.atan2(speed * turn, 9.81 * this.now.duration)
      this.bank = mix(this.bank, clamp(lean, -.18, .18), 1 - Math.exp(-dt * 9))
    }
    this.effort = mix(this.effort, this.passBoost, 1 - Math.exp(-dt * 6))
    this.pace = mix(this.pace, pace, 1 - Math.exp(-dt * 10))
    this.momentum = mix(this.momentum, this.pace, 1 - Math.exp(-dt * (3.65 + 1.6 * this.p.agility)))
    this.settled = mix(this.settled, speed < 0.15 ? 1 : 0, 1 - Math.exp(-dt * (2.7 + 2 * this.p.agility)))
    this.updateHands(dt * (1.36 + 0.39 * this.p.agility))
    if (this.station) {
      if (this.p.smoker && this.smokerTime >= finish.walk) this.leavePole(others)
      return
    }
    this.recycle(others)
    if (this.station) return
    if (this.pending && !this.action && this.canStop) {
      this.action = this.pending
      this.pending = null
    }
    if (this.automatic && !this.action && !this.peer && this.time >= this.nextEvent) {
      const choice = noise(this.count, this.p.seed + 326)
      const droppedObject = (this.id === 1 && this.time < 3) || choice > 0.93
      const rush = 0.65 * (1 - this.p.patience) - 0.35 * this.p.attention
      const event = droppedObject ? 'pickup' : choice < -0.43 || choice + rush > 0.22 ? 'phone' : 'look'
      // Keep the entrances clear and leave time for a complete stop in view.
      const crowded = others.some(o => {
        if (o === this) return false
        if (o.now.pos.distanceToSquared(this.now.pos) < 1.6) return true
        // Defer discretionary stops in front of an approaching frame.
        if (!o.p.rollator) return false
        const ahead = o.gap(this)
        return ahead > 0 && ahead < 3.6 && Math.abs(this.next.pos.z - o.lane) < 1.28
      })
      const busy =
        crowded ||
        !this.canStop ||
        Math.abs(this.next.d) > 3.65 ||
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
        a.p.rollator || b.p.rollator || a.p.runner || b.p.runner || a.p.kai || b.p.kai ||
        a.station ||
        b.station ||
        a.dialogue ||
        b.dialogue ||
        a.speed < 0.3 ||
        b.speed < 0.3 ||
        a.axis !== b.axis ||
        Math.abs(a.lane - b.lane) > 1.8 ||
        a.dir === b.dir ||
        a.action ||
        b.action ||
        a.peer ||
        b.peer
      )
        continue
      const gap = a.gap(b)
      if (gap < 2.3 || gap > 12.5 || a.opacity < 0.8) continue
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
        Math.abs(a.offset - b.offset)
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
      if (a === b || a.axis !== b.axis || a.lane !== b.lane || a.dir !== b.dir) continue
      if (a.p.rollator || a.p.runner || a.station || a.companion || !b.canStop || a.peer || b.peer || a.action || b.action) continue
      const gap = a.gap(b)
      if (gap < 2.3 || gap > 6.8 || a.speed < 0.59) continue
      // Aim to draw level during the reach. The person in front finishes
      // their current stride and takes a shorter braking step first.
      const speed = (a.p.step * a.p.cadence) / 60
      const finish = b.now.duration * (1 - b.phase)
      const eta = (gap + b.speed * finish + brakeStride(b.p) * (1 + finalLead) * b.p.step) / speed
      const between = crowd.some(
        (n) => n !== a && n !== b && !n.companion && n.lane === a.lane && a.gap(n) > 0 && a.gap(n) < gap,
      )
      // Choose an approach with room to pass when the staged pickup
      // begins. A third walker may be approaching from the opposite side.
      const opposing = crowd.some(n => {
        if (n === a || n === b || n.station || n.axis !== a.axis || n.dir === a.dir) return false
        const ahead = a.gap(n)
        return ahead > 0 && ahead < gap + n.speed * eta && Math.abs(n.offset - a.offset) < 1.1
      })
      const cost =
        Math.abs(eta - (2.95 + finish)) +
        Math.abs(a.offset - b.offset) * 0.65 +
        Math.max(0, Math.abs(b.next.d) - 2.1) * 1.1 +
        Math.max(0, 1.02 - speed) * 2 +
        (a.avoiding ? 0.65 : 0) +
        (between ? 5 : 0) +
        (opposing ? 3 : 0) +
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
