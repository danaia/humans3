import { Vector3 as V } from 'three'
import { cast } from '../src/identity'
import { Walker, closePass, population, walkAround, handStyles } from '../src/crowd'
import { pose } from '../src/walk'

const dt = 1 / 120
const makeCrowd = (seed: number) => cast(seed).map((p, i) => new Walker(p, i))
const first = makeCrowd(1)
if (first.length < 18 || new Set(first.map((w) => w.p.build)).size < 5) throw Error('Missing body variety')
if (new Set(first.map((w) => w.p.temperament)).size < 4) throw Error('Missing temperaments')

// Measure motion between rendered positions. A planted final foot should
// still have a short approach, with no sudden loss of forward velocity.
for (const w of makeCrowd(1)) {
  w.request('watch')
  let last = w.center.pos
  let speed = 0
  let approach = 0
  for (let n = 0; n < 4 / dt && w.actionTime < 0; n++) {
    w.tick(dt, [])
    const pos = w.center.pos
    const distance = pos.distanceTo(last)
    if (w.now.move && !w.next.move) approach += distance
    if (n && Math.abs(speed - distance / dt) / dt > 4.5) throw Error('Abrupt braking')
    speed = distance / dt
    last = pos
  }
  if (approach < 0.04 || speed > 0.01 || w.actionTime < 0) throw Error('Missing settling step')
}

let grips = 0,
  error = 0,
  planted = 0,
  wristSpeed = 0
// Start at different phases and headings. Verify the object stays put
// until contact and that arms and legs can reach on different bodies.
for (const w of first) {
  w.automatic = false
  const build = w.p.build
  w.setGait((w.original + 2) % 6)
  if (w.target.build !== build || w.target.legs !== w.p.legs) throw Error('Gait edit changed identity')
  for (const action of ['pickup', 'watch', 'look', 'phone'] as const) {
    w.request(action)
    let previous = pose(w)
    let ground: V | undefined
    let raised = false,
      seen = false
    for (let n = 0; n < 11 / dt && w.action; n++) {
      w.tick(dt, [])
      const frame = pose(w)
      const hand = frame.limbs[0]
      const u = w.actionTime / w.duration
      if (frame.wallet && u < 0.48) {
        ground ??= frame.wallet.position.clone()
        if (ground.distanceTo(frame.wallet.position) > 1e-6) throw Error('Moving ground target')
      }
      if (u >= 0) {
        seen = true
        if (w.speed !== 0) throw Error('Moving stance during gesture')
        wristSpeed = Math.max(wristSpeed, hand.wrist.distanceTo(previous.limbs[0].wrist) / dt)
        for (const [i, l] of frame.limbs.entries()) {
          planted = Math.max(planted, previous.limbs[i].foot.ankle.distanceTo(l.foot.ankle))
          if (
            Math.abs(l.shoulder.distanceTo(l.elbow) - w.p.arm) > 1e-6 ||
            Math.abs(l.elbow.distanceTo(l.wrist) - w.p.forearm) > 1e-6
          )
            throw Error('Arm stretched')
        }
        if (action === 'pickup' && u >= 0.47 && u <= 0.505) {
          if (!ground || !frame.wallet) throw Error('Missing wallet')
          const fingers = new V(0.022, -0.132, 0)
            .multiplyScalar(w.p.scale)
            .applyQuaternion(hand.handQ)
            .add(hand.wrist)
          error = Math.max(error, ground.distanceTo(fingers))
          grips++
        }
        if (action === 'pickup' && frame.wallet && frame.wallet.position.y > 0.56) raised = true
        if (action === 'phone' && u > 0.32 && u < 0.72) {
          if (!frame.phone) throw Error('Missing phone during read')
          const screen = new V(0, 0, -1).applyQuaternion(frame.phone.rotation)
          const eye = frame.head.clone().sub(frame.phone.position).normalize()
          if (screen.dot(eye) < 0.65 || hand.wrist.y < frame.chest.y - 0.34) throw Error('Screen turned away')
        }
        if (action === 'watch' && u > 0.35 && u < 0.68 && hand.wrist.y < frame.chest.y - 0.26)
          throw Error('Watch did not reach eye line')
      }
      previous = frame
    }
    if (!seen || w.action || (action === 'pickup' && !raised)) throw Error('Incomplete gesture')
    if (previous.phone) throw Error('Phone not stowed')
    if (previous.wallet) throw Error('Wallet still visible after stowing')
    for (let n = 0; n < 1.5 / dt; n++) w.tick(dt, [])
    if (w.speed < 0.3) throw Error('Did not resume walking')
  }
}
console.log({ grips, error, planted, wristSpeed })
if (grips < first.length || !(error < 0.001) || !(planted < 0.001) || !(wristSpeed < 3.8))
  throw Error('Grip, contact or arm continuity regression')

// A pocket change used to lose the opposite hand on some rigs. Exercise
// both sides, including transitions from and back to a backpack strap.
for (const w of first) {
  let previous = pose(w)
  for (const style of handStyles) {
    w.setHands(style, false)
    for (let k = 0; k < 112; k++) {
      w.tick(dt, [])
      const frame = pose(w)
      frame.limbs.forEach((l, i) => {
        const change = l.handQ.angleTo(previous.limbs[i].handQ)
        if (!(change < 0.28 && Number.isFinite(l.curl))) throw Error('Hand rotation or finger discontinuity')
        if (
          k === 111 &&
          (style === 'Both pockets' || (style === 'One pocket' && i === 0)) &&
          l.wrist.distanceTo(l.hip) > 0.22
        )
          throw Error('Wrist missed pocket')
      })
      if (style === 'Hand to chest' && k === 111 && frame.limbs[0].wrist.distanceTo(frame.chest) > 0.32)
        throw Error('Wrist missed chest')
      previous = frame
    }
  }
}

// The opening scene used to queue walker 10 behind walker 02 for four seconds.
const opening = population(1)
const passer = opening[9]
let slowest = Infinity,
  tuck = 0
for (let k = 0; k < 5 / dt; k++) {
  for (const w of opening) w.tick(dt, opening)
  slowest = Math.min(slowest, passer.speed)
  tuck = Math.max(tuck, ...passer.tuck)
}
if (
  opening[1].action !== 'pickup' ||
  passer.center.pos.x < opening[1].center.pos.x + 0.65 ||
  slowest < 0.38 ||
  tuck < 0.45
)
  throw Error('Failed to weave around the pickup')
console.log({ slowest, tuck })
for (const seed of [1, 3, 5, 10, 13, 17, 25, 39, 53, 58]) {
  const directed = population(seed)
  const subject = walkAround(directed, -1)
  const obstacle = directed.find((w) => w.action === 'pickup')
  if (!subject || !obstacle) throw Error('Missing walk-around pair')
  let waiting = 0
  for (let k = 0; k < 8 / dt && subject.gap(obstacle) > 0; k++) {
    for (const w of directed) w.tick(dt, directed)
    if (subject.speed < 0.15) waiting += dt
  }
  if (subject.gap(obstacle) > 0 || waiting > 1) throw Error('Directed walker stalled or did not pass')
}

// A long stride behind a watch check used to land on the trailing heel
// as it settled. Check both ends of the shoes throughout the weight shift.
const queue = population(13)
const follower = queue[14]
const leader = queue[2]
let heelDistance = Infinity
const shoeEnds = (w: Walker) =>
  pose(w).limbs.flatMap(({ foot }) =>
    [-0.03, 0.156].map((z) =>
      new V(0, -0.024, z).multiplyScalar(w.p.foot).applyQuaternion(foot.q).add(foot.ankle),
    ),
  )
for (let k = 0; k < 12 / dt; k++) {
  if (k === 0 || k === 10 / dt) closePass(queue, -1)
  if (k === Math.round(4.32 / dt)) walkAround(queue, -1)
  for (const w of queue) w.tick(dt, queue)
  if (leader.action !== 'watch') continue
  const heels = shoeEnds(leader)
  for (const toe of shoeEnds(follower)) {
    for (const heel of heels) heelDistance = Math.min(heelDistance, toe.distanceTo(heel))
  }
}
if (!(heelDistance >= 0.054 * (leader.p.foot + follower.p.foot) && heelDistance < 0.6))
  throw Error('Invalid shoe clearance during a watch check')

let closest = Infinity,
  shoeGap = Infinity,
  longestWait = 0,
  passes = 0,
  glanced = 0
for (const seed of [1, 4, 7, 12, 18]) {
  const crowd = population(seed)
  const waits = crowd.map(() => 0)
  let subject: Walker | undefined,
    neighbor: Walker | null = null
  let separation = Infinity,
    gaze = 0
  for (let k = 0; k < 66 / dt; k++) {
    if (k % (11 / dt) === 0) {
      subject = closePass(crowd, -1)
      if (!subject?.peer) throw Error('Missing oncoming pair')
      neighbor = subject.peer
      separation = Infinity
      gaze = 0
    }
    for (const w of crowd) {
      w.tick(dt, crowd)
      const side = w.next.off - w.now.off
      const last = w.now.off - w.prev.off
      if (Math.abs(side) > 0.22 || Math.abs(side - last) > 0.27)
        throw Error('Excessive lateral step or reversal')
      waits[w.id] = w.station || w.action || w.speed > 0.15 ? 0 : waits[w.id] + dt
      longestWait = Math.max(longestWait, waits[w.id])
    }
    if (k % 6 !== 0) continue
    const frames = crowd.map(pose)
    for (const w of crowd)
      if (w.station) {
        const a = frames[w.id]
        if (!a.phone || w.speed !== 0 || a.limbs.some((l) => !l.foot.planted))
          throw Error('Reader lost stance or phone')
        if (w.station.seated && (a.pelvis.y < 0.5 || a.pelvis.y > 0.56)) throw Error('Invalid seated height')
      }
    if (subject && neighbor) {
      separation = Math.min(separation, frames[subject.id].pos.distanceTo(frames[neighbor.id].pos))
      gaze = Math.max(gaze, Math.abs(subject.gaze), Math.abs(neighbor.gaze))
      if (!subject.peer) {
        if (separation < 1.4) passes++
        if (gaze > 0.27) glanced++
        neighbor = null
      }
    }
    for (let i = 0; i < frames.length; i++)
      for (let j = 0; j < i; j++) {
        const a = frames[i],
          b = frames[j]
        const space = a.pos.distanceTo(b.pos)
        if (space > 1.7) continue
        closest = Math.min(closest, space)
        // Close passes depend on both builds. Check their actual personal
        // space and limb volumes rather than the previous fixed 74 cm gap.
        if (space < crowd[i].clearance + crowd[j].clearance - 0.005) throw Error('Lost body clearance')
        if (a.chest.distanceTo(b.chest) < 0.55 || a.head.distanceTo(b.head) < 0.44)
          throw Error('Bodies overlapped')
        for (const l of a.limbs)
          for (const r of b.limbs) {
            const left = new V(0, -0.079 * crowd[i].p.scale, 0).applyQuaternion(l.handQ).add(l.wrist)
            const right = new V(0, -0.079 * crowd[j].p.scale, 0).applyQuaternion(r.handQ).add(r.wrist)
            if (!(left.distanceTo(right) > 0.09 && l.elbow.distanceTo(r.elbow) > 0.12))
              throw Error('Elbows or hands overlapped')
            shoeGap = Math.min(
              shoeGap,
              l.foot.joint.distanceTo(r.foot.joint),
              l.foot.ankle.distanceTo(r.foot.ankle),
              l.foot.ankle.distanceTo(r.foot.joint),
              l.foot.joint.distanceTo(r.foot.ankle),
            )
          }
      }
  }
}
console.log({ closest, shoeGap, longestWait, passes, glanced })
if (closest < 0.6 || closest > 0.73 || shoeGap < 0.14 || longestWait > 8 || passes < 25 || glanced < 25)
  throw Error('Crowd spacing, yielding or awareness regression')
