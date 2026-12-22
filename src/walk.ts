import { Vector3 as V, Quaternion as Q, Euler } from 'three'
import { identity, clamp, drift, mix, noise, smooth, type Person } from './identity'
import { Motion, type Sample } from './motion'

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

export class Walker {
  readonly original: number
  readonly motion: Motion
  target: Person
  private changing = false
  setGait(style: number) {
    this.target = identity(this.p.seed, this.p.face, style)
    this.changing = true
  }
  adjust(key: 'cadence' | 'step', value: number) {
    this.target[key] = value
    this.changing = true
  }
  radius: number
  dir: number
  prev: Step
  now: Step
  next: Step
  phase: number
  time = 0
  count = 0
  private wait = 0
  private restAt = Infinity
  private passing = 0
  constructor(
    readonly p: Person,
    readonly id: number,
  ) {
    this.original = p.style
    this.motion = new Motion(p)
    this.target = { ...p }
    this.radius = [0, 1, 4, 5].includes(id) ? 1.94 : 0.68
    this.dir = this.radius > 1 ? 1 : -1
    const back = [2, 3, 4, 5].includes(id)
    const x = [0.64, -1.86, -2.87, 1.43, 2.27, -1.62, 2.59, -2.0][id]
    this.phase = id === 0 ? 0.022 : p.phase
    const d = (back ? 2 * edge + pi * this.radius : 0) + edge + (back ? -x : x) - this.phase * p.step
    const side = id % 2 === 0 ? -1 : 1
    this.prev = this.plan(d - p.step, 0, 1, -side, -1)
    this.now = this.plan(d, 0, 1, side, 0, this.prev)
    this.next = this.plan(d + p.step, 0, 1, -side, 1, this.now)
    this.restAt =
      this.now.d +
      (2 * edge + pi * this.radius) -
      (this.now.d % (2 * edge + pi * this.radius)) -
      0.11 +
      0.18 * (p.phase - 0.5) +
      (id % 3) * (2 * edge + pi * this.radius)
  }
  private plan(d: number, off: number, move: number, side: number, n: number, from?: Step): Step {
    const p = this.p
    const path = route(d, this.radius, this.dir, off)
    const width = mix(0.19, p.width, move) + 0.013 * move * noise(n * 0.74, p.seed + 1)
    const lead = p.step * move * (0.503 + 0.012 * noise(n, p.seed))
    const arc = this.radius + off
    const ahead = remapDistance(remapDistance(d, this.radius, arc) + lead, arc, this.radius)
    const print = route(ahead, this.radius, this.dir, off)
    const angle = print.yaw + side * (p.out + 0.025 * move * noise(n, p.seed + 2))
    print.pos.addScaledVector(across(print.yaw), width * 0.5 * side)
    const duration = (60 / p.cadence) * (1 + 0.038 * drift(0.42 * n, p.seed + 3) + side * p.asym * 0.28)
    // Store a shared tangent at each footfall. The next step can then change
    // length or direction without changing the velocity at this contact.
    const velocity = new V()
    let yawRate = 0
    if (from && d < this.restAt - 0.06) {
      const speed = path.pos.distanceTo(from.pos) / from.duration
      const lateral = (-this.dir * (off - from.off)) / from.duration
      velocity.copy(forward(path.yaw)).multiplyScalar(Math.sqrt(Math.max(0, speed ** 2 - lateral ** 2)))
      velocity.addScaledVector(across(path.yaw), lateral * 0.72)
      const heading = (s: number) => route(s, this.radius, this.dir, off).yaw
      yawRate = (delta(heading(d - 0.3), heading(d + 0.3)) * (d - from.d)) / (0.6 * from.duration)
    }
    return { ...path, velocity, yawRate, d, off, move, side, print: print.pos, angle, duration }
  }
  private advance(others: Walker[]) {
    this.prev = this.now
    this.now = this.next
    const { p, now } = this
    ++this.count
    let space = Infinity
    let pass = 0
    const lap = 2 * (2 * edge + pi * this.radius)
    // Yield behind another walker, then pass on the outside. Keep the inner
    // track free when being passed, including while waiting at the curb.
    for (const other of others) {
      if (other === this || other.dir !== this.dir) continue
      const gap = wrap(other.distance - now.d, lap)
      if (
        gap > 0 &&
        gap < 2.75 &&
        other.offset < 0.3 &&
        (other.speed < (p.step * p.cadence) / 60 || gap < 1.3)
      )
        pass = Math.max(pass, smooth(2.75, 1.2, gap))
      if (gap > -0.95 && gap <= 0 && this.passing > 0.5 && other.offset < 0.28) pass = 1
    }
    this.passing = mix(this.passing, pass, pass > 0 ? 0.85 : 0.46)
    const sideShift =
      drift(this.count * 0.26, p.seed + 15) * 0.056 + this.passing * (this.radius < 1 ? 0.653 : 0.7)
    let off = now.off + clamp(sideShift - now.off, -0.163, 0.163)
    for (const other of others) {
      if (other === this || other.dir !== this.dir) continue
      const gap = wrap(other.distance - now.d, lap)
      if (Math.abs(gap) < 0.73 && Math.abs(now.off - other.offset) > 0.32) {
        if (now.off > other.offset) off = Math.max(off, Math.min(0.71, other.offset + 0.58))
        else off = Math.min(off, Math.max(-0.06, other.offset - 0.58))
      }
      if (gap <= 0 || gap > 2) continue
      const apart = Math.min(Math.abs(off - other.next.off), Math.abs(off - other.offset))
      if (apart < 0.55) {
        const free = Math.max(0, gap - 0.72)
        // Brake before reaching the last available step behind a slower person.
        space = Math.min(space, free, (free + other.speed * now.duration) * 0.58)
      }
    }
    const spacing = clamp(space / p.step)
    const bend = Math.abs(delta(now.yaw, route(now.d + p.step, this.radius, this.dir, off).yaw))
    const curve = 1 / (1 + bend * 0.42)
    const rest = this.restAt - now.d
    const stop = rest <= 0.06
    const slow = clamp(rest / (p.step * 1.5), 0.4, 1)
    const move = stop ? 0 : Math.min(spacing, slow, curve, now.move + 0.41)
    const length =
      p.step * move * (1 + 0.037 * drift(this.count * 0.38, p.seed + 4) + now.side * p.asym * 0.2)
    // Limit travel in world space on bends and during acceleration. Leave
    // sufficient reach behind the pelvis for the trailing foot to push off.
    let distance = stop ? 0 : Math.min(rest, length, space)
    const targetOff = stop ? now.off : now.off + clamp(off - now.off, -0.05 - 0.24 * move, 0.05 + 0.24 * move)
    const maxRear = Math.min(p.step * 0.504, p.legs * (0.406 - 0.052 * bend))
    for (let i = 0; i < 4 && distance > 0; i++) {
      const target = route(now.d + distance, this.radius, this.dir, targetOff).pos
      const excess = Math.max(target.distanceTo(now.pos) - length, target.distanceTo(now.print) - maxRear)
      if (excess < 0.002) break
      distance *= clamp(1 - excess / length, 0.55, 0.99)
    }
    this.next = this.plan(now.d + distance, targetOff, move, -now.side, this.count + 1, now)
    if (stop && now.move === 0 && this.prev.move === 0) {
      this.wait = 0.42 + 0.82 * p.phase
      this.restAt += lap * (2 + (this.id % 2))
    }
  }
  get distance() {
    // Ease the root out of standing and into the last short step at a stop.
    const t = this.phase
    const enter = this.now.move < 0.05 ? t * t * (2 - t) : t
    const u = this.next.d >= this.restAt - 0.06 ? enter + enter * enter * (1 - enter) : enter
    const r = this.radius + (this.now.off + this.next.off) * 0.5
    const start = remapDistance(this.now.d, this.radius, r)
    const end = remapDistance(this.next.d, this.radius, r)
    return remapDistance(mix(start, end, u), r, this.radius)
  }
  get offset() {
    return mix(this.now.off, this.next.off, mix(this.phase, smooth(0, 1, this.phase), 0.58))
  }
  get speed() {
    return (this.next.d - this.now.d) / this.now.duration
  }
  get center() {
    const { now, next, phase: t } = this
    const u = smooth(0, 1, t)
    const a = t * (1 - t) ** 2 * now.duration
    const b = (t - 1) * t ** 2 * now.duration
    const pos = now.pos
      .clone()
      .lerp(next.pos, u)
      .addScaledVector(now.velocity, a)
      .addScaledVector(next.velocity, b)
    const yaw = mix(now.yaw, next.yaw, u) + now.yawRate * a + next.yawRate * b
    return { pos, yaw }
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
    const waiting = Math.min(dt, this.wait)
    this.wait -= waiting
    dt -= waiting
    this.phase += dt / this.now.duration
    if (this.phase >= 1) {
      this.phase = ((this.phase - 1) * this.now.duration) / this.next.duration
      this.advance(others)
    }
  }
}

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
    (0.79 * (0.56 + 0.44 * stride) * Math.max(0, angle) * roll + 0.76 * stride * Math.min(0, angle) * landing)
  const toePitch = pitch > 0 ? pitch * smooth(0, 0.55, u) : pitch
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

export function kneeAt(hip: V, ankle: V, pole: V, p: Person) {
  const axis = ankle.clone().sub(hip)
  const d = axis.length()
  axis.divideScalar(d)
  pole.addScaledVector(axis, -axis.dot(pole)).normalize()
  const mid = (d * d + p.thigh * p.thigh - p.shin * p.shin) / (2 * d)
  return hip
    .clone()
    .addScaledVector(axis, mid)
    .addScaledVector(pole, Math.sqrt(Math.max(0, p.thigh ** 2 - mid ** 2)))
}

export function pose(w: Walker) {
  const { p, time: t, phase: u, now, next, prev } = w
  const { pos, yaw } = w.center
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
    0.004 * slow(11) +
    (1 - drive) * 0.029 * slow(29, 0.39)
  const surge = motion.surge * 0.58 * energy
  const pelvis = pos.clone().addScaledVector(across(yaw), shift).addScaledVector(forward(yaw), surge)
  const tilt = motion.hipRoll * (p.roll / 0.086) * drive + 0.018 * slow(31, 0.42) * (1 - drive)
  const pelvisQ = rot(yaw + motion.hipYaw * (p.twist / 0.11) * energy, 0.04 + motion.lean * drive, tilt)
  const hips = sides.map((s) => new V(p.hip * s, 0, 0).applyQuaternion(pelvisQ))
  const feet = sides.map((s) => footPose(w, s, motion))
  const rise = motion.rise * (p.rise / 0.044) * drive
  let y = p.legs * 0.992 + sole * p.foot - 0.006 + (rise - 0.017 * drive) * reach
  for (let i = 0; i < 2; i++) {
    const foot = feet[i]
    const offset = hips[i].clone().add(pelvis).sub(foot.ankle)
    // Airborne, preserve knee flexion by lifting the shoe. During load
    // transfer the planted shoe takes priority and the pelvis gives way.
    const bend = 2 * p.thigh * p.shin * (1 - cos(foot.flex))
    const lengthSq = (p.legs * 0.996) ** 2 - foot.free * bend
    const maxHeight = Math.sqrt(Math.max(0, lengthSq - offset.x ** 2 - offset.z ** 2)) - offset.y
    const correction = smoothMax(0, y - maxHeight, 0.038)
    const lift = foot.free * correction
    foot.ankle.y += lift
    foot.joint.y += lift
    foot.contact.y += lift
    y -= correction - lift
  }
  pelvis.y = y

  const breath = sin(1.68 * t + p.seed) * 0.003
  const sway = motion.sway * drive - 0.092 * headLead * drive
  const pitch =
    p.lean * (0.6 + 0.4 * drive) + 0.052 * (tempo - 1) * drive + 0.021 * slow(12, 0.4) + motion.lean * drive
  const twist = motion.chestYaw * energy * (1 + 0.1 * slow(33))
  const chestQ = rot(yaw + twist + 0.024 * slow(13) + 0.115 * headLead, pitch, motion.chestRoll * drive)
  const spine = pelvis
    .clone()
    .add(new V(0, p.trunk * 0.34, 0).applyQuaternion(rot(yaw, pitch * 0.58, sway * 0.55)))
  const chest = spine.clone().add(new V(0, p.trunk * 0.66 + breath, 0).applyQuaternion(rot(yaw, pitch, sway)))
  const glance = slow(25, 0.4)
  const headQ = rot(
    yaw +
      0.48 * headLead +
      motion.look * drive +
      0.036 * slow(16) +
      0.68 * glance * smooth(0.31, 0.73, Math.abs(glance)),
    p.gaze + motion.nod * drive + 0.042 * slow(17, 0.35),
    sway * 0.28 + 0.027 * slow(18, 0.43),
  )
  const head = chest
    .clone()
    .add(new V(0, 0.149 * p.scale, 0.035 * p.scale).applyQuaternion(rot(yaw, pitch * 0.57, sway * 0.3)))
  head.y -= 0.18 * rise
  const limbs = sides.map((s, i) => {
    const hip = hips[i].add(pelvis)
    const foot = feet[i]
    const knee = kneeAt(hip, foot.ankle, forward(yaw + s * p.out * 0.5), p)
    const shoulder = new V(s * p.shoulder, -0.014, 0.009).applyQuaternion(chestQ).add(chest)
    const holding = p.bag && s === 1
    const side = s > 0 ? 'Left' : 'Right'
    const arm = motion[`${side}Upper`]
    const fore = motion[`${side}Fore`]
    const armPhase = ((arm - 0.14) * drive) / 0.27
    const amplitude = (p.swing / 0.29) * energy * (1 + s * p.asym + 0.11 * slow(19 + i))
    const armPitch = holding
      ? 0.24 + 0.026 * armPhase
      : 0.14 + (arm - 0.14) * amplitude + 0.025 * slow(21 + i)
    const flare = mix(s * 0.13, motion[`${side}UpperSide`], drive * 0.72) + s * p.bend + 0.016 * slow(27 + i)
    const upperQ = rot(yaw + (holding ? twist : 0), armPitch, holding ? s * 0.039 : flare)
    const elbow = shoulder.clone().add(new V(0, -p.arm, 0).applyQuaternion(upperQ))
    const flex = holding
      ? 2.49
      : mix(p.flex, (arm - fore) * 0.8 + (p.flex - 0.19) * 0.55, drive) + 0.044 * slow(23 + i)
    const foreSide = mix(-s * 0.055, motion[`${side}ForeSide`], drive * 0.68)
    const foreQ = rot(
      yaw + (holding ? twist - s * 0.29 : 0),
      armPitch - flex,
      holding ? -s * 0.059 : foreSide,
    )
    const wrist = elbow.clone().add(new V(0, -p.forearm, 0).applyQuaternion(foreQ))
    const handQ = foreQ
      .clone()
      .multiply(
        rot(-s * 0.21, (holding ? -0.68 : 0.11) + 0.078 * s * sin(wave - 0.43 - p.lag) * drive, 0.065 * s),
      )
    const curl = holding ? 1.04 : 0.34 - 0.16 * armPhase + 0.14 * slow(32 + i)
    return { hip, knee, foot, shoulder, elbow, wrist, upperQ, foreQ, handQ, curl }
  })
  return { pos, yaw, pelvis, pelvisQ, spine, chest, chestQ, head, headQ, limbs }
}
export type Pose = ReturnType<typeof pose>
