import { cigaretteGrip, departure, droppedCentre, finish, smokerPose, stamp, support } from './smoke'
import { Vector3 as V, Quaternion as Q, Euler } from 'three'
import { clamp, drift, mix, smooth } from './identity'
import type { Sample } from './motion'
import { poseCouple } from './couple'
import { spectator } from './audience'
import { jogArm } from './jog'
import { Walker } from './crowd'
import { aimArm, callTarget, gesture, twoLink, pickupWrist, phoneTarget, phonePose } from './actions'
export { Walker }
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

// Smooth the maximum near equality. At zero width the exact ground
// constraint takes precedence, including when both feet are in contact.
function smoothMax(a: number, b: number, width: number) {
  const overlap = Math.max(0, width - Math.abs(a - b))
  return Math.max(a, b) + (width > 0 ? (overlap * overlap) / (4 * width) : 0)
}

const jogSupport = .79

// A running step has single support followed by flight. The next print
// isn't committed until the other foot lands. Start lifting the heel from
// the old print, then swing towards the newly reserved landing.
function jogFoot(w: Walker, side: number) {
  const { p, prev, now, next, phase } = w
  const stance = side === now.side
  const a = stance ? now : prev
  const b = stance ? now : next
  const age = stance ? phase : phase + 1
  const power = stance ? next.move : now.move
  const run = smooth(.18, .83, power)
  const release = mix(1, jogSupport, run)
  const u = clamp(age - 1)
  const travel = a.print.distanceTo(b.print)
  const swing = smooth(.015, .52, travel)
  const planted = age <= release || (!power && !swing)
  const yaw = a.angle + delta(a.angle, b.angle) * smooth(0, .91, u)
  // Keep the ball fixed through push-off. The forefoot unfolds later,
  // as the trailing shin folds and comes forward under the thigh.
  const push = run * smooth(.41, 1.04, age) * smooth(.82, .22, u)
  const impact = smooth(.22, .8, a.move) * smooth(.16, 0, age) +
    smooth(.22, .8, b.move) * smooth(.7, .98, u)
  const pitch = .81 * push - .105 * impact
  const toePitch = pitch > 0 ? pitch * smooth(release, 1.14, age) : pitch
  const pivot = pitch < 0 ? heel : ball
  const offset = (sole * sin(pitch) + pivot * (1 - cos(pitch))) * p.foot
  const arc = sin(pi * u) ** 2
  const h = smooth(0, 1, u) - .053 * arc * run
  const ankle = a.print.clone().lerp(b.print, h).addScaledVector(forward(yaw), offset)
  ankle.addScaledVector(across(yaw), side * .038 * arc * swing)
  const recovery = smooth(release, 1.29, age) * smooth(1.98, 1.29, age)
  const air = .074 * run * recovery + (.035 + .018 * run) * arc * swing
  const tip = ball * sin(pitch) + (toe - ball) * smoothMax(0, sin(toePitch), air)
  const floor = sole * cos(pitch) + smoothMax(heel * sin(pitch), tip, air)
  ankle.y = p.foot * (floor + air)
  const q = rot(yaw, pitch)
  const joint = new V(0, -sole * p.foot, ball * p.foot).applyQuaternion(q).add(ankle)
  const contact = new V(0, -sole * p.foot, pivot * p.foot).applyQuaternion(q).add(ankle)
  const free = smooth(release, release + .24, age) * smooth(1.98, 1.67, age)
  return { ankle, q, joint, toeQ: rot(yaw, toePitch), contact, pivot, planted, yaw, free,
    flex: .31 + .51 * recovery, pole: side * .08, swing: power }
}

// Stance absorbs the landing, then returns the vertical take-off velocity.
// Join the parabola with matching position and slope at both ends.
function jogRise(w: Walker) {
  const { phase, now, next } = w
  const support = jogSupport
  const time = now.duration
  const flight = time * (1 - support)
  const t = phase * time
  const v = 9.81 * flight * .5
  const loading = phase / support
  const arc = phase < support
    ? -v * t * (1 - loading) - .020 * sin(pi * loading) ** 2
    : (t - support * time) * (v - 4.905 * (t - support * time))
  const drive = mix(now.move, next.move, smooth(0, 1, phase))
  return (-.038 + arc) * smooth(.05, .88, drive)
}

// Ground targets are the balls of the feet in the station's frame.
// Swing the crossing shoe around the planted shin, then let its heel
// settle independently while the forefoot stays flat on the pavement.
function poleFoot(w: Walker, side: number, stance: ReturnType<typeof smokerPose>) {
  const { left, wide, back, press, grind } = stance
  const right = side < 0
  const crossed = 1 - wide - back
  const arc = (u: number) => 4 * u * (1 - u)
  const lift = right ? arc(crossed) + wide * back * 4 + arc(press) : arc(left)
  const x = right ? .225 * crossed - .277 * wide + mix(-.078, stamp.side, press) * back : mix(support.side, .284, left)
  const z = right ? .30 * crossed + .31 * wide + mix(.062, stamp.ahead, press) * back + .153 * arc(crossed) : mix(support.ahead, .27, left)
  const yaw = w.now.yaw + (right ? .24 * crossed - .53 * wide + stamp.angle * back + .18 * grind : mix(support.angle, .24, left))
  const pitch = right ? .64 * crossed + .79 * back * stance.heelUp + .13 * lift + .11 * grind : .1 * lift
  const q = rot(yaw, pitch)
  const joint = w.now.pos.clone().addScaledVector(across(w.now.yaw), x).addScaledVector(forward(w.now.yaw), z)
  joint.y = (right ? .061 : .034) * lift
  const ankle = new V(0, sole, -ball).multiplyScalar(w.p.foot).applyQuaternion(q).add(joint)
  return { ankle, q, joint, toeQ: rot(yaw), contact: joint, pivot: ball, planted: lift === 0, yaw,
    free: 0, flex: 0, pole: 0, swing: 0 }
}

function footPose(w: Walker, side: number, motion: Sample) {
  if (w.p.runner) return jogFoot(w, side)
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
  // Cross through level smoothly in flight. During contact the pivot
  // must rest exactly on the heel or ball of the shoe.
  const flightArc = sin(pi * u)
  const rocker = (x: number) => smoothMax(0, x, 0.19 * flightArc)
  const push = 0.09 * smooth(0.67, 1, age) * smooth(1.33, 1, age)
  const pitch = (p.rollator ? .38 : 0.7 + 0.3 * p.lift) * (
    (0.83 + 0.16 * stride) * (rocker(angle) + push) * roll - 0.9 * stride * rocker(-angle) * landing
  )
  const toePitch = pitch > 0 ? pitch * smooth(0, 0.56, u) : pitch
  // Lead a change of direction with the unweighted toe. The supporting
  // shoe keeps its previous heading until it leaves the ground.
  const turn = delta(a.angle, b.angle)
  const pivoting = smooth(0.14, 0.63, Math.abs(turn))
  const yaw = a.angle + turn * smooth(0, 1 - 0.16 * pivoting, u)
  const pivot = pitch < 0 ? heel : ball
  const lever = u ? mix(ball, heel, smooth(0.48, 0.85, u)) : pivot
  const offset = (sole * sin(pitch) + lever * (1 - cos(pitch))) * p.foot

  // Reconstruct the model's forward ankle travel in units of a stride.
  // Ease its endpoints to the two planned, immovable prints.
  const travel = a.print.distanceTo(b.print)
  const arc = flightArc ** 2
  const model = age / 2 - 0.25 + motion[`${leg}Reach`] - offset / (1.6 * p.legs)
  const ease = smooth(0, 1, u) - 1.75 * u ** 2 * (1 - u) ** 3
  const h = mix(ease, model, 0.53 * arc * smooth(0.2, 0.7, travel))
  const ankle = a.print.clone().lerp(b.print, h).addScaledVector(forward(yaw), offset)
  const sweep = clamp(side * motion[`${leg}Sweep`] * p.scale, -0.018, 0.048)
  const lateral = (0.018 + 0.54 * sweep + 0.018 * pivoting) * (1 - w.tuck[side < 0 ? 0 : 1])
  ankle.addScaledVector(across(yaw), side * lateral * arc * smooth(0, 0.52, travel))

  // Blend heel and toe clearance while airborne. A hard switch as pitch
  // crosses zero would snap the ankle up and send a jolt through the knee.
  const clearance = smooth(0.01, 0.25, travel)
  const air = arc * clearance
  const tip = ball * sin(pitch) + (toe - ball) * smoothMax(0, sin(toePitch), 0.24 * air)
  const floor = sole * cos(pitch) + smoothMax(heel * sin(pitch), tip, 0.088 * air)
  // Gathering the feet after yielding can be much shorter than the last
  // stride. Keep the free shoe low on that small recovery step.
  const swing = (p.rollator ? (side > 0 ? .29 : .5) : 1) * Math.min(Math.max(a.move, b.move), 0.12 + travel / (1.85 * p.step))
  // Most of the model's ankle lift comes from rolling over the toes.
  // Fit the remaining clearance between takeoff and landing.
  const lift = sole + motion[`${leg}Lift`] * swing * (0.49 + 0.21 * p.lift)
  const flight = smooth(0, 0.3, u) * smooth(1, 0.75, u) * clearance
  ankle.y = p.foot * (floor + flight * smoothMax(0.013, lift - floor, 0.039))
  const q = rot(yaw, pitch)
  const joint = new V(0, -sole * p.foot, ball * p.foot).applyQuaternion(q).add(ankle)
  const contact = new V(0, -sole * p.foot, pivot * p.foot).applyQuaternion(q).add(ankle)
  const free = smooth(0.025, 0.4, u) * smooth(1, 0.62, u)
  const flex = motion[`${leg}Knee`]
  const pole = motion[`${leg}Pole`]
  return { ankle, q, joint, toeQ: rot(yaw, toePitch), contact, pivot, planted: u === 0, yaw, free, flex, pole, swing }
}

export function pose(w: Walker) {
  const frame = basePose(w)
  if (w.partner) poseCouple(frame, w.p, w.partner.p)
  return frame
}

function basePose(w: Walker) {
  const { p, time: t, phase: u, now, next, prev } = w
  const center = w.center
  const smoke = p.smoker && w.station ? smokerPose(w.smokerTime) : undefined
  // Release the authored pose into the live gait before toe-off. Both
  // solves use the same last footprints, even if the path ahead is busy.
  const resume = smoke ? smooth(finish.walk - .52, finish.walk, w.smokerTime) : 1
  const yaw = center.yaw + (smoke?.turn ?? 0)
  const pos = center.pos
  if (smoke) {
    const pole = new V(3.92, 0, -3.72)
    pos.sub(pole).applyQuaternion(rot(smoke.turn)).add(pole)
  }
  const carry = now.duration * u * (1 - u) ** 4
  const g = gesture(w)
  const { bend, reach: take, scan } = g
  const facing = rot(yaw)
  const act = w.routine?.sample(t)
  const child = p.age ? spectator(w, pos.x, pos.z) : null
  const slow = (channel: number, rate = 0.7) => drift(t * rate, p.seed + channel)
  const wave = pi * (u + (now.side < 0 ? 1 : 0))
  const motion = w.motion.sample(wave)
  const transfer = smooth(0, 1, u)
  const drive = mix((now.move + prev.move) * 0.5, (now.move + next.move) * 0.5, transfer)
  const reach = clamp(p.step / (0.8 * p.legs), 0.58, 1.12)
  const tempo = clamp(p.cadence / 110, 0.76, 1.26) + w.effort
  const energy = drive * reach * (0.61 + 0.39 * tempo)
  const upperDrive = mix(drive, w.momentum, 0.46)
  const upperEnergy = upperDrive * reach * (0.61 + 0.39 * tempo)
  const turn = delta(now.yaw, next.yaw)
  const headLead = mix(delta(prev.yaw, now.yaw), turn, transfer)

  // Carry the last step into the supporting hip. As the trailing shoe
  // settles, the knees soften and the upper body finishes moving forward.
  const unloading = prev.move * (1 - now.move) ** 2 * (1 - transfer)
  const loading = now.move * (1 - next.move) ** 2 * transfer
  const brake = loading + unloading

  // The planned route carries the smooth root. Add the small within-stride
  // displacement of the hips, then retarget to this walker's leg lengths.
  // Shift weight onto the loaded leg before turning a shoulder through
  // the gap. When resting, rock much more slowly from one hip to the other.
  const seated = w.station?.seated
  const rest = smooth(0, 1, w.rest) * (1 - bend)
  const blocked = w.attention.frustration * (1 - bend) * (1 - g.reading)
  let breath = sin((1.42 + 0.41 * p.agility) * t + p.seed + 0.4 * slow(51, 0.33))
  if (smoke) breath = mix(smoke.breath, breath, resume)
  const balance =
    rest *
    (seated ? 0.22 : 1) *
    ((p.phase - 0.5) * 0.049 +
      0.024 * sin(t * (0.78 + 0.36 * p.agility) + p.seed) +
      blocked * (p.asym < 0 ? -0.017 : 0.017))
  // Load the new foot just after contact. The pelvis travels a few
  // millimetres farther over that leg while the rib cage counterbalances.
  const weight = (1 + 0.19 * p.mass - 0.12 * p.agility) * (1 + 0.14 * slow(52, 0.54))
  const load = sin(wave - 0.18) * drive * weight
  const pivot = clamp(0.52 * headLead, -0.24, 0.24) * drive
  // Arthur unloads the left leg early. His hips stay nearer the right
  // foot and the trunk dips into the handles as the left foot accepts load.
  const limp = p.rollator ? drive * smooth(-.32, .92, sin(wave + .16)) : 0
  let shift = p.rollator ? .025 * load - .011 + .42 * balance : p.runner ? .014 * load + balance - .018 * w.caution + .135 * w.bank :
    motion.shift * (0.5 + p.shift / 0.083) * drive * (1 + 0.07 * slow(9)) +
    0.002 * load +
    p.favor * drive * (0.075 - 0.062 * cos(2 * wave)) +
    0.023 * scan -
    0.016 * w.caution +
    0.004 * slow(11) +
    balance +
    0.024 * now.side * (loading - unloading) +
    (1 - drive) * 0.012 * slow(29, 0.39) +
    g.reading * (g.check?.[0] ?? 0) * 0.6
  if (smoke) shift = mix(smoke.shift + .004 * slow(29, .32), shift + departure.side, resume)
  // Let the frame lead, then carry the hips up to it as weight
  // transfers to the planted leg. Keep knees flexed even at rest.
  const surge = smoke ? smoke.surge : p.rollator ? -.022 - .014 * sin(2 * wave - .25) * drive : p.runner ? -.009 * sin(2 * wave) * drive : motion.surge * 0.34 * energy + (0.021 * brake - 0.012 * w.acceleration) * p.scale
  const pelvis = pos.clone().addScaledVector(across(yaw), shift).addScaledVector(forward(yaw), surge)
  // A sudden yield cancels the next footfall. Continue at the incoming
  // velocity at contact, then absorb it over the planted leg within this step.
  pelvis.addScaledVector(w.carry, carry)
  if (child) pelvis.addScaledVector(forward(yaw), -child.back)
  if (act) pelvis.addScaledVector(across(yaw), act.base[0] * p.scale)
    .addScaledVector(forward(yaw), act.base[2] * p.scale)
  if (take)
    pelvis.lerp(new V(take[0], 0, take[2]).multiplyScalar(p.scale).applyQuaternion(facing).add(pos), bend)
  let tilt =
    motion.hipRoll * (0.35 + p.roll / 0.13) * drive +
    0.005 * load +
    0.018 * slow(31, 0.42) * (1 - drive) +
    balance * 0.82
  if (smoke) tilt = mix(smoke.tilt, tilt, resume)
  const strideBeat = cos(wave - .15)
  const hipTurn = smoke ? smoke.hipTurn : p.runner ? -.091 * strideBeat * drive : motion.hipYaw * (0.53 + p.twist / 0.24) * energy
  const pelvisQ = rot(
    yaw + hipTurn + 0.28 * pivot + 0.082 * w.caution * (1 - bend),
    child ? .04 + .26 * child.fold - .17 * child.settle : p.rollator ? .14 : 0.04 + motion.lean * drive + 0.6 * bend * (take?.[3] ?? 0),
    p.rollator ? .042 * load - .036 * limp : p.runner ? .045 * load - .35 * w.bank : tilt,
  )
  const hips = sides.map((s) => new V(p.hip * s, 0, 0).applyQuaternion(pelvisQ))
  const feet = sides.map((s) => smoke ? poleFoot(w, s, smoke) : footPose(w, s, motion))
  const rise = p.runner ? jogRise(w) : motion.rise * (p.rise / 0.044) * drive * (0.95 - 0.1 * blocked)
  let y = p.legs * 0.992 + sole * p.foot - 0.006 + (rise - 0.007 * drive) * reach
  if (act) y = p.legs + sole * p.foot - .031 + act.base[1] * p.scale
  else if (p.rollator) y = p.legs + sole * p.foot - .056 - .024 * limp - .008 * cos(2 * wave - .6) * drive - .007 * brake
  else if (p.runner) y = p.legs + sole * p.foot - .015 + rise
  else if (seated) y = 0.425 + 0.099 * p.scale
  else y += rest * (0.009 + 0.006 * p.agility - 0.009 * blocked) - 0.011 * brake
  // Soften the supporting knee before a shuffle. Otherwise releasing the
  // longer leg's reach constraint pops the hips up as the shoe lifts.
  if (smoke) y = mix(p.legs + sole * p.foot - smoke.sink, y, resume)
  if (child) y = mix(y, (p.age === 9 ? .097 : .102) * p.scale, child.down)
  if (take) y = mix(y, take[1] * p.scale, bend)
  // A sudden yield can leave a shoe well in front of the pelvis. As it
  // lifts, release the old leg's height constraint over the weight transfer
  // so the supporting knee straightens gradually instead of springing up.
  const gather = smooth(0.45, 0.05, now.move) * smooth(0.22, 0.65, prev.move)
  if (!p.runner && gather > 0 && !seated) {
    const hip = hips[now.side < 0 ? 1 : 0]
    const dx = now.pos.x + (pelvis.x - pos.x) + hip.x - prev.print.x
    const dz = now.pos.z + (pelvis.z - pos.z) + hip.z - prev.print.z
    const height = Math.sqrt(Math.max(0, p.legs ** 2 - dx * dx - dz * dz)) + sole * p.foot - hip.y
    const hold = smooth(0, p.support + 0.04, u) * smooth(0.83, p.support + 0.04, u)
    y -= gather * hold * smoothMax(0, y - height, 0.012)
  }
  // As the heel lands, both feet constrain the pelvis. Narrow the soft
  // reach margin so the leading knee can extend, then ease it back as
  // weight settles onto that leg. Keep the extra flex on short steps.
  const landing = cos(wave) ** 2 * smooth(0.35, 1, drive)
  const margin = mix(0.026 - 0.008 * landing, 0.009, rest)
  // Both legs start from the same reference pelvis. Share each reach
  // correction between the swinging ankle and the supporting hip.
  let drop = 0
  for (let i = 0; i < 2; i++) {
    const foot = feet[i]
    const offset = hips[i].clone().add(pelvis).sub(foot.ankle)
    // The law of cosines converts Kimodo's knee angle into a desired
    // hip-to-ankle reach. Keep a little flex even at full extension.
    const span = p.legs ** 2 - offset.x ** 2 - offset.z ** 2
    const target = foot.flex * mix(0.55 * drive, 0.89 * foot.swing, foot.free)
    const folded = 2 * p.thigh * p.shin * (1 - cos(Math.hypot(0.085, target)))
    const limit = Math.sqrt(Math.max(0, span - folded)) - offset.y
    const correction = smoothMax(0, y - limit, margin)
    const lift = foot.free * correction
    // A smooth upper bound avoids switching abruptly between legs.
    drop = Math.hypot(drop, correction - lift)
    foot.ankle.y += lift
    foot.joint.y += lift
    foot.contact.y += lift
  }
  pelvis.y = y - drop

  let sway = p.rollator ? .022 - .055 * load + .017 * w.caution : p.runner ? -.032 * load - w.bank + .065 * w.caution :
    motion.sway * upperDrive +
    0.006 * load -
    0.092 * headLead * drive +
    0.068 * w.caution +
    p.favor * 0.3 * drive +
    0.48 * balance
  if (smoke) sway = mix(smoke.sway, sway, resume)
  let pitch =
    p.lean * (0.26 + 0.35 * drive) +
    0.033 * (tempo - 1) * drive +
    0.021 * slow(12, 0.4) +
    motion.lean * upperDrive +
    0.024 * w.acceleration +
    0.105 * w.effort * drive -
    0.006 * breath -
    0.016 * blocked +
    0.035 * brake
  pitch += (g.check?.[3] ?? 0) * g.reading * 0.82 + (seated ? 0.16 : 0) + 0.011 * rest * slow(45)
  if (p.runner) pitch = .037 + .061 * upperDrive + .049 * w.acceleration +
    .013 * sin(2 * wave - .48) * drive + .009 * breath
  if (p.rollator) pitch = .518 + .045 * limp + .017 * sin(2 * wave - .4) * drive + .015 * breath + .022 * slow(12, .35)
  if (act) pitch = .035 + act.base[3] + .007 * breath - .055 * act.lift
  if (child) pitch = .015 + .63 * child.fold - .068 * child.settle + child.bounce + .018 * slow(12) + .007 * breath
  if (take) pitch = mix(pitch, take[3] * 1.075, bend)
  if (smoke) pitch = mix(smoke.pitch, pitch, resume)
  // Short shuffling steps turn the trunk together. A full stride lets
  // the shoulders counter-rotate and start a change of heading first.
  const strideTurn = smooth(0.32, 1, reach * upperDrive)
  let twist = act ? act.base[4] : p.rollator ? .038 * strideBeat * drive + .065 * w.caution : p.runner ? .116 * cos(wave - .29) * upperDrive + .49 * w.caution + .68 * w.bank :
    mix(hipTurn, motion.chestYaw * upperEnergy, 0.68 + 0.32 * strideTurn) * (1 + 0.08 * slow(33)) +
    (w.dialogue ? 0.21 : 0.08) * w.attention.headYaw * (1 - bend) * (1 - g.reading) +
    0.28 * scan +
    (take?.[4] ?? 0) * bend +
    0.46 * w.caution * (1 - bend) * (1 - 0.55 * g.reading) +
    0.062 * rest * slow(43, 0.48) +
    g.reading * (g.check?.[4] ?? 0) * 0.64
  if (smoke) twist = mix(-.085 * (1 - smoke.up) - .13 * smoke.lookDown + .015 * smoke.draw, twist, resume)
  // Load the far side of the rib cage, then let the neck counterbalance
  // so the eyes can stay on the approaching person. Keep the grip steady.
  const avoid = w.brace * (1 - bend) * (1 - g.reading) * (w.callSide ? .38 : 1)
  let roll = act ? .16 * act.base[5] : p.rollator ? -.048 * load + .019 * avoid : p.runner ? -.8 * w.bank - .039 * load + .082 * avoid : motion.chestRoll * upperDrive - 0.009 * load - 0.42 * balance + .052 * avoid
  if (smoke) roll = mix(smoke.roll, roll, resume)
  const clapTurn = child && p.age === 9 ? child.raise * (.061 - .084 * child.open) : 0
  const chestQ = rot(yaw + twist + 0.021 * slow(13) + 0.48 * pivot + clapTurn, pitch, roll + .031 * (child?.sway ?? 0))
  // The lower back curves slightly forward, then the rib cage settles
  // back above the hips. Release that counter-curve during a full bend.
  const lumbar = p.scale * 0.012 * (1 - bend)
  const spine = pelvis
    .clone()
    .add(
      new V(0, p.trunk * 0.34, lumbar).applyQuaternion(rot(yaw, pitch * (0.58 + 0.34 * bend), sway * 0.55)),
    )
  // Let the lumbar and thoracic segments absorb part of the contact
  // correction so a long step doesn't pull the eyes down with the hips.
  const absorb = 0.016 * Math.tanh(drop / 0.02) * drive
  spine.y += 0.4 * absorb
  const chest = spine
    .clone()
    .add(new V(0, p.trunk * 0.66 + 0.0035 * breath, -lumbar).applyQuaternion(rot(yaw, pitch, sway)))
  chest.y += 0.6 * absorb
  chest.addScaledVector(across(yaw), -.013 * avoid * p.scale)
  // Make up for different arm lengths by sinking farther into the knees.
  // Both prints stay fixed while the hand closes on the ground target.
  if (take) {
    const shoulder = new V(-p.socket, -0.014, p.shoulderSet).applyQuaternion(chestQ).add(chest)
    const target = pickupWrist.clone().multiplyScalar(p.scale).applyQuaternion(facing).add(pos)
    const offset = shoulder.sub(target)
    const maxY = Math.sqrt(Math.max(0, (p.arm + p.forearm - 0.025) ** 2 - offset.x ** 2 - offset.z ** 2))
    const correction =
      smoothMax(0, offset.y - maxY, 0.02) * smooth(0.33, 0.46, g.u) * smooth(0.635, 0.51, g.u)
    for (const point of [pelvis, spine, chest]) point.y -= correction
  }
  const read = g.raised * (1 - g.lookUp)
  const pickup =
    w.action === 'pickup' && !next.move
      ? w.actionTime < 0 && now.move
        ? smooth(0, 0.88, u)
        : smooth(0.94, 0.69, g.u)
      : 0
  const face = w.attention.face(t, read, pickup, scan)
  if (act) {
    face.smile += .23 + .1 * slow(71, .42)
    face.lift += .08 + .23 * act.elevation
  }
  if (smoke) {
    face.smile *= 1 - smoke.draw
    face.jaw = mix(face.jaw, .025, smoke.draw) + .17 * smoke.exhale
    face.press = mix(face.press, .045, smoke.draw)
    face.knit += .12 * smoke.inhale
  }
  if (w.dialogue) {
    const { jaw, emphasis, speaking, response, glance } = w.dialogue
    face.jaw += jaw
    face.press *= 1 - speaking
    face.lift += 0.17 * emphasis + 0.08 * response
    face.smile += 0.15 * glance + 0.19 * response
    face.nod += 0.125 * response - 0.053 * emphasis
  }
  if (child) {
    face.smile = clamp(face.smile + .38 + .09 * slow(78, .75) + .53 * child.grin)
    face.lift += .23 + .11 * slow(26)
    face.jaw += .095 + .05 * slow(28) + .11 * child.grin
  }
  const lookUp = child?.aim(chest.y + p.earRise) ?? 0
  const freeLook = act || child ? 0 : 1 - Math.max(bend, pickup, read, Math.abs(scan))
  const attention = w.attention
  // Keep his attention on the way ahead for the first stride. A passing
  // pedestrian or an idle glance can otherwise pull his chin down again.
  const ahead = p.smoker ? smooth(finish.untwist + .12, finish.walk - .15, w.smokerTime) *
    smooth(finish.walk + 1.5, finish.walk + .65, w.smokerTime) : 0
  const turnWeight = freeLook * (1 - (smoke?.lookDown ?? 0)) *
    (smoke ? mix(.36 * (1 - smoke.draw), 1, resume) : w.callSide ? .55 : 1)
  // Watch the top of the pattern. The eyes lead a smaller head turn.
  let turnHead = child ? -.39 * child.turn + .86 * child.glance + .024 * slow(16) : act ? .36 * act.focus + .016 * slow(16) :
    motion.look * drive +
    0.026 * slow(16) +
    0.92 * scan -
    0.12 * read -
    0.18 * bend +
    turnWeight * attention.headYaw
  if (smoke) {
    const idle = .14 * (1 - smoke.up) + .24 * smoke.exhale + turnWeight * attention.headYaw + .09 * slow(16, .31)
    turnHead = mix(idle, turnHead, resume)
  }
  let nod = child ? -.69 * lookUp + .35 * child.fold + .38 * child.glance - .5 * child.bounce + .024 * slow(17) : act ? -.117 - .37 * act.elevation + .024 * slow(17) :
    p.gaze +
    motion.nod * drive +
    0.027 * slow(17, 0.35) +
    read * 0.69 +
    freeLook * attention.headDown +
    bend * (0.53 + pitch * 0.6) +
    0.38 * pickup * (1 - bend) +
    face.nod
  if (smoke) {
    const idle = .064 + .105 * smoke.draw - .136 * smoke.exhale + .048 * slow(17, .43)
    nod = mix(idle, nod, resume)
  }
  if (ahead) {
    turnHead = mix(turnHead, .08 + .16 * attention.headYaw + .026 * slow(16), ahead)
    nod = mix(nod, .035 + .02 * slow(17) + motion.nod * drive, ahead)
  }
  if (smoke?.lookDown) {
    const downward = .83 + .24 * smoke.fall + .065 * smoke.press + .025 * smoke.grind
    turnHead = mix(turnHead, -.51 + .16 * smoke.fall, smoke.lookDown)
    nod = mix(nod, downward, smoke.lookDown)
  }
  const listen = w.dialogue ? -w.callSide * (0.072 + 0.038 * (1 - w.dialogue.speaking)) : 0
  const cant = sway * .28 + .033 * slow(18, .43) + listen + turnWeight * attention.tilt - .039 * avoid
  const headQ = rot(yaw + turnHead, nod, cant)
  // Residual gaze is relative to the rotating skull. As the head catches
  // up, the irises recenter instead of adding the same turn twice.
  let eyeYaw = child ? -.61 * child.turn + .51 * child.glance : act ? .93 * act.focus : freeLook * w.gaze + 1.08 * g.eyeScan - turnHead
  if (smoke) eyeYaw = mix(.33 * (w.gaze - attention.headYaw), eyeYaw, resume)
  let eyePitch = child ? .31 * lookUp + .063 * child.fold - .19 * child.glance : act ? .085 + .25 * act.elevation :
    nod -
    p.gaze -
    freeLook * w.attention.down -
    bend * (0.53 + pitch * 0.6) -
    0.69 * read -
    0.38 * pickup * (1 - bend)
  if (smoke) eyePitch = mix(-.08 * smoke.draw + .034 * slow(16), eyePitch, resume)
  // The base of the neck follows the upper back. The upper cervical
  // segment shares the turn with the head, keeping the gaze independent
  // of the chest and carrying the chin forward when looking down.
  const neck = new V(0, p.neckRise, p.neckSet).applyQuaternion(chestQ).add(chest)
  // Split the turn between the skull and the slower cervical response.
  // Keep deliberate bends and phone poses on their authored paths.
  const neckAim = rot(
    yaw + turnHead + .72 * turnWeight * (attention.neckYaw - attention.headYaw),
    nod + .72 * freeLook * (attention.neckDown - attention.headDown),
    cant + .09 * avoid,
  )
  const neckQ = chestQ.clone().slerp(neckAim, .43)
  const head = new V(0, p.earRise - p.neckRise, p.headSet - p.neckSet).applyQuaternion(neckQ).add(neck)
  head.y -= (p.runner ? .29 : .18) * rise
  const localQ = facing.clone().invert()
  const device = w.callSide ? callTarget(w, head, headQ) : phoneTarget(w, g, pos, facing, pelvis, pelvisQ)
  const limbs = sides.map((s, i) => {
    const hip = hips[i].add(pelvis)
    const foot = feet[i]
    const steering = delta(yaw, foot.yaw)
    let kneeYaw = yaw + 0.43 * steering + 0.61 * drive * foot.pole + s * (0.16 * bend + (seated ? 0.14 : 0))
    if (smoke) kneeYaw = mix(yaw + s * smoke.kneeOut, kneeYaw, resume)
    const pole = forward(kneeYaw)
    if (child) {
      // As the thighs turn horizontal, keep the knee bend facing up
      // and slightly out instead of letting the IK plane flip sideways.
      pole.y = child.down * 1.55
      pole.addScaledVector(across(yaw), s * .29 * child.down)
    }
    const knee = twoLink(hip, foot.ankle, pole, p.thigh, p.shin)
    const strap = s === 1 ? smooth(0, 1, w.strap) : 0
    const side = s > 0 ? 'Left' : 'Right'
    const arm = motion[`${side}Upper`]
    const fore = motion[`${side}Fore`]
    const armPhase = ((arm - 0.14) * upperDrive) / 0.27
    const tuck = w.armTuck[i]
    const jog = p.runner ? jogArm(w, s, wave, tuck) : null
    const running = jog ? smooth(.05, .68, upperDrive) : 0
    // Each arm has its own slow rhythm. A small elbow draw leads the
    // wrist roll, and the fingers close gently as the arm relaxes.
    const tone = slow(64 + i, 0.57)
    const lift = smooth(0.26, 0.87, tone)
    const trail = sin(wave - 0.43 - p.lag) * s * upperDrive
    const calling = w.callSide === s
    const free = calling ? 0 : (1 - bend) * (1 - strap) * (s < 0 ? 1 - g.reading : 1)
    // Elevation and protraction pivot at the sternum. The sleeve and
    // shoulder socket share the rotation, leaving the collar in place.
    const holding = calling ? 1 : s < 0 ? g.reading : strap
    const nearShoulder = Math.max(0, s * avoid)
    const shrug =
      free *
        (0.005 * lift -
          0.004 * trail +
          0.003 * tuck + .009 * nearShoulder +
          0.002 * breath +
          blocked * (s * p.asym * 0.022 + 0.004)) +
      0.005 * holding + running * (jog?.rise ?? 0) + (s < 0 ? .13 : .05) * clapTurn
    const draw = jog ? mix(-.009 * armPhase, jog.draw, running) : -.009 * armPhase
    const protract = free * (0.008 * tuck + draw - .017 * nearShoulder) + (calling ? -0.018 : 0.012 * holding)
    const lever = (s * p.scale) / p.socket
    const clavicleQ = chestQ.clone().multiply(rot(-lever * protract, 0, lever * shrug))
    const shoulder = new V(s * p.socket, -0.014, p.shoulderSet).applyQuaternion(clavicleQ).add(chest)
    const amplitude =
      (1 - 0.65 * tuck) * (0.36 + p.swing / 0.49) * upperEnergy * (1 + s * p.asym + 0.09 * slow(19 + i))
    const origin = shoulder.clone().sub(pelvis).applyQuaternion(localQ)
    // In a squeeze, guide the elbow back along the ribs. Compensate for
    // chest rotation so the hand stays near the rear of the hip.
    const armPitch = mix(
      0.14 + (arm - 0.11) * amplitude + 0.025 * slow(21 + i) - 0.052 * lift,
      0.445 + 0.065 * armPhase + (0.66 * origin.z) / p.arm,
      tuck,
    )
    // Let the elbow open on the backswing. Carrying the forearm's
    // delayed curve through the reversal keeps the wrist from marching.
    const flex =
      mix(p.flex, 0.64 * (arm - fore) + 0.23 * p.flex, upperDrive) -
      0.067 * armPhase +
      0.035 * slow(23 + i) +
      0.12 * lift +
      0.028 * trail +
      0.035 * blocked
    const forePitch = mix(
      armPitch - flex,
      -0.122 + 0.055 * armPhase + 0.034 * trail + (0.26 * origin.z) / p.forearm,
      tuck,
    )
    let curl = mix(0.35 - 0.13 * armPhase + 0.12 * slow(32 + i) + 0.11 * lift, 1.04, strap)
    // Let the arm hang from the shoulder toward the hip. Use the body's
    // width, independent of sleeve volume, with just a small outward bend.
    // The hand comes back in as it swings past the front or back of the hip.
    const sideReach = clamp((p.seat - mix(p.socket, s * origin.x, 0.55)) / p.scale + 0.029, 0.024, 0.073)
    const sweep = smooth(0.12, 0.48, Math.abs(forePitch))
    const slope = (sideReach * p.scale) / (p.arm + p.forearm) - 0.038 * tuck
    const flare =
      slope + 0.54 * p.bend + 0.014 * slow(27 + i) + 0.21 * s * motion[`${side}UpperSide`] * drive
    const foreSide = slope - 0.034 - 0.079 * sweep + 0.19 * s * motion[`${side}ForeSide`] * drive
    const upperQ = rot(yaw, armPitch, s * flare)
    const foreQ = rot(yaw, forePitch, s * foreSide)
    if (jog) {
      upperQ.slerp(rot(yaw + .33 * twist, jog.back, s * jog.flare - .39 * w.bank), running)
      foreQ.slerp(rot(yaw - s * jog.inward + .32 * twist, jog.fore, -.21 * w.bank), running)
      curl = mix(curl, jog.curl, running)
    }
    // The hand on a backpack strap travels with the rib cage in a crouch.
    if (strap) {
      const pull = 0.24 + 0.026 * armPhase + 0.018 * tone
      upperQ.slerp(chestQ.clone().multiply(rot(0, pull, s * 0.075)), strap)
      foreQ.slerp(chestQ.clone().multiply(rot(-s * 0.29, pull - 2.49, -s * 0.059)), strap)
    }
    const directed = smoke || child || act || p.rollator || w.dialogue || (s < 0 ? w.pocket || w.chestHand || device : w.leftPocket || seated)
    const restHand =
      directed || (bend && strap < 1)
        ? aimArm(w, g, s, {
            juggling: act?.arms[i],
            smoke: smoke && { ...smoke, head, headQ },
            child,
            device,
            pos,
            facing,
            pelvis,
            pelvisQ,
            chest,
            chestQ,
            shoulder,
            knee,
            upperQ,
            foreQ,
          })
        : null
    const elbow = shoulder.clone().add(new V(0, -p.arm, 0).applyQuaternion(upperQ))
    const wrist = elbow.clone().add(new V(0, -p.forearm, 0).applyQuaternion(foreQ))
    const handQ = foreQ
      .clone()
      .multiply(
        rot(
          -s * (0.21 + free * (0.084 * trail + 0.13 * slow(70 + i, 0.56))),
          mix(0.095 + 0.082 * trail - 0.072 * tone, -0.68, strap),
          s * (0.051 + 0.033 * tone - 0.067 * tuck * free),
        ),
      )
    if (jog) handQ.multiply(rot(0, .4 * running * jog.palm, s * running * jog.palm))
    const texting = s < 0 ? g.reading : 0
    const handWeight = (restHand?.weight ?? 0) * (1 - Math.max(bend, texting, s < 0 ? g.carrying : 0))
    // Let the forearm come off the backpack strap before rolling the
    // palm into a pocket. This keeps the wrist on one rotation arc.
    if (restHand) handQ.slerp(restHand.palm, strap ? smooth(0.48, 1, handWeight) : handWeight)
    if (s < 0 && device) handQ.slerp(device.palm, Math.max(g.reading, g.carrying))
    const pinch = s < 0 ? g.grasp : 0
    if (restHand) curl = mix(curl, restHand.close, handWeight)
    curl = mix(curl, 0.49, texting)
    return {
      hip,
      knee,
      kneeYaw,
      foot,
      shoulder,
      clavicleQ,
      elbow,
      wrist,
      upperQ,
      foreQ,
      handQ,
      curl,
      pinch,
      calling,
      slide: g.slide,
      texting,
    }
  })
  if (ahead) {
    eyeYaw = mix(eyeYaw, .12 * (w.gaze - attention.headYaw), ahead)
    eyePitch = mix(eyePitch, -.036, ahead)
  }
  if (smoke?.track) {
    // Solve the residual in head space after the arm and neck have moved.
    // The eyes stay on the contact point as his weight shifts over the shoe.
    const { wrist, handQ } = limbs[0]
    const target = new V()
    const age = w.smokerTime - finish.release
    if (age < 0) {
      target.copy(cigaretteGrip)
      target.x -= .039
      target.multiplyScalar(p.scale).applyQuaternion(handQ).add(wrist)
    } else droppedCentre(target, p.scale, age)
    target.sub(head).applyQuaternion(headQ.clone().invert())
    target.y -= .013 * p.scale
    target.z -= .078 * p.scale
    eyeYaw = mix(eyeYaw, clamp(Math.atan2(target.x, target.z), -.4, .4), smoke.track)
    eyePitch = mix(eyePitch, clamp(Math.atan2(target.y, Math.hypot(target.x, target.z)), -.39, .25), smoke.track)
  }
  if (smoke?.eyesUp) {
    eyeYaw += .11 * smoke.eyesUp
    eyePitch += .21 * smoke.eyesUp
  }
  const phone = phonePose(device, limbs[w.callSide > 0 ? 1 : 0].wrist, p.scale)
  // The loose hem trails the weight transfer by part of a step.
  const hemQ = pelvisQ.clone().slerp(chestQ, p.tucked ? 0.08 : 0.32)
  if (!p.tucked) {
    const swing = wave - p.lag
    hemQ.multiply(
      rot(0.041 * sin(swing) * energy, 0.014 * cos(2 * swing) * drive, 0.025 * cos(swing) * drive),
    )
  }
  return {
    time: t,
    smokerTime: w.smokerTime,
    smoke,
    balls: act?.balls.map(b => b.applyQuaternion(facing).add(pos)),
    face,
    eyeYaw,
    eyePitch,
    handsetFocus: Math.max(read, pickup),
    reading: read,
    swing: wave,
    energy,
    phone,
    pos,
    yaw,
    pelvis,
    pelvisQ,
    hemQ,
    spine,
    chest,
    chestQ,
    neck,
    neckQ,
    head,
    headQ,
    limbs,
  }
}
export type Pose = ReturnType<typeof basePose>
