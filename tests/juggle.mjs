import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { population } from '../src/crowd.ts'
import { pose, sides } from '../src/walk.ts'
import { ballRadius, phraseTime, tricks } from '../src/juggle.ts'

const dt = 1 / 120
const crowd = population(1)
const w = crowd.find(a => a.p.juggler)
assert.equal(crowd.filter(a => a.reader).length, 3)
assert(w.station && !w.reader && !w.canStop)
const initial = pose(w)
const catches = [0, 0, 0], lastSide = [0, 0, 0]
let previous, before, minGap = Infinity, peaks = 0
let peakWrist = 0, peakGripError = 0, paired = 0, clap = 0, shortPass = 0
const order = walker => Array.from({ length: tricks.length * 3 }, (_, i) =>
  walker.routine.name((i + .5) * phraseTime))
const set = order(w)
assert.deepEqual(set, order(population(1).find(a => a.p.juggler)))
assert.notDeepEqual(set, order(population(2).find(a => a.p.juggler)))
for (let i = 0; i < set.length; i += tricks.length)
  assert.deepEqual(new Set(set.slice(i, i + tricks.length)), new Set(tricks))
assert(set.every((name, i) => i === 0 || name !== set[i - 1]))

// A new trick may change future throws, never the trajectory already in flight.
for (let i = 1; i < set.length; i++) {
  const edge = i * phraseTime
  const a = w.routine.sample(edge - 1e-6), b = w.routine.sample(edge + 1e-6)
  for (const [j, ball] of a.balls.entries()) assert(ball.distanceTo(b.balls[j]) < .000011)
  for (const [j, arm] of a.arms.entries()) assert(arm.center.distanceTo(b.arms[j].center) < .000006)
}
const thrown = [0, 0, 0]

// Identify the held ball by the rendered palm transform, independently
// of the cascade scheduler. Track each colour over several full loops.
function sample() {
  const body = pose(w)
  const balls = body.balls
  assert.equal(balls.length, 3)
  assert(!body.phone && !w.speed)
  const held = [0, 0, 0]
  const targets = w.routine.sample(w.time).arms
  for (const [i, arm] of body.limbs.entries()) {
    const { foot, shoulder, elbow, wrist, handQ } = arm
    assert(foot.planted && foot.contact.distanceTo(initial.limbs[i].foot.contact) < 1e-6)
    assert(Math.abs(shoulder.distanceTo(elbow) - w.p.arm) < 1e-5)
    assert(Math.abs(elbow.distanceTo(wrist) - w.p.forearm) < 1e-5)
    if (previous) peakWrist = Math.max(peakWrist, wrist.distanceTo(previous.body.limbs[i].wrist) / dt)
    const palm = new Vector3(-sides[i] * .057, -.073, 0).multiplyScalar(w.p.scale * 1.04)
      .applyQuaternion(handQ).add(wrist)
    const target = targets[i].center.applyAxisAngle(new Vector3(0, 1, 0), body.yaw).add(body.pos)
    peakGripError = Math.max(peakGripError, target.distanceTo(palm))
    for (const [j, ball] of balls.entries()) {
      const error = palm.distanceTo(ball)
      if (error < .001) held[j] = sides[i]
    }
  }
  if (held.filter(Boolean).length === 2 && w.status === 'Columns') paired++
  if (body.limbs[0].wrist.distanceTo(body.limbs[1].wrist) < .07) {
    assert.equal(w.status, 'Three-ball flash')
    assert(!held.some(Boolean) && balls.every(b => b.y > body.head.y))
    clap++
  }
  for (const [j, ball] of balls.entries()) {
    minGap = Math.min(minGap, ball.distanceTo(balls[(j + 1) % 3]) - 2 * ballRadius)
    assert(ball.distanceTo(body.head) > .24 && ball.y > 1 && ball.y < 2.5)
    if (held[j] && !previous?.held[j]) {
      if (lastSide[j] && w.status !== 'Columns' && w.status !== 'Box')
        assert.equal(held[j], -lastSide[j])
      if (w.status === 'Box' && thrown[j] && w.time - thrown[j] < .27) shortPass++
      lastSide[j] = held[j]
      catches[j]++
    }
    if (!held[j] && previous?.held[j]) thrown[j] = w.time
    if (!before) continue
    const mid = previous.body.balls[j], start = before.body.balls[j]
    assert(ball.distanceTo(mid) / dt < 4.95, 'Ball teleported')
    if (!held[j] && !previous.held[j] && !before.held[j]) {
      const acceleration = ball.clone().add(start).addScaledVector(mid, -2).divideScalar(dt ** 2)
      assert(acceleration.distanceTo(new Vector3(0, -9.81, 0)) < 1e-6)
      if (mid.y >= ball.y && mid.y > start.y) peaks++
    }
  }
  return { body, held }
}
for (let i = 0; i < 2 * tricks.length * phraseTime / dt; i++) {
  const current = sample()
  before = previous
  previous = current
  w.tick(dt, [])
}
assert(catches.every(n => n >= 47) && peaks >= 144)
assert(paired > 100 && clap >= 4 && shortPass >= 8)
assert(peakWrist < 3.6 && peakGripError < .001 && minGap > .03)
assert.deepEqual(pose(w).balls, pose(w).balls, 'Paused balls drifted')
console.log({ catches, peaks, peakWrist, peakGripError, minGap })
