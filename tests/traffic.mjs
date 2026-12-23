import assert from 'node:assert/strict'
import { identity } from '../src/identity.ts'
import { Walker } from '../src/crowd.ts'
import { forecastTraffic } from '../src/traffic.ts'
import { pose } from '../src/walk.ts'

const dt = 1 / 120
function encounter(route) {
  const a = new Walker(identity(1001, 1, 2), 0, 0, 0, ['x', 1, -2.25, 0])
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
let separation = Infinity
for (let i = 0; i < 4 / dt; i++) {
  for (const w of opposing) w.tick(dt, opposing)
  const [one, two] = opposing.map(pose)
  separation = Math.min(separation, one.pos.distanceTo(two.pos))
  assert(one.head.distanceTo(two.head) > .5)
  assert(opposing.every(w => w.speed > .15))
}
assert(separation > .8)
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
