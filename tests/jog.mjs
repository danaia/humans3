import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { population, Walker } from '../src/crowd.ts'
import { identity } from '../src/identity.ts'
import { jogCourse } from '../src/jog.ts'
import { horizon, interval } from '../src/traffic.ts'
import { pose, ball, heel, toe, sole } from '../src/walk.ts'

const dt = 1 / 120
const range = values => Math.max(...values) - Math.min(...values)
function withRunner() {
  const crowd = population(1)
  const kai = crowd.find(w => w.p.kai)
  assert(!kai.p.runner && kai.p.cadence >= 125 && kai.p.style === 4)
  const runner = identity(169139, kai.p.face, kai.p.style, kai.p.outfit, true)
  runner.seed = kai.p.seed
  crowd[kai.id] = new Walker(runner, kai.id, 0, 0, ['x', 1, -5.55, -1.87])
  return crowd
}

const brisk = population(1).find(w => w.p.kai)
for (let i = 0; i < 20 / dt; i++) {
  brisk.tick(dt, [])
  assert.equal(brisk.diagonal, undefined)
  assert.equal(brisk.crossingLane, undefined)
  assert(Math.abs(brisk.next.off - brisk.lane) < .35, 'Kai should stay in his lane on an open route')
  assert(pose(brisk).limbs.some(limb => limb.foot.planted), 'Kai should keep a foot on the ground')
}

// Compare the same arm at the same point in many steps, away from
// other pedestrians. Randomness should change the gesture, not the feet.
const solo = withRunner().find(w => w.p.runner)
const p = solo.p
const heights = [[], []], curls = [[], []]
let slip = 0, flight = 0, minY = Infinity, peakHand = 0, peakKnee = 0
let last = pose(solo)
for (let frame = 0; frame < 24 / dt; frame++) {
  const trip = solo.trips, count = solo.count
  solo.tick(dt, [])
  const a = pose(solo)
  if (trip !== solo.trips) {
    assert.equal(solo.opacity, 0)
    last = a
    continue
  }
  if (!a.limbs.some(l => l.foot.planted)) flight += dt
  for (const [i, l] of a.limbs.entries()) {
    const { foot, knee, hip, shoulder, elbow, wrist } = l
    const before = last.limbs[i]
    for (const [a, b, length] of [[hip, knee, p.thigh], [knee, foot.ankle, p.shin],
      [shoulder, elbow, p.arm], [elbow, wrist, p.forearm]])
      assert(Math.abs(a.distanceTo(b) - length) < 1e-5)
    const rear = new Vector3(0, -sole, heel).multiplyScalar(p.foot).applyQuaternion(foot.q).add(foot.ankle)
    const tip = new Vector3(0, 0, (toe - ball) * p.foot).applyQuaternion(foot.toeQ).add(foot.joint)
    minY = Math.min(minY, rear.y, tip.y, foot.joint.y)
    if (foot.planted && before.foot.planted && foot.pivot === before.foot.pivot)
      slip = Math.max(slip, foot.contact.distanceTo(before.foot.contact))
    peakHand = Math.max(peakHand, wrist.distanceTo(before.wrist) / dt)
    peakKnee = Math.max(peakKnee, knee.distanceTo(before.knee) / dt)
    if (solo.count !== count && solo.now.side === (i ? -1 : 1)) {
      heights[i].push(wrist.y - shoulder.y)
      curls[i].push(l.curl)
      assert(wrist.y > a.limbs[1 - i].wrist.y, 'Opposite arm should lead at landing')
    }
  }
  last = a
}
assert(flight / 24 > .15 && flight / 24 < .25, 'Keep the short flight of an easy jog')
assert(slip < 1e-5 && minY > -1e-5)
assert(peakHand < 5 && peakKnee < 6.5, 'Discontinuous limb motion')
assert(heights.every(a => range(a) > .05) && curls.every(a => range(a) > .18))
assert.deepEqual(pose(solo).limbs, last.limbs, 'Repainting a paused frame must not change the arms')

const crowd = withRunner(), runner = crowd.find(w => w.p.runner)
const crossing = crowd[0]
const open = jogCourse(runner, [], runner.lane)
for (const [i, point] of crossing.forecast.path.entries()) {
  const t = i * interval
  point.set(runner.now.d + 3.5, 0, runner.now.off + .9 + (t - (horizon - .05)) * 2.75)
}
const approaching = jogCourse(runner, [crossing], runner.lane)
assert(approaching.pace < open.pace, 'Anticipate the crossing near the end of the two-second forecast')

const crossings = new Set()
let bank = 0, tuck = 0, margin = Infinity, slow = 0, maxWait = 0
// The opening traffic can divert the runner. Measure the longest
// continuous crossing, excluding lateral shifts during an invisible reset.
let trip = runner.trips, start = runner.offset, widest = 0
for (let i = 0; i < 34 / dt; i++) {
  for (const w of crowd) w.tick(dt, crowd)
  if (runner.trips !== trip) {
    trip = runner.trips
    start = runner.offset
  }
  widest = Math.max(widest, Math.abs(runner.offset - start))
  crossings.add(runner.lane)
  bank = Math.max(bank, Math.abs(runner.bank))
  tuck = Math.max(tuck, ...runner.armTuck)
  slow = runner.speed < .2 ? slow + dt : 0
  maxWait = Math.max(maxWait, slow)
  const pos = runner.center.pos
  for (const o of crowd) if (o !== runner)
    margin = Math.min(margin, pos.distanceTo(o.center.pos) - runner.clearance - o.clearance)
}
assert(widest > 3 && crossings.size >= 3, 'Missing diagonal routes')
assert(margin > 0 && maxWait < 1.5 && bank > .06 && tuck > .18)
assert(!runner.action && !runner.peer && !runner.pocket && !runner.leftPocket)
console.log({ flight, slip, minY, peakHand, peakKnee, armRange: heights.map(range), margin, maxWait })
