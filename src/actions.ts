import { cigaretteGrip, lipContact, releaseHand, releaseWrist, type smokerPose } from './smoke'
import { Vector3 as V, Quaternion as Q, Plane } from 'three'
import type { spectator } from './audience'
import type { Walker } from './crowd'
import { clamp, mix, smooth, noise, type Person } from './identity'
import type { CatchHand } from './juggle'
import { grip } from './rollator'
import { phoneHeight, pocketSeam } from './phone'
import pickup from './pickup.json'
import phone from './phone.json'

// Kimodo's planted gestures, sampled in the stance frame.
// Cubic interpolation preserves velocity when crossing a sample.
function takeAt(track: number[][], u: number) {
  const t = u * (track.length - 1)
  const i = Math.floor(t)
  const f = t - i
  const at = (n: number) => track[clamp(i + n, 0, track.length - 1)]
  const a = at(-1),
    b = at(0),
    c = at(1),
    d = at(2)
  return b.map(
    (v, j) => mix(v, c[j], smooth(0, 1, f)) + f * (1 - f) * ((1 - f) * (c[j] - a[j]) - f * (d[j] - v)) * 0.5,
  )
}

// Sample in phone-local metres. A reader can look away between runs of
// swipes, so use the same clock as the head and hold the last scroll stop.
function swipeAt(w: Walker, u: number, clock: number) {
  const { seed, patience, phase } = w.p
  const cycle = (clock * 0.69) / (2 * Math.PI)
  const run = Math.floor(cycle)
  const seconds = w.station ? (0.68 * 2 * Math.PI) / (0.69 * (0.61 + 0.3 * phase)) : 0.4 * w.duration
  const progress = w.station ? clamp((cycle - run - 0.16) / 0.68) : clamp((u - 0.3) / 0.4)
  const count = w.station ? Math.round(seconds / (1.35 + 0.7 * patience)) : seconds > 2.15 ? 2 : 1
  const slot = Math.min(count - 1, Math.floor(progress * count))
  const i = (w.station ? run * count : w.count) + slot
  const span = seconds / count
  const delay = 0.18 + (span - 1.02) * (0.46 + 0.39 * noise(i, seed + 325))
  const t = progress * seconds - slot * span - delay
  const duration = 0.23 + 0.036 * noise(i, seed + 326)

  // Unequal gaps between messages, with an occasional shorter swipe back.
  // The end of a stroke is exactly the start of the next, even across runs.
  const stop = (n: number) =>
    0.053 * (n - 1.55 * Math.floor((n + (seed % 7)) / 7)) + 0.009 * noise(n, seed + 327)
  const start = stop(i)
  const travel = (stop(i + 1) - start) / 2
  const drag = clamp(t / duration)
  const release = t - duration
  const stroke = travel * drag * drag * (1.5 - 0.5 * drag)
  // Match the finger's release speed (1.5 * travel / duration), then coast to rest.
  const glide = travel * (1 - (1 - clamp(release / (2 * duration))) ** 3)
  const reach = smooth(-0.17, -0.025, t) * smooth(0.38, 0.085, release)
  const follow = 0.15 * travel * (1 - (1 - clamp(release / (0.3 * duration))) ** 3)
  const pad = mix(-0.019, -0.012 - 0.5 * travel + stroke + follow, reach)
  const lift = 0.006 * (1 - smooth(-0.085, 0, t) * smooth(0.09, 0, release))
  return {
    offset: start + stroke + glide,
    pad,
    lift,
    weight: w.station ? 1 : smooth(0.24, 0.3, Math.min(u, 1 - u)),
  }
}

export function gesture(w: Walker) {
  const u = clamp(w.actionTime / w.duration)
  const looking = (t: number) =>
    smooth(0, 0.18, t) *
    smooth(1, 0.77, t) *
    (w.p.phase < 0.5 ? -1 : 1) *
    mix(1, -0.77, smooth(0.33, 0.63, t))
  const scan = w.action === 'look' ? looking(u) : 0
  const eyeScan = w.action === 'look' && w.actionTime >= 0 ? looking(u + 0.11 / w.duration) : 0
  const bend = w.action === 'pickup' ? smooth(0, 0.23, u) * smooth(1, 0.77, u) : 0
  const reach = bend ? takeAt(pickup, u) : null
  const grip = bend ? smooth(0.325, 0.458, u) * smooth(0.615, 0.515, u) : 0
  const grasp = bend ? smooth(0.38, 0.446, u) * smooth(0.899, 0.853, u) : 0
  const slide = bend ? smooth(0.52, 0.72, u) : 0
  const carrying = bend ? smooth(0.165, 0.42, u) * smooth(1, 0.9, u) : 0
  const idle = w.reader
  const reading = idle ? 1 : w.action === 'phone' ? smooth(0, 0.07, Math.min(u, 1 - u)) : 0
  const clock = w.time * (0.61 + 0.3 * w.p.phase) + w.p.phase * 45
  // Stay inside the take's reading interval while waiting on the sidewalk.
  const frame = idle ? 0.5 + 0.205 * Math.sin(clock) : u
  const check = reading ? takeAt(phone, frame) : null
  const raised = check ? smooth(0.11, 0.29, frame) * smooth(0.93, 0.73, frame) : 0
  const swipe = check ? swipeAt(w, u, clock) : null
  const lookUp = idle ? smooth(0.63, 0.94, Math.cos(clock * 0.69)) : 0
  return {
    u,
    scan,
    eyeScan,
    bend,
    reach,
    grip,
    grasp,
    slide,
    carrying,
    check,
    reading,
    raised,
    swipe,
    lookUp,
  }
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
// Right palm points toward the body, fingertips across the back of the phone.
const gripQ = new Q(-0.5, 0.5, 0.5, 0.5)
const turn = (x: number, y: number, z: number, a: number) => new Q().setFromAxisAngle(new V(x, y, z), a)

type ArmFrame = {
  child: ReturnType<typeof spectator> | null
  juggling?: CatchHand
  smoke?: ReturnType<typeof smokerPose> & { head: V; headQ: Q }
  device: ReturnType<typeof phoneTarget>
  pos: V
  facing: Q
  pelvis: V
  pelvisQ: Q
  chest: V
  chestQ: Q
  shoulder: V
  knee: V
  upperQ: Q
  foreQ: Q
}

export function aimArm(w: Walker, g: ReturnType<typeof gesture>, side: number, frame: ArmFrame) {
  const { pos, facing, pelvis, pelvisQ, chest, chestQ, shoulder, knee, upperQ, foreQ } = frame
  const p = w.p
  const k = p.scale
  const right = side < 0
  const tuck = w.armTuck[right ? 0 : 1]
  const local = (x: number, y: number, z: number) => new V(x, y, z).multiplyScalar(k).applyQuaternion(facing)
  const solve = (goal: V, pole: V, weight: number) => {
    const reach = p.arm + p.forearm
    const direction = goal.clone().sub(shoulder)
    // Ease into full extension before the analytic solve goes singular.
    const spare = reach - direction.length()
    const slack = spare > 0.02 ? spare : 0.005 + Math.max(0, spare + 0.01) ** 2 / 0.06
    goal.copy(shoulder).add(direction.setLength(reach - slack))
    const elbow = twoLink(shoulder, goal, pole, p.arm, p.forearm)
    const align = (a: V, b: V) =>
      new Q().setFromUnitVectors(down, b.clone().sub(a).normalize()).multiply(facing)
    const upper = align(shoulder, elbow)
    const fore = align(elbow, goal)
    upperQ.slerp(upper, weight)
    foreQ.slerp(fore, weight)
  }

  const pocket = smooth(0, 1, right ? w.pocket : w.leftPocket)
  const chestHold = right ? smooth(0, 1, w.chestHand) : 0
  let palm = facing.clone()
  let weight = pocket
  let close = 0.24
  if (frame.smoke && right) {
    const { draw, settle, breath, head, headQ } = frame.smoke
    const wrist = local(-.067 - .066 * settle, -.19 - .119 * settle + .009 * breath, .245 + .022 * settle).add(chest)
    const raised = headQ.clone().multiply(turn(0, 1, 0, 1.88))
      .multiply(turn(0, 0, 1, .16)).multiply(turn(1, 0, 0, -2.42))
    const contact = lipContact(frame.smoke.pucker).applyQuaternion(headQ).multiplyScalar(k).add(head)
      .sub(cigaretteGrip.clone().multiplyScalar(k).applyQuaternion(raised))
    // Sweep the wrist out from the jacket, then tip the filter in.
    wrist.lerp(contact, draw).add(local(-.035, 0, .055).multiplyScalar(4 * draw * (1 - draw)))
    palm.multiply(turn(0, 1, 0, 1.71 - .61 * settle)).multiply(turn(0, 0, 1, .68 + .09 * settle))
      .multiply(turn(1, 0, 0, -2.34 + .4 * settle)).slerp(raised, draw)
    const { lower, rightArm } = frame.smoke
    wrist.lerp(releaseWrist, lower).addScaledVector(local(-.036, 0, .042), 4 * lower * (1 - lower))
    palm.slerp(releaseHand, lower)
    solve(wrist, local(-.31, -1, .04 - .65 * lower), rightArm)
    return { palm, weight: rightArm, close: .35 - .09 * draw }
  }
  if (frame.smoke) {
    // Tuck the fingers behind the denim with just the heel of the
    // hand at the opening. Let the elbow settle beside the ribs.
    const seam = pocketSeam(p, side)[1]
    seam.add(new V(-.036, -.009, -.024).multiplyScalar(k))
    const { leftArm } = frame.smoke
    seam.addScaledVector(new V(.045, .115, .03), k * 4 * leftArm * (1 - leftArm))
    solve(seam.applyQuaternion(pelvisQ).add(pelvis), local(.46, 0, -.57), leftArm)
    palm = pelvisQ.clone().multiply(turn(0, 0, 1, -.39)).multiply(turn(1, 0, 0, .015))
    return { palm, weight: leftArm, close: .1 }
  }
  if (frame.child) {
    const { reach, settle, raise, open, bounce, sway } = frame.child
    const wrist = local(.075 * side, -.26, .43).add(shoulder)
    wrist.lerp(local(.036 * side, .09, -.08).add(knee), settle)
    palm.multiply(turn(1, 0, 0, -1.46)).multiply(turn(0, 1, 0, -side * 1.36))
    if (raise) {
      if (p.age === 4) {
        const height = .065 + side * .047 * open + .65 * bounce
        wrist.lerp(local(side * (.024 + open * .14), height, .325 - .04 * open).add(chest), raise)
        palm.slerp(facing.clone().multiply(turn(1, 0, 0, -2.28)), raise)
      } else {
        // Offer the left palm slightly off centre. The right hand travels
        // farther and traces a rising arc. Both share a tilted contact plane.
        const tilt = -.23 + .11 * sway
        const plane = facing.clone().multiply(turn(0, 0, 1, tilt))
        const offset = new V(side * (.021 + (right ? .166 : .115) * open),
          (right ? .032 : -.013) * open, -(right ? .052 : .021) * open)
        const goal = local(.039 + .029 * sway, .04 + .62 * bounce, .322 + .017 * sway)
        wrist.lerp(goal.add(chest).add(offset.multiplyScalar(k).applyQuaternion(plane)), raise)
        plane.multiply(turn(1, 0, 0, -2.28 + .08 * sway + (right ? -.16 : .07) * open))
        palm.slerp(plane, raise)
      }
    }
    solve(wrist, local(side * .69, -.94, -.75), reach)
    return { palm, weight: reach, close: .12 + .19 * settle - .27 * raise }
  }
  if (frame.juggling) {
    const hand = frame.juggling
    palm.multiply(hand.palm)
    const offset = new V(-side * .057, -.073, 0).multiplyScalar(k * 1.04).applyQuaternion(palm)
    const wrist = hand.center.clone().applyQuaternion(facing).add(pos).sub(offset)
    solve(wrist, local(side * .48, -1, -.58), 1)
    return { palm, weight: 1, close: hand.curl }
  }
  if (p.rollator) {
    // Lay the palm across the grip. Its long axis points outwards and the
    // curled fingers close below the handle. Let the elbow give under load.
    palm.multiply(turn(0, 0, 1, side * 1.19))
    const contact = new V(-side * .034, -.057, 0).multiplyScalar(k * 1.04).applyQuaternion(palm)
    const gripPoint = new V(side * grip.x, grip.y, grip.z).applyQuaternion(facing).add(pos)
    solve(gripPoint.sub(contact), local(side * .46, -.18, -1), 1)
    return { palm, weight: 1, close: 1.28 }
  }
  if (w.callSide === side && frame.device) {
    // The receiver moves with the ear. Tuck the elbow, never the handset.
    solve(frame.device.wrist, local(side * (0.28 - 0.24 * tuck), -1, 0.61), 1)
    return { palm: frame.device.palm, weight: 1, close: 0.31 }
  }
  if (w.callSide && w.dialogue) {
    // One caller opens the palm outward in long arcs. The other makes
    // smaller vertical beats and brings the wrist back toward the chest.
    const { primary, emphasis, spread, sweep } = w.dialogue
    const broad = w.callSide < 0
    const space = 1 - 0.74 * tuck
    const beat = emphasis * space
    const arc = spread * space
    weight = primary * (1 - 0.56 * tuck)
    const goal = new V(
      side * (0.136 + (broad ? 0.173 * arc : 0.044 * beat) + 0.05 * sweep),
      -0.253 + (broad ? 0.11 * beat + 0.066 * arc : 0.163 * beat) + 0.042 * sweep,
      0.305 + (broad ? 0.084 * arc : 0.039 * arc - 0.058 * beat),
    )
    solve(goal.multiplyScalar(k).applyQuaternion(chestQ).add(chest), local(side * 0.45, -1, -0.39), weight)
    palm = chestQ.clone()
      .multiply(turn(0, 1, 0, -side * (0.38 - 0.35 * arc)))
      .multiply(turn(1, 0, 0, -1.53 - (broad ? 0.48 : 0.76) * beat))
      .multiply(turn(0, 1, 0, side * (broad ? 0.61 + 0.62 * arc : 0.21 + 0.32 * beat) + 0.29 * sweep))
    close = (broad ? 0.27 : 0.51) - 0.15 * arc - 0.14 * beat
  } else if (w.dialogue) {
    // Open the palms to illustrate size, then bring one wrist up on an
    // accented syllable. The second hand comes in later and settles first.
    const { primary, secondary, emphasis, spread, sweep } = w.dialogue
    const beat = emphasis * (right ? 1 : 0.57)
    const open = right ? spread : 0.75 * spread
    weight = (right ? primary : secondary) * (1 - 0.7 * tuck)
    const reach = 0.305 + 0.087 * open - 0.052 * beat + side * 0.048 * sweep
    const goal = new V(
      side * (0.125 + 0.143 * open + 0.031 * beat) + 0.073 * sweep,
      -0.245 + 0.145 * beat + 0.048 * open - side * 0.039 * sweep,
      reach,
    )
    solve(goal.multiplyScalar(k).applyQuaternion(chestQ).add(chest), local(side * 0.44, -1, -0.44), weight)
    palm = chestQ.clone()
      .multiply(turn(0, 1, 0, -side * (0.49 - 0.3 * open)))
      .multiply(turn(1, 0, 0, -1.48 - 0.66 * beat - 0.18 * open))
      .multiply(turn(0, 1, 0, side * (0.37 + 0.81 * open - 0.26 * beat) + 0.47 * sweep))
    close = 0.31 - 0.19 * open - 0.075 * beat
  }
  if (pocket) {
    // Leave the heel of the hand and the cuff above the pocket. The
    // fingers slide in along the diagonal stitching as the wrist rolls.
    const goal = pocketSeam(p, side)[1]
    goal.x += side * (p.tucked ? 0.024 : 0.036) * k
    goal.y += 0.041 * k
    goal.z += 0.026 * k
    solve(goal.applyQuaternion(pelvisQ).add(pelvis), local(side * (0.11 - 0.105 * tuck), 0.18, -1), pocket)
    palm = pelvisQ
      .clone()
      .multiply(turn(0, 0, 1, -side * 0.55))
      .multiply(turn(1, 0, 0, 0.49))
  }
  if (chestHold) {
    const z = 0.156 * k * (0.68 + 0.32 * p.size) + 0.014 * p.athletic
    const goal = new V(-0.125 * k, -0.133 * k, z).applyQuaternion(chestQ).add(chest)
    solve(goal, local(-0.31, -1, -0.45), chestHold)
    palm.slerp(
      chestQ
        .clone()
        .multiply(turn(0, 0, 1, 0.47))
        .multiply(gripQ),
      chestHold,
    )
    weight = Math.max(pocket, chestHold)
    close = 0.1
  }
  if (w.station?.seated && !right) {
    const goal = local(0.005, 0.092, -0.092).add(knee)
    solve(goal, local(0.73, -0.79, -0.41), 1)
    palm = facing
      .clone()
      .multiply(turn(1, 0, 0, -1.52))
      .multiply(turn(0, 1, 0, -1.32))
    weight = 1
  }

  // Turn the free elbow in when a passer comes alongside a phone check
  // or crouch. Keep the hand carrying the phone on its exact target.
  const pole = local(side * (0.72 - 0.4 * tuck * (right ? g.reading : g.bend)), -0.72, -0.9)
  if (right && frame.device && !w.callSide) {
    solve(frame.device.wrist, pole, frame.device.weight)
  } else if (g.reach) {
    const [, , , , , , , , lx, ly, lz] = g.reach
    solve(local(lx - 0.044 * tuck, ly, lz).add(pos), pole, g.bend)
  }

  return { palm, weight, close }
}

// Right wrist at contact with the screen-up phone, in the stance frame.
// The same point drives the knee correction and the hand solve.
export const pickupWrist = new V(-0.3, 0.066, 0.37)
const floorOffset = new V(-0.087, -0.036, 0.056)
const half = Math.PI / 2
const flat = turn(0, 1, 0, half).multiply(turn(1, 0, 0, half))

// The phone enters bottom first. The opening and its fabric clipping plane
// follow the same pelvis-local seam as the trousers, including hip roll.
function frontPocket(w: Walker, pelvis: V, pelvisQ: Q, depth: number) {
  const mouth = pocketSeam(w.p, -1)[1].applyQuaternion(pelvisQ).add(pelvis)
  const upright = pelvisQ
    .clone()
    .multiply(turn(0, 1, 0, 2.2))
    .multiply(turn(0, 0, 1, -0.26))
    .multiply(turn(1, 0, 0, -0.31))
  const up = new V(0, 1, 0).applyQuaternion(upright)
  const clip = depth > 0 ? new Plane().setFromNormalAndCoplanarPoint(up, mouth) : null
  const center = mouth.addScaledVector(up, w.p.scale * mix(0.098, -phoneHeight / 2 - 0.006, depth))
  return { upright, center, clip }
}

type Gesture = ReturnType<typeof gesture>

// The wrist follows the baked take between the pocket and reading height.
// Turn the screen toward the body and shift the grip to the upper edge
// before feeding the phone back into the same opening.
function checkTarget(w: Walker, g: Gesture, facing: Q, pelvis: V, pelvisQ: Q) {
  const k = w.p.scale
  const [, , , , , x, y, z] = g.check!
  const wrist = new V(x + 0.065 * g.raised, y - 0.92 + (w.station?.seated ? 0.044 : 0), z + 0.026 * g.raised)
    .multiplyScalar(k)
    .applyQuaternion(facing)
    .add(pelvis)
  const swipe = g.swipe!
  const rotation = facing
    .clone()
    .multiply(turn(1, 0, 0, 0.75 + (1 - g.raised) * 0.77))
    .multiply(turn(0, 0, 1, 0.095 + 0.8 * (swipe.pad + 0.019) * swipe.weight))
  const offset = new V(0.072, 0.055, -0.030).multiplyScalar(k)
  const edge = w.station ? 0.5 : Math.min(g.u, 1 - g.u)
  const align = smooth(0.3, 0.165, edge)
  const depth = smooth(0.165, 0.07, edge)
  let clip: Plane | null = null
  if (align) {
    const pocket = frontPocket(w, pelvis, pelvisQ, depth)
    clip = pocket.clip
    rotation.slerp(pocket.upright.multiply(turn(0, 1, 0, Math.PI)), align)
    offset.lerp(new V(0.046, -0.094, -0.035).multiplyScalar(k), align)
    wrist.lerp(pocket.center.sub(offset.clone().applyQuaternion(rotation)), align)
  }
  const palm = rotation
    .clone()
    .multiply(turn(0, 0, 1, -1.04 * align))
    .multiply(gripQ)
  return { wrist, weight: g.reading, palm, rotation, offset, visible: depth < 1, ground: null, clip, swipe }
}

// Wrist to handset centre and palm orientation, both in handset space.
// Share the same fit between the arm solve and the closed fingers.
export function callGrip(p: Person, side: number) {
  const offset = new V(0.002 * side, p.feminine ? 0.083 : 0.091, -0.034).multiplyScalar(p.scale)
  const palm = turn(0, 0, 1, -side * 1.43).multiply(side < 0 ? gripQ : new Q(-0.5, -0.5, -0.5, 0.5))
  return { offset, palm }
}

// Put the earpiece just over the ear canal with the glass facing in.
// Phone-local +Y points up and back, leaving the microphone by the jaw.
export function callTarget(w: Walker, head: V, headQ: Q) {
  const { p, callSide: side } = w
  const width = (p.feminine ? 0.089 : 0.091) * Math.sqrt(p.headScale) * (1 + 0.03 * p.mass)
  const ear = new V(side * width, 0.004 * p.headScale, -0.014 * p.headScale).applyQuaternion(headQ).add(head)
  const rotation = headQ.clone()
    .multiply(turn(0, 0, 1, -0.062 * side))
    .multiply(turn(1, 0, 0, p.feminine ? -0.71 : -0.76))
    .multiply(turn(0, 1, 0, side * half))
  const { offset, palm } = callGrip(p, side)
  const wrist = ear.sub(new V(0, 0.058, -0.006).multiplyScalar(p.scale).add(offset).applyQuaternion(rotation))
  palm.premultiply(rotation)
  return { wrist, palm, rotation, offset, weight: 1, visible: true, ground: null, clip: null, swipe: null }
}

// Drive the wrist toward the phone at contact, then let the solved hand
// carry the rigid handset until its top edge clears the trouser seam.
export function phoneTarget(w: Walker, g: Gesture, pos: V, facing: Q, pelvis: V, pelvisQ: Q) {
  if (g.check) return checkTarget(w, g, facing, pelvis, pelvisQ)
  if (w.action !== 'pickup' || w.next.move > 0) return null
  const k = w.p.scale
  const { u } = g
  const lift = g.slide
  const align = smooth(0.61, 0.77, u)
  const depth = smooth(0.77, 0.9, u)
  const { upright, center, clip } = frontPocket(w, pelvis, pelvisQ, depth)
  const stance = turn(0, 1, 0, w.next.yaw - w.next.steer)
  const rotation = stance
    .clone()
    .multiply(flat)
    .slerp(upright, smooth(0.535, 0.765, u))
  const offset = floorOffset
    .clone()
    .lerp(new V(-0.032, -0.105, 0.04), lift)
    .multiplyScalar(k)
  const palm = rotation
    .clone()
    .multiply(turn(0, 0, 1, 1.06 * lift))
    .multiply(turn(0, 1, 0, Math.PI + 0.23))
    .multiply(gripQ)
  const wrist = pickupWrist.clone().multiplyScalar(k).applyQuaternion(stance).add(w.next.pos)
  const ground = u < 0.49 ? wrist.clone().add(offset.clone().applyQuaternion(rotation)) : null
  if (g.reach) {
    const [, , , , , x, y, z] = g.reach
    wrist.lerp(new V(x, y, z).multiplyScalar(k).applyQuaternion(facing).add(pos), 1 - g.grip)
    wrist.lerp(center.sub(offset.clone().applyQuaternion(rotation)), align)
  }
  return {
    wrist,
    weight: Math.max(g.bend, g.carrying),
    palm,
    rotation,
    offset,
    visible: depth < 1,
    ground,
    clip,
    swipe: null,
  }
}

export function phonePose(device: ReturnType<typeof phoneTarget>, wrist: V, scale: number) {
  if (!device?.visible) return null
  const { ground, offset, rotation, clip } = device
  const position = ground ?? offset.applyQuaternion(rotation).add(wrist)
  return { position, rotation, scale, clip, swipe: device.swipe }
}
