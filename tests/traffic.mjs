import assert from 'node:assert/strict'
import { identity } from '../src/identity.ts'
import { Walker, population } from '../src/crowd.ts'
import { forecastTraffic } from '../src/traffic.ts'
import { pose } from '../src/walk.ts'

const dt = 1 / 120
function encounter(route, seed = 1001) {
  const a = new Walker(identity(seed, 1, 2), 0, 0, 0, ['x', 1, -2.25, 0])
  const b = new Walker(identity(1002, 2, 2), 1, 0, 0, route)
  a.automatic = b.automatic = false
  return [a, b]
}

// A crossing about 1.5 seconds out has a single yielding walker. Computing
// the snapshot in reverse order must give both people the same instructions.
const crossing = encounter(['z', 1, -2.4, 0])
const [a, b] = crossing
forecastTraffic(crossing, 0)
assert(a.forecast.eta > 1 && a.forecast.eta < 2)
assert.equal(a.forecast.eta, b.forecast.eta)
assert(a.forecast.pace < .8 && b.forecast.pace === 1)
assert.equal(a.forecast.focus, b.id)
assert.equal(b.forecast.focus, a.id)
const plan = () => crossing.map(w => {
  const { pace, offset, eta, interest, left, right } = w.forecast
  return [pace, offset, eta, interest, left, right]
})
const initial = plan()
forecastTraffic([b, a], 0)
assert.deepEqual(plan(), initial)

// The next committed quarter second must match the actual planted step.
const committed = a.forecast.path[1].clone()
const buffer = a.forecast.path[1]
let closest = Infinity, arm = 0, turn = 0, gaze = 0, lean = 0
for (let i = 1; i <= 5 / dt; i++) {
  for (const w of crossing) w.tick(dt, crossing)
  if (i === 30) assert(committed.distanceTo(a.center.pos) < 1e-6)
  closest = Math.min(closest, a.center.pos.distanceTo(b.center.pos))
  if (i <= .75 / dt) {
    arm = Math.max(arm, ...a.armTuck)
    turn = Math.max(turn, Math.abs(a.caution))
    gaze = Math.max(gaze, Math.abs(a.attention.headYaw))
    lean = Math.max(lean, Math.abs(a.brace))
  }
}
assert.equal(a.forecast.path[1], buffer)
assert(closest > a.clearance + b.clearance)
assert(arm > .14 && turn > .08 && gaze > .07 && lean > .12, 'Missing early upper-body response')
assert(Math.abs(a.brace) < .01 && Math.abs(a.caution) < .01, 'Lingering avoidance')
assert(a.center.pos.x > 1 && b.center.pos.z > 1)

// Oncoming traffic should open a gap on opposite sides. Walkers moving
// apart or on parallel lanes should remain free to follow their route.
const opposing = encounter(['x', -1, 2.3, .31])
forecastTraffic(opposing, 0)
assert(opposing[0].forecast.offset < 0 && opposing[1].forecast.offset > 0)
let separation = Infinity, peakBoost = 0
for (let i = 0; i < 4 / dt; i++) {
  for (const w of opposing) w.tick(dt, opposing)
  peakBoost = Math.max(peakBoost, ...opposing.map(w => w.passBoost))
  const [one, two] = opposing.map(pose)
  separation = Math.min(separation, one.pos.distanceTo(two.pos))
  assert(one.head.distanceTo(two.head) > .5)
  assert(opposing.every(w => w.speed > .15))
}
assert(separation > .8)
assert(peakBoost > .1 && opposing.every(w => w.passBoost === 0), 'Quicken briefly through the open pass')

// Two people meet and pause facing each other. A third person should
// start a wide arc before reaching the pair and pass outside both of them.
const group = [
  new Walker(identity(1001, 1, 2), 0, 0, 0, ['x', 1, -3.6, 0]),
  new Walker(identity(1002, 2, 2), 1, 0, 0, ['z', 1, -1.45, 0]),
  new Walker(identity(1003, 3, 2), 2, 0, 0, ['z', -1, 1.45, 0]),
]
for (const w of group) w.automatic = false
const [passer, left, right] = group
left.request('look')
right.request('look')
let early = false, outside = false
for (let i = 0; i < 6 / dt; i++) {
  for (const w of group) w.tick(dt, group)
  const { x, z } = passer.center.pos
  if (x < -2 && passer.status === 'Moving around crowd') early = true
  if (Math.abs(x) < .2 && Math.abs(z) > 1.3) outside = true
  assert(passer.speed > .15)
  for (const other of [left, right])
    assert(passer.center.pos.distanceTo(other.center.pos) > passer.clearance + other.clearance)
}
assert(early && outside && passer.center.pos.x > 1, 'Anticipate the closing gap and go around the pair')

for (const route of [['x', 1, -2.3, 1.5], ['x', -1, -3.1, 0]]) {
  const free = encounter(route)
  forecastTraffic(free, 0)
  assert(free.every(w => w.forecast.focus === -1 && w.forecast.pace === 1 && !w.forecast.offset))
}

// A person slowing to pick something up changes the follower's prediction
// even before the first braking step lands. The leader ignores the follower.
const queue = encounter(['x', 1, .38, 0])
forecastTraffic(queue, 0)
assert.equal(queue[0].forecast.focus, -1)
queue[1].request('pickup')
forecastTraffic(queue, 0)
assert.equal(queue[0].forecast.focus, queue[1].id)
assert(queue[0].forecast.pace < 1 && queue[1].forecast.pace === 1)
console.log({ crossing: closest, oncoming: separation, initialETA: initial[0][2] })

// A held-up walker can choose to quicken their steps as a lane opens.
// Keep the actual prints fixed and return to the unmodified gait controls.
function overtake(seed, interrupt = false) {
  const group = encounter(['x', 1, .38, 0], seed)
  const [walker, obstacle] = group
  obstacle.request('pickup')
  const { cadence, step } = walker.p
  const profile = []
  let previous = pose(walker)
  let lowest = Infinity, start = Infinity
  for (let i = 0; i < 8 / dt; i++) {
    const count = walker.count
    for (const w of group) w.tick(dt, group)
    const frame = pose(walker)
    assert(frame.pos.distanceTo(obstacle.center.pos) > walker.clearance + obstacle.clearance)
    for (const [j, { foot }] of frame.limbs.entries()) {
      const old = previous.limbs[j].foot
      if (old.planted && foot.planted && foot.pivot === old.pivot)
        assert(foot.contact.distanceTo(old.contact) < .001)
    }
    previous = frame
    if (count === walker.count) continue
    lowest = Math.min(lowest, walker.speed)
    assert.equal(obstacle.passBoost, 0)
    if (walker.passBoost > 0) {
      if (!profile.length) {
        assert(lowest < .8 && walker.avoiding === obstacle)
        start = walker.time
      }
      profile.push(walker.passBoost)
      if (interrupt && profile.length === 2) walker.request('look')
    }
  }
  assert.equal(walker.p.cadence, cadence)
  assert.equal(walker.p.step, step)
  assert.equal(walker.passBoost, 0)
  assert(walker.effort < .001)
  return { profile, start, lowest }
}
const quick = overtake(1001)
assert.deepEqual(overtake(1001), quick)
const gain = quick.profile
assert.equal(gain.length, 5)
assert(gain[0] < gain[1] && gain[1] < gain[2] && gain[2] > gain[3] && gain[3] > gain[4])
assert(gain[0] < .05 && gain[4] < .05 && gain[2] > .15 && gain[2] < .31)
assert.equal(overtake(1001, true).profile.length, 2, 'Stopping must cancel a burst')
const steady = overtake(1005)
assert(steady.lowest < .8 && steady.profile.length === 0, 'Some walkers should keep their usual cadence')

// Follow the distant pedestrians through the old shop-corner boundary,
// all the way across the plaza and out along the opposite stretch.
const block = population(1)
const arrivals = block.filter(w => w.axis === 'z' && w.center.pos.z * w.dir < -9)
for (const dir of [-1, 1]) assert(arrivals.some(w => w.dir === dir))
const through = new Set()
const turnStarts = new Map()
const crossingsInProgress = new Map()
const diagonalCrossings = new Set()
assert(block.every(w => w.crossingLane === undefined), 'Start with straight routes')
let plannedCrossings = 0
let turns = 0, crowdedTurns = 0, diagonalWalks = 0, fullLaneChanges = 0
for (let i = 0; i < 80 * 60; i++) {
  for (const w of block) {
    const previous = w.diagonal
    const trip = w.trips
    w.tick(1 / 60, block)
    if (trip !== w.trips && w.crossingLane !== undefined) {
      plannedCrossings++
      assert(block.every(other => other === w || other.crossingLane === undefined),
        'Only one pedestrian should plan a diagonal crossing at a time')
    }
    if (previous !== w.diagonal) {
      turnStarts.delete(w)
      if (w.diagonal) {
        assert(!w.action && !w.callSide && !w.companion && !w.p.runner && !w.p.rollator)
        turns++
        const neighbors = block.filter(o => o !== w && !o.station && w.gap(o) >= -1 &&
          o.now.pos.distanceTo(w.now.pos) < 2.85)
        if (neighbors.length >= 2) crowdedTurns++
        turnStarts.set(w, { off: w.now.off, d: w.now.d })
      }
    }
    if (!w.crossingLane || w.now.d < -5.5) crossingsInProgress.delete(w)
    else if (!crossingsInProgress.has(w)) crossingsInProgress.set(w, { d: w.now.d, off: w.now.off })
    const crossingStart = crossingsInProgress.get(w)
    if (crossingStart && w.status === 'Crossing diagonally' && w.now.d - crossingStart.d > 7 &&
      Math.abs(w.now.off - crossingStart.off) > 1.4) diagonalCrossings.add(w.id)
    const start = turnStarts.get(w)
    if (!start) continue
    const displacement = Math.abs(w.now.off - start.off)
    if (!start.counted && displacement > .4 && w.now.d - start.d > .6) {
      diagonalWalks++
      start.counted = true
    }
    if (w.axis === 'x' && displacement > 1.25 && w.now.d - start.d > 2) {
      fullLaneChanges++
      turnStarts.delete(w)
    }
  }
  for (const w of arrivals) {
    const { x, z } = w.center.pos
    if (Math.abs(z) < 33) assert.equal(w.opacity, 1)
    if (Math.abs(z) > 9) {
      assert(Math.abs(x) > 4.75 + .16 + w.clearance)
      assert(Math.abs(x) + w.clearance < 7.5 - .14)
    }
    if (z * w.dir > 10 && !w.trips) through.add(w.id)
  }
}
assert.equal(through.size, arrivals.length)
assert(plannedCrossings <= 4, 'Diagonal crossings should be rare in the opening 80 seconds')
assert(diagonalCrossings.size > 0, 'A diagonal route should continue across the street')
assert(turns > 5 && crowdedTurns > turns / 2, 'Turns should be more common around groups')
assert(diagonalWalks > turns / 2, 'Walkers should make forward and lateral progress during a turn')
assert(fullLaneChanges >= 3, 'The crosswalk should show sustained diagonal routes across lanes')

// This cast used to form a nearly stationary pack for 28 seconds.
const congested = population(5)
const waits = new Float64Array(congested.length)
let longestJam = 0, closestInJam = Infinity, usedOpening = false
for (let frame = 0; frame < 60 * 60; frame++) {
  for (const w of congested) w.tick(1 / 60, congested)
  for (const w of congested) {
    const walking = !w.station && !w.action && w.opacity > .95
    waits[w.id] = walking && w.speed < .18 ? waits[w.id] + 1 / 60 : 0
    longestJam = Math.max(longestJam, waits[w.id])
    usedOpening ||= w.status === 'Moving around crowd'
    if (!walking || frame % 8) continue
    const position = w.center.pos
    for (const other of congested) {
      if (other.id <= w.id || other.station || other.opacity <= .95) continue
      closestInJam = Math.min(closestInJam, position.distanceTo(other.center.pos))
    }
  }
}
assert(usedOpening && longestJam < 6, 'Walkers should find a way out of the congested opening')
assert(closestInJam > .65, 'Escaping a queue should preserve personal space')
