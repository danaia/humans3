import assert from 'node:assert/strict'
import { Attention } from '../src/attention.ts'
import { closePass, population } from '../src/crowd.ts'
import { pose } from '../src/walk.ts'

const dt = 1 / 120
const walker = population(1)[0]
walker.automatic = false
for (let i = 0; i < 210; i++) walker.tick(dt, [])
// The route is still straight. The walker should already see the turn.
assert.ok(walker.center.pos.x < 3.5 && Math.abs(walker.center.yaw - Math.PI / 2) < 0.05)
assert.ok(walker.attention.turn > 0.1 && walker.gaze > walker.attention.headYaw)
assert.ok(walker.attention.headYaw > 0.07 && pose(walker).face.lift > 0.01)

function reaction(temperament, patience) {
  const a = new Attention({ ...walker.p, temperament, patience })
  a.notice(0, 0, 7, 1, 0.55, 0.1, 0.9)
  for (let i = 0; i < 10; i++) a.tick(dt)
  assert.ok(a.yaw > 0.4 && a.headYaw < 0.13, 'Eyes should lead the head')
  const lead = a.yaw - a.headYaw
  for (let i = 0; i < 50; i++) a.tick(dt)
  assert.ok(a.headYaw > 0.25 && a.yaw - a.headYaw < lead, 'Eyes should recenter')
  const { press } = a.face(0.5, 0, 0, 0)
  a.notice(0.5, 0, -1, 0, 0, 0, 0)
  for (let i = 0; i < 60; i++) a.tick(dt)
  const { smile } = a.face(1, 0, 0, 0)
  return { press, smile }
}
const relaxed = reaction('Easygoing', 0.9)
const hurried = reaction('In a hurry', 0.1)
assert.ok(relaxed.smile > hurried.smile && hurried.press > relaxed.press)

// Idle thoughts vary in time and replay exactly, including after a pause.
const idle = new Attention(walker.p)
const replay = new Attention(walker.p)
const smiles = Array.from({ length: 120 }, (_, i) => {
  const face = idle.face(i / 4, 0, 0, 0)
  assert.deepEqual(face, replay.face(i / 4, 0, 0, 0))
  return face.smile
})
assert.ok(Math.max(...smiles) - Math.min(...smiles) > 0.07)

// A real pair should notice each other at a distance, then release the
// fixation when the other walker passes out of view.
const crowd = population(1)
for (const w of crowd) w.automatic = false
const a = closePass(crowd, -1)
const b = a.peer
function advance(frames) {
  for (let i = 0; i < frames; i++) {
    const before = a.attention.headYaw
    for (const w of crowd) w.tick(dt, crowd)
    assert.ok(Math.abs(a.attention.headYaw - before) < 1.63 * dt)
  }
}
advance(192)
assert.ok(a.center.pos.distanceTo(b.center.pos) > 2)
assert.equal(a.attention.watching, b.id)
assert.equal(b.attention.watching, a.id)
const alert = pose(a).face
assert.ok(alert.lift > 0.2)
advance(156)
const passing = pose(a).face
assert.ok(passing.lift < alert.lift && passing.press > alert.press)
advance(100)
assert.notEqual(a.attention.watching, b.id)
assert.notEqual(b.attention.watching, a.id)
console.log({ turn: walker.attention.turn, browLift: alert.lift, lipPress: passing.press })
