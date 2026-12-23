import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { population } from '../src/crowd.ts'
import { pose, sides } from '../src/walk.ts'
import { ballRadius } from '../src/juggle.ts'

const dt = 1 / 120
const crowd = population(1)
const w = crowd.find(a => a.p.juggler)
assert.equal(crowd.filter(a => a.reader).length, 3)
assert(w.station && !w.reader && !w.canStop)
const initial = pose(w)
const catches = [0, 0, 0], lastSide = [0, 0, 0]
let previous, before, minGap = Infinity, peaks = 0
let peakWrist = 0, peakGripError = 0, lastCatch = 0

// Identify the held ball by the rendered palm transform, independently
// of the cascade scheduler. Track each colour over several full loops.
function sample() {
  const body = pose(w)
  const balls = body.balls
  assert.equal(balls.length, 3)
  assert(!body.phone && !w.speed)
  const held = [0, 0, 0]
  let nearest = Infinity
  for (const [i, arm] of body.limbs.entries()) {
    const { foot, shoulder, elbow, wrist, handQ } = arm
    assert(foot.planted && foot.contact.distanceTo(initial.limbs[i].foot.contact) < 1e-6)
    assert(Math.abs(shoulder.distanceTo(elbow) - w.p.arm) < 1e-5)
    assert(Math.abs(elbow.distanceTo(wrist) - w.p.forearm) < 1e-5)
    if (previous) peakWrist = Math.max(peakWrist, wrist.distanceTo(previous.body.limbs[i].wrist) / dt)
    const palm = new Vector3(-sides[i] * .057, -.073, 0).multiplyScalar(w.p.scale * 1.04)
      .applyQuaternion(handQ).add(wrist)
    for (const [j, ball] of balls.entries()) {
      const error = palm.distanceTo(ball)
      nearest = Math.min(nearest, error)
      if (error < .001) held[j] = sides[i]
    }
  }
  peakGripError = Math.max(peakGripError, nearest)
  for (const [j, ball] of balls.entries()) {
    minGap = Math.min(minGap, ball.distanceTo(balls[(j + 1) % 3]) - 2 * ballRadius)
    assert(ball.distanceTo(body.head) > .24 && ball.y > 1 && ball.y < 2.16)
    if (held[j] && !previous?.held[j]) {
      if (lastSide[j]) assert.equal(held[j], -lastSide[j])
      lastSide[j] = held[j]
      catches[j]++
      if (lastCatch) assert(w.time - lastCatch > .31 && w.time - lastCatch < .42)
      lastCatch = w.time
    }
    if (!before) continue
    const mid = previous.body.balls[j], start = before.body.balls[j]
    assert(ball.distanceTo(mid) / dt < 4.1, 'Ball teleported')
    if (!held[j] && !previous.held[j] && !before.held[j]) {
      const acceleration = ball.clone().add(start).addScaledVector(mid, -2).divideScalar(dt ** 2)
      assert(acceleration.distanceTo(new Vector3(0, -9.81, 0)) < 1e-6)
      if (mid.y >= ball.y && mid.y > start.y) peaks++
    }
  }
  return { body, held }
}
for (let i = 0; i < 14 / dt; i++) {
  const current = sample()
  before = previous
  previous = current
  w.tick(dt, [])
}
assert(catches.every(n => n >= 12) && peaks >= 36)
assert(peakWrist < 2.2 && peakGripError < .001 && minGap > .07)
assert.deepEqual(pose(w).balls, pose(w).balls, 'Paused balls drifted')
console.log({ catches, peaks, peakWrist, peakGripError, minGap })
