import { cast, chin, crown } from '../src/identity'
import { Motion } from '../src/motion'
import { Walker, pose, heel, ball, toe, sole } from '../src/walk'
import { Vector3 as V } from 'three'

const dt = 1 / 120
const accelerations: number[] = []
let slip = 0,
  lengthError = 0,
  minY = 0,
  peak = 0,
  near = 10,
  worst = ''
let trips = 0,
  count = 0,
  frames = 0
for (let seed = 1; seed <= 13; seed++) {
  const crowd = cast(seed).map((p, i) => new Walker(p, i))
  for (const { p } of crowd) {
    const stature = sole * p.foot + p.legs + p.trunk + p.earRise + crown * p.headScale
    const heads = stature / ((crown - chin) * p.headScale)
    if (Math.abs(stature - p.height) > 1e-6 || heads < 7.1 || heads > 8.1)
      throw Error('Head or torso out of proportion')
  }
  const poses = crowd.map(pose)
  const velocities = crowd.map(() => [new V(), new V()])
  count += crowd.length
  // Leave time for a full crossing when the route includes a diagonal.
  for (let n = 0; n < dt ** -1 * (seed === 1 ? 90 : 25); n++) {
    for (const w of crowd) {
      const anchor = w.now.pos
      const before = anchor.clone()
      const trip = w.trips
      const opacity = w.opacity
      w.tick(dt, crowd)
      if (w.trips === trip) continue
      trips++
      if (opacity !== 0 || w.opacity !== 0 || w.edgeDistance > 0.1) throw Error('Visible return to start')
      // Measure joint continuity in the same coordinate frame on both
      // sides of the reset. The planted footprint moves with the route.
      const shift = anchor.clone().sub(before)
      if (shift[w.axis] * w.dir > -17) throw Error('Failed to return to the opposite facade')
      for (const limb of poses[w.id].limbs) {
        limb.knee.add(shift)
        limb.foot.contact.add(shift)
      }
    }
    for (const w of crowd) {
      const a = pose(w),
        b = poses[w.id],
        p = w.p,
        f = p.foot
      const heading = w.axis === 'x' ? Math.sin(a.yaw) : Math.cos(a.yaw)
      if (heading * w.dir < 0.9) throw Error('Walker turned off their one-way path')
      poses[w.id] = a
      frames++
      const neckLength = Math.hypot(p.earRise - p.neckRise, p.headSet - p.neckSet)
      if (Math.abs(a.neck.distanceTo(a.head) - neckLength) > 0.01) throw Error('Excessive neck stretch')
      for (const o of crowd) if (o !== w) near = Math.min(near, a.pos.distanceTo(o.center.pos))
      for (let i = 0; i < 2; i++) {
        const { foot, hip, knee, shoulder, elbow, wrist } = a.limbs[i]
        const last = b.limbs[i]
        const lengths = [
          hip.distanceTo(knee) - p.thigh,
          knee.distanceTo(foot.ankle) - p.shin,
          shoulder.distanceTo(a.chest) - Math.hypot(p.socket, 0.014, p.shoulderSet),
          elbow.distanceTo(shoulder) - p.arm,
          wrist.distanceTo(elbow) - p.forearm,
        ]
        lengthError = Math.max(lengthError, ...lengths.map(Math.abs))
        const velocity = knee.clone().sub(last.knee).divideScalar(dt)
        const previous = velocities[w.id][i]
        if (n > 0) accelerations.push(velocity.distanceTo(previous) / dt)
        previous.copy(velocity)
        const jointSpeed = velocity.length()
        if (jointSpeed > peak) {
          peak = jointSpeed
          worst = [seed, w.id, w.count, w.phase, i].join(',')
        }
        const point = (z: number) => new V(0, -sole * f, z * f).applyQuaternion(foot.q).add(foot.ankle)
        const tip = new V(0, 0, (toe - ball) * f).applyQuaternion(foot.toeQ).add(foot.joint)
        minY = Math.min(minY, point(heel).y, foot.joint.y, tip.y)
        if (foot.planted && last.foot.planted && last.foot.pivot === foot.pivot) {
          slip = Math.max(slip, point(foot.pivot).distanceTo(last.foot.contact))
        }
        if (!Number.isFinite(a.head.length() + wrist.length() + knee.length() + tip.length()))
          throw Error('Non-finite pose')
      }
    }
  }
}
// A speed limit alone misses sudden direction changes as the leg straightens.
accelerations.sort((a, b) => a - b)
const kneeAcceleration99 = accelerations[Math.floor(0.99 * accelerations.length)]
if (trips < count) throw Error('Missing pedestrian returns')
console.log({ count, frames, trips, slip, minY, lengthError, peak, worst, near, kneeAcceleration99 })
if (slip > 0.005 || minY < -0.0001 || lengthError > 1e-5) throw Error('Invalid walk')
if (near < 0.5 || peak > 6.5) throw Error('Crowd separation or joint continuity regression')
if (kneeAcceleration99 > 38) throw Error('Abrupt knee acceleration')

// Give every build the same empty straight crossing. Sample both legs
// through weight transfer, away from short evasive steps and turns.
const strike: number[] = [], support: number[] = [], sway: number[] = []
let headEnergy = 0, samples = 0
const mean = (a: number[]) => a.reduce((sum, n) => sum + n, 0) / a.length
for (let seed = 1; seed <= 5; seed++) {
  for (const p of cast(seed)) {
    const w = new Walker(p, 0)
    w.automatic = false
    w.setHands('Free swing', true)
    let last = pose(w), velocity: V | undefined
    const offsets: number[] = []
    while (w.time < 3) {
      w.tick(dt, [])
      if (Math.abs(w.next.yaw - w.now.yaw) > 0.1) break
      const frame = pose(w)
      offsets.push(frame.pelvis.z - frame.pos.z)
      const { hip, knee, foot } = frame.limbs[w.now.side < 0 ? 0 : 1]
      const flex = knee.clone().sub(hip).angleTo(foot.ankle.clone().sub(knee)) * 180 / Math.PI
      if (w.phase < 0.035) strike.push(flex)
      if (Math.abs(w.phase - 0.65) < 0.04) support.push(flex)
      const v = frame.head.clone().sub(last.head).divideScalar(dt)
      if (velocity) {
        headEnergy += v.distanceToSquared(velocity) / (dt * dt)
        samples++
      }
      velocity = v
      last = frame
    }
    sway.push(Math.max(...offsets) - Math.min(...offsets))
  }
}
const headRms = Math.sqrt(headEnergy / samples)
console.log({ strikeDegrees: mean(strike), supportDegrees: mean(support), sway: mean(sway), headRms })
if (!(mean(strike) < 16 && mean(support) > 6 && mean(support) < 16 && mean(strike) > mean(support)))
  throw Error('Lost knee extension or locked the loaded leg')
if (!(mean(sway) > 0.03 && mean(sway) < 0.07 && headRms < 2.6))
  throw Error('Excessive head acceleration or unnatural weight transfer')

// The default cast spans all six takes. Check their phase alignment so a
// new take with reversed feet or fixed arms cannot silently enter the blend.
for (const person of cast(1)) {
  const cycle = new Motion(person)
  const left = cycle.sample(0)
  const right = cycle.sample(Math.PI)
  if (left.LeftPitch >= 0 || right.RightPitch >= 0) throw Error('Missing heel strike')
  if (left.LeftUpper <= right.LeftUpper || right.RightUpper <= left.RightUpper)
    throw Error('Missing opposite arm swing')
}

// Switching pace mid-step should leave the current support point untouched.
const walker = new Walker(cast(1)[0], 0)
const from = walker.now.print.clone()
const original = walker.motion.sample(0)
walker.setGait(4)
if (walker.motion.sample(0).LeftKnee !== original.LeftKnee) throw Error('Instantaneous style change')
walker.adjust('cadence', 140)
walker.adjust('step', 0.79)
for (let n = 0; n < 8; n++) walker.tick(dt, [])
if (!walker.now.print.equals(from)) throw Error('Retargeted a planted foot')
for (let n = 0; n < 750; n++) walker.tick(dt, [])
if (Math.abs(walker.p.cadence - 140) > 0.001 || Math.abs(walker.p.step - 0.79) > 0.001)
  throw Error('Gait controls did not converge')
const brisk = new Motion(walker.target).sample(2 * Math.PI)
if (
  Math.abs(walker.motion.sample(0).LeftKnee - brisk.LeftKnee) > 1e-5 ||
  Math.abs(original.LeftKnee - brisk.LeftKnee) < 1e-5
)
  throw Error('Motion blend did not converge')
if (
  JSON.stringify(cast(1)) !== JSON.stringify(cast(1)) ||
  JSON.stringify(cast(1)) === JSON.stringify(cast(2))
)
  throw Error('Seed regression')
