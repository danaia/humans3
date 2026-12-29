import { Line3, Vector3 as V } from 'three'
import { cast, chin } from '../src/identity'
import { Walker, closePass, population, walkAround, handStyles } from '../src/crowd'
import { glassZ, pocketSeam, phoneHeight, phoneWidth, rimRadius } from '../src/phone'
import { makePerson } from '../src/person'
import { pose } from '../src/walk'

const dt = 1 / 120
const makeCrowd = (seed: number) => cast(seed).map((p, i) => new Walker(p, i))
const first = makeCrowd(1)
if (first.length < 18 || new Set(first.map((w) => w.p.build)).size < 5) throw Error('Missing body variety')
if (new Set(first.map((w) => w.p.temperament)).size < 4) throw Error('Missing temperaments')

// Natural rests should be occasional and release on their own. A deliberate
// pocket pose is tested separately from the free hand's clearance.
const resting = makeCrowd(1).filter((w) => w.pocket || w.leftPocket)
if (resting.length > 3 || resting.some((w) => w.pocket && w.leftPocket))
  throw Error('Too many habitual pocket poses')
for (const w of resting) {
  w.automatic = false
  for (let n = 0; n < 7 / dt; n++) w.tick(dt, [])
  if (w.pocket || w.leftPocket) throw Error('Hand stayed in pocket')
}

let handGap = Infinity
for (const w of makeCrowd(1)) {
  w.automatic = false
  w.setHands('Free swing', true)
  const { scale, size, fit } = w.p
  for (let n = 0; n < 120; n++) {
    w.tick(1 / 60, [])
    // Sample both sides from open street through a tight squeeze.
    w.armTuck.fill((n % 3) * 0.5)
    // Check posture in the walker's direction of travel, averaging out
    // opposite shoulder swings. Deliberate bends have their own tests below.
    const frame = pose(w)
    const shoulders = frame.limbs[0].shoulder.clone().lerp(frame.limbs[1].shoulder, 0.5)
    const forward = new V(Math.sin(frame.yaw), 0, Math.cos(frame.yaw))
    const lean = shoulders.clone().sub(frame.pelvis).dot(forward) / scale
    const ear = frame.head.clone().sub(shoulders).dot(forward) / scale
    const jaw = new V(0, chin, 0.051)
      .multiplyScalar(w.p.headScale)
      .applyQuaternion(frame.headQ)
      .add(frame.head)
    if (lean < -0.04 || lean > 0.065 || ear < 0 || ear > 0.075 || jaw.y < shoulders.y + 0.055 * scale)
      throw Error('Unbalanced walking posture')
    // In front view the elbow stays close to the shoulder-to-wrist line,
    // even for thick jackets. Permit the hand to brush the outer thigh.
    const across = new V(forward.z, 0, -forward.x)
    for (const l of frame.limbs) {
      const elbow = l.elbow.clone().sub(l.shoulder).dot(across) / scale
      const wrist = l.wrist.clone().sub(l.shoulder).dot(across) / scale
      const bow = elbow - wrist * w.p.arm / (w.p.arm + w.p.forearm)
      if (Math.abs(elbow) > 0.065 || Math.abs(wrist) > 0.095 || Math.abs(bow) > 0.035)
        throw Error('Free arm flared away from the body')
      const thigh = new Line3(l.hip, l.knee)
      for (const reach of [0, 0.078, 0.144]) {
        const point = new V(0, -reach * scale, 0).applyQuaternion(l.handQ).add(l.wrist)
        const axis = thigh.closestPointToPoint(point, true, new V())
        handGap = Math.min(handGap, point.distanceTo(axis) / (scale * fit * (0.53 + 0.47 * size)))
      }
    }
  }
}
if (!(handGap > 0.065)) throw Error('Free hand crossed the thigh centre')

// Measure motion between rendered positions. A planted final foot should
// still have a short approach, with no sudden loss of forward velocity.
for (const w of makeCrowd(1)) {
  for (let n = 0; n < 10 / dt && !w.canStop; n++) w.tick(dt, [])
  w.request('phone')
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
  for (const action of ['pickup', 'look', 'phone'] as const) {
    w.request(action)
    // Near a facade the requested gesture waits for the next clear stretch.
    for (let n = 0; n < 10 / dt && !w.action; n++) w.tick(dt, [])
    let previous = pose(w)
    let ground: V | undefined
    let depth = Infinity
    let dragged = 0
    let raised = false,
      seen = false
    for (let n = 0; n < 11 / dt && w.action; n++) {
      w.tick(dt, [])
      const frame = pose(w)
      const hand = frame.limbs[0]
      const u = w.actionTime / w.duration
      const device = frame.phone
      if (device) {
        const k = w.p.scale
        if (device.scale !== k) throw Error('Phone changed size')
        if (device.swipe) {
          if (action !== 'phone') throw Error('Scrolling during pickup')
          const last = previous.phone?.swipe
          if (last) {
            const dy = device.swipe.offset - last.offset
            if (Math.abs(dy) > 1e-8 && (device.clip || u < 0.3 || u > 0.7))
              throw Error('Scrolling outside the reading interval')
            if (!device.swipe.lift && !last.lift) dragged += Math.abs(dy)
          }
        }
        if (action === 'pickup' && u < 0.49) {
          ground ??= device.position.clone()
          const screen = new V(0, 0, -1).applyQuaternion(device.rotation)
          if (
            ground.distanceTo(device.position) > 1e-6 ||
            Math.abs(ground.y - 0.01 * k) > 1e-6 ||
            screen.y < 0.999
          )
            throw Error('Phone moved on the pavement')
        }
        if (action === 'pickup' && u >= 0.47 && u < 0.512) {
          const contact = new V(-0.087, -0.036, 0.056)
            .multiplyScalar(k)
            .applyQuaternion(device.rotation)
            .add(hand.wrist)
          error = Math.max(error, contact.distanceTo(device.position))
          if (hand.pinch < 0.88) throw Error('Grip did not close before lift')
          grips++
        }
        if (device.position.y > 0.56) raised = true
        if (device.clip && u > 0.5) {
          const mouth = pocketSeam(w.p, -1)[1].applyQuaternion(frame.pelvisQ).add(frame.pelvis)
          const up = new V(0, 1, 0).applyQuaternion(device.rotation)
          const gap = device.clip.distanceToPoint(device.position)
          if (
            up.y < 0.82 ||
            gap > depth + 0.001 ||
            mouth.addScaledVector(up, gap).distanceTo(device.position) > 0.005
          )
            throw Error('Phone missed the pocket opening')
          depth = gap
        }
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
        if (action === 'phone' && u > 0.32 && u < 0.72) {
          if (!frame.phone) throw Error('Missing phone during read')
          const screen = new V(0, 0, -1).applyQuaternion(frame.phone.rotation)
          const eye = frame.head.clone().sub(frame.phone.position).normalize()
          if (screen.dot(eye) < 0.65 || hand.wrist.y < frame.chest.y - 0.34) throw Error('Screen turned away')
        }
      }
      previous = frame
    }
    if (!seen || w.action || (action === 'pickup' && !raised)) throw Error('Incomplete gesture')
    if (previous.phone) throw Error('Phone not stowed')
    if (action === 'phone' && dragged < 0.004) throw Error('Skipped the thumb drag')
    if (action === 'pickup' && !ground) throw Error('Missing phone on ground')
    if (action !== 'look' && depth > (-phoneHeight * w.p.scale) / 2)
      throw Error('Phone vanished before insertion')
    for (let n = 0; n < 1.5 / dt; n++) w.tick(dt, [])
    if (w.speed < 0.3) throw Error('Did not resume walking')
  }
}
console.log({ grips, error, planted, wristSpeed })
if (grips < first.length || !(error < 0.001) || !(planted < 0.001) || !(wristSpeed < 3.8))
  throw Error('Grip, contact or arm continuity regression')

// Locate the actual skinned pad once, then follow that vertex in screen
// space through several drags, releases, return strokes and glances away.
for (const w of population(1).filter((w) => w.reader)) {
  const person = makePerson(w.p)
  const mesh = person.mesh
  const vertices = mesh.geometry.attributes.position
  const point = new V()
  let pad = -1, drags = 0, coasts = 0, previousSpeed = 0
  let last = pose(w).phone!.swipe!
  for (let n = 0; n < 16 / dt; n++) {
    w.tick(dt, [])
    const frame = pose(w)
    const phone = frame.phone!
    const swipe = phone.swipe!
    person.update(frame)
    mesh.updateMatrixWorld()
    const inverse = phone.rotation.clone().invert()
    const locate = (i: number) => mesh.applyBoneTransform(i, point.fromBufferAttribute(vertices, i))
      .sub(phone.position).applyQuaternion(inverse).divideScalar(phone.scale)
    for (let i = 0; pad < 0 && i < vertices.count; i++) {
      const { x, y, z } = locate(i)
      if (Math.abs(x) < 0.036 && Math.hypot(y - swipe.pad, z - glassZ + swipe.lift) < 1e-5) pad = i
    }
    if (pad < 0) throw Error('No thumb pad above the screen')
    const { y, z } = locate(pad)
    if (Math.hypot(y - swipe.pad, z - glassZ + swipe.lift) > 0.0001) throw Error('Thumb missed glass')
    const dy = swipe.offset - last.offset
    const speed = dy / dt
    if (Math.abs(speed) > 0.3 || (frame.reading < 0.99 && Math.abs(speed) > 1e-6))
      throw Error('Scroll jumped or continued while looking away')
    if (!swipe.lift && !last.lift) {
      if (Math.abs(y - last.pad - dy) > 1e-6) throw Error('Messages slipped under thumb')
      drags++
    } else if (n > 0 && swipe.lift && last.lift && Math.abs(speed) > 1e-6) {
      if (speed * previousSpeed < 0 || Math.abs(speed) > Math.abs(previousSpeed) + 1e-6)
        throw Error('Screen followed lifted thumb')
      coasts++
    }
    previousSpeed = speed
    last = swipe
  }
  if (!drags || !coasts) throw Error('Missing drag or momentum')
  person.dispose()
}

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

// A long stride behind a phone check used to land on the trailing heel
// as it settled. Check both ends of the shoes throughout the weight shift.
const queue = population(13)
const follower = queue[14]
const leader = queue[2]
for (const w of queue) w.automatic = false
let heelDistance = Infinity
const shoeEnds = (w: Walker) =>
  pose(w).limbs.flatMap(({ foot }) =>
    [-0.03, 0.156].map((z) =>
      new V(0, -0.024, z).multiplyScalar(w.p.foot).applyQuaternion(foot.q).add(foot.ankle),
    ),
  )
for (let k = 0; k < 12 / dt; k++) {
  if (k === 1 / dt) leader.request('phone')
  for (const w of queue) w.tick(dt, queue)
  if (leader.action !== 'phone') continue
  const heels = shoeEnds(leader)
  for (const toe of shoeEnds(follower)) {
    for (const heel of heels) heelDistance = Math.min(heelDistance, toe.distanceTo(heel))
  }
}
if (!(heelDistance >= 0.054 * (leader.p.foot + follower.p.foot) && heelDistance < 0.6))
  throw Error('Invalid shoe clearance during a phone check')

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
      // A 80 cm jogging stride covers more ground laterally than a walk.
      const lateralLimit = w.p.runner ? .306 : .22
      if (Math.abs(side) > lateralLimit || Math.abs(side - last) > (w.p.runner ? .36 : .27))
        throw Error('Excessive lateral step or reversal')
      waits[w.id] = w.station || w.action || w.speed > 0.15 ? 0 : waits[w.id] + dt
      longestWait = Math.max(longestWait, waits[w.id])
    }
    if (k % 6 !== 0) continue
    const frames = crowd.map(pose)
    for (const w of crowd)
      if (w.station && !(w.p.age && w.speed)) {
        const a = frames[w.id]
        // The smoker can reposition one foot at a time against the pole.
        const supported = w.p.smoker ? a.limbs.some(l => l.foot.planted) : a.limbs.every(l => l.foot.planted)
        if (w.reader !== !!a.phone || !!w.p.smoker !== !!a.smoke || w.speed !== 0 || !supported)
          throw Error('Stationary person lost stance or has the wrong prop')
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
        // Only the two partners intentionally share personal space.
        if (space > 1.7 || crowd[i].partner === crowd[j]) continue
        const bothChildren = crowd[i].p.age && crowd[j].p.age
        if (!bothChildren) closest = Math.min(closest, space)
        // Close passes depend on both builds. Check their actual personal
        // space and limb volumes rather than the previous fixed 74 cm gap.
        if (space < crowd[i].clearance + crowd[j].clearance - 0.005) throw Error('Lost body clearance')
        const scale = bothChildren ? (crowd[i].p.scale + crowd[j].p.scale) / 2 : 1
        if (a.chest.distanceTo(b.chest) < 0.55 * scale || a.head.distanceTo(b.head) < 0.44 * scale)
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

// Follow the kiss, the forehead contact and the return to eye contact. The two
// partners intentionally get closer than strangers on the crossing.
const partners = population(1).filter(w => w.partner)
if (partners.length !== 2 || partners[0].partner !== partners[1] || partners[1].partner !== partners[0])
  throw Error('Missing sidewalk couple')
const feet = partners.map(w => pose(w).limbs.map(l => l.foot.ankle.clone()))
let lowestWrist = Infinity, highestWrist = -Infinity
let kisses = 0, restingFrames = 0
let touching = false
for (let i = 0; i <= 12 * 60; i++) {
  const frames = partners.map((w, j) => {
    if (i) w.tick(1 / 60, partners)
    const a = pose(w)
    for (const [k, limb] of a.limbs.entries()) {
      if (limb.foot.ankle.distanceTo(feet[j][k]) > 1e-5) throw Error('Foot slid during embrace')
      if (Math.abs(limb.shoulder.distanceTo(limb.elbow) - w.p.arm) > 1e-5 ||
          Math.abs(limb.elbow.distanceTo(limb.wrist) - w.p.forearm) > 1e-5)
        throw Error('Arm stretched during embrace')
    }
    return a
  })
  const [a, b] = frames
  const wrap = a.limbs[1]
  const waist = wrap.wrist.clone().sub(b.pelvis).applyQuaternion(b.pelvisQ.clone().invert())
  if (waist.y < .14 || waist.y > .235 || waist.z > -.025 || waist.x > -.1 ||
      wrap.elbow.y > b.limbs[0].elbow.y - .09)
    throw Error('Expected left arm under his arm at the waist')
  if (partners[0].status !== partners[1].status) throw Error('Embrace out of sync')
  if (partners[0].status === 'Kissing' && a.limbs[0].wrist.y < b.chest.y - .065)
    throw Error('Missing hand on shoulder during kiss')
  const brow = new V(.01, .072, .076).applyQuaternion(a.headQ).add(a.head)
  const temple = new V(-.046, .029, .081).applyQuaternion(b.headQ).add(b.head)
  if (brow.distanceTo(temple) < .007) {
    const back = a.limbs[0].wrist.clone().sub(b.chest).applyQuaternion(b.chestQ.clone().invert())
    if (partners[0].status !== 'Cuddling' || kisses !== 1 || back.z > -.075 || back.y > -.13)
      throw Error('Expected a cuddle with both arms around him after the kiss')
    restingFrames++
  }
  lowestWrist = Math.min(lowestWrist, waist.y)
  highestWrist = Math.max(highestWrist, waist.y)
  if (a.chest.distanceTo(b.chest) < .25 || a.head.distanceTo(b.head) < .2)
    throw Error('Partners overlapped')
  for (const [j, arm] of a.limbs.entries())
    if (arm.elbow.distanceTo(b.limbs[1 - j].elbow) < .13) throw Error('Elbows collided')
  const left = new V(0, -.053, .103).applyQuaternion(a.headQ).add(a.head)
  const right = new V(0, -.056, .108).applyQuaternion(b.headQ).add(b.head)
  const contact = left.distanceTo(right) < .006
  if (contact && !touching) kisses++
  touching = contact
}
if (kisses !== 1 || touching || restingFrames < 180 || partners[0].status !== 'Hugging')
  throw Error('Expected one kiss followed by at least three seconds resting together')
if (highestWrist - lowestWrist < .025) throw Error('Missing hand movement along the waist')

// Follow the companions across two simultaneous fades and resets.
const pair = population(1).filter((w) => w.companion)
if (pair.length !== 2 || pair[0].companion !== pair[1] || pair[1].companion !== pair[0])
  throw Error('Missing conversation partners')
const turns = [0, 0], gestures = [0, 0]
let contact = 0, twoHands = 0
let previous = pair.map(pose)
for (let n = 0; n < 45 / dt; n++) {
  const anchors = pair.map((w) => ({ step: w.now, origin: w.now.pos.clone() }))
  for (const w of pair) w.tick(dt, pair)
  if (pair[0].trips !== pair[1].trips || pair[0].opacity !== pair[1].opacity)
    throw Error('Companions returned separately')
  const frames = pair.map(pose)
  const gap = frames[0].pos.distanceTo(frames[1].pos)
  const clearance = pair[0].clearance + pair[1].clearance
  if (!(gap > clearance && gap < clearance + .17)) throw Error('Pair lost formation')
  if (pair[0].gaze > 0.8 && pair[1].gaze < -0.8) contact++
  if (pair.every((w) => w.status === 'Talking')) throw Error('Overlapping speaking turns')
  for (const [i, frame] of frames.entries()) {
    if (pair[i].status === 'Talking' && frame.face.jaw > 0.23) turns[i]++
    const raised = frame.limbs.filter((arm) => arm.wrist.y > frame.chest.y - 0.31)
    if (raised.length) gestures[i]++
    if (!i && raised.length === 2) twoHands++
    const shift = anchors[i].step.pos.clone().sub(anchors[i].origin)
    for (const [j, limb] of frame.limbs.entries()) {
      const last = previous[i].limbs[j]
      last.wrist.add(shift)
      last.foot.contact.add(shift)
      if (limb.wrist.distanceTo(last.wrist) > 4 * dt) throw Error('Discontinuous conversational gesture')
      const f = limb.foot
      if (f.planted && last.foot.planted && f.pivot === last.foot.pivot &&
          f.contact.distanceTo(last.foot.contact) > 0.001) throw Error('Companion slipped on a planted foot')
    }
  }
  previous = frames
}
if (Math.min(...turns) < 1 / dt || contact < 2 / dt || twoHands < 1 / dt || gestures[0] < 1.5 * gestures[1])
  throw Error('Missing conversational movement')

// Separate calls share neither the speaking clock nor the occupied hand.
// Measure in head and chest space so walking and route resets cancel out.
const callers = population(1).filter((w) => w.callSide)
if (callers.length !== 2 || callers[0].callSide === callers[1].callSide) throw Error('Missing distinct calls')
const talking = [0, 0], listening = [0, 0], illustrated = [0, 0]
const lastCall = callers.map(pose)
let independent = 0
for (let n = 0; n < 20 / dt; n++) {
  for (const [i, w] of callers.entries()) {
    w.tick(dt, callers)
    const frame = pose(w)
    const { phone, head, headQ, chest, limbs } = frame
    if (!phone || phone.swipe || phone.clip || frame.handsetFocus || w.action) throw Error('Call interrupted')
    const inverse = headQ.clone().invert()
    const speaker = new V(0, 0.058, glassZ).multiplyScalar(phone.scale)
      .applyQuaternion(phone.rotation).add(phone.position).sub(head).applyQuaternion(inverse)
    const screen = new V(0, 0, -1).applyQuaternion(phone.rotation).applyQuaternion(inverse)
    if (speaker.x * w.callSide < 0.078 || speaker.x * w.callSide > 0.102 ||
        Math.abs(speaker.y) > 0.012 || Math.abs(speaker.z + 0.014) > 0.009 || screen.x * w.callSide > -0.96)
      throw Error('Receiver left the ear')
    const hand = w.callSide < 0 ? 0 : 1
    const free = limbs[1 - hand]
    if (!limbs[hand].calling || free.calling || Math.abs(limbs[hand].elbow.distanceTo(limbs[hand].wrist) - w.p.forearm) > 1e-5)
      throw Error('Invalid phone grip')
    if (free.handQ.angleTo(lastCall[i].limbs[1 - hand].handQ) > 0.11) throw Error('Abrupt call gesture')
    if (w.status === 'Talking') {
      if (frame.face.jaw > 0.22) talking[i]++
      if (free.wrist.y > chest.y - 0.22 && free.curl < 0.46) illustrated[i]++
    } else if (free.wrist.y < chest.y - 0.4) listening[i]++
    lastCall[i] = frame
  }
  if (callers[0].status !== callers[1].status) independent++
}
if (Math.min(...talking, ...listening, ...illustrated) < 1 / dt || independent < 4 / dt)
  throw Error('Missing independent speech, listening or hand gestures')

// Inspect the skin in phone space, with positive X toward the nose on
// either hand. A correct wrist target alone doesn't guarantee a grip.
for (const w of callers) {
  const person = makePerson(w.p, undefined, w.callSide)
  const frame = pose(w)
  const phone = frame.phone!
  const wrist = frame.limbs.find((l) => l.calling)!.wrist
  person.update(frame)
  const { mesh } = person
  mesh.updateMatrixWorld()
  const hand = mesh.skeleton.bones.findIndex((b) => b.position.equals(wrist))
  const { position, skinIndex } = mesh.geometry.attributes
  const inverse = phone.rotation.clone().invert()
  const point = new V()
  const fingers = new Set<number>()
  let thumb = false, outward = false
  for (let i = 0; i < position.count; i++) {
    if (skinIndex.getX(i) !== hand) continue
    point.fromBufferAttribute(position, i)
    mesh.applyBoneTransform(i, point).sub(phone.position).applyQuaternion(inverse).divideScalar(phone.scale)
    const { y, z } = point
    const x = -w.callSide * point.x
    const dx = Math.max(0, Math.abs(x) - phoneWidth / 2 + rimRadius)
    const dy = Math.max(0, Math.abs(y) - phoneHeight / 2 + rimRadius)
    const gap = Math.hypot(dx, dy, z) - rimRadius
    if (gap < -1e-5) throw Error('Hand pierced the case')
    if (x < -phoneWidth / 2 && y > 0.012 && z > 0.01) outward = true
    if (gap > 0.0005 || Math.abs(z) > 0.001) continue
    if (x < 0 && Math.abs(y) < 0.01) thumb = true
    if (x > 0) fingers.add(Math.floor(y / 0.02))
  }
  if (!thumb || !outward || fingers.size !== 4) throw Error('Call grip missed a long edge')
  person.dispose()
}
