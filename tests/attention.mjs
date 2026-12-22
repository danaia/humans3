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

// Let the opening crowd run without directing a scenario. Compare the
// same person in an empty lane so idle thoughts cannot stand in for a smile.
const street = population(1)
const friendly = street[1],
  other = street[14],
  hurriedWalker = street[6]
const alone = population(1)[1]
let previous = street.map(pose)
let peakRise = 0
for (let n = 1; n <= 960; n++) {
  for (const w of street) w.tick(dt, street)
  alone.tick(dt, [])
  const frames = street.map(pose)
  for (const w of street) {
    const { face } = frames[w.id]
    for (const channel of ['smile', 'press', 'knit', 'lift', 'jaw']) {
      const change = Math.abs(face[channel] - previous[w.id].face[channel])
      assert.ok(change < dt * 3.2, 'Abrupt ' + channel)
    }
    if (w.station) assert.equal(w.attention.greeting, -1)
  }
  const greeting = frames[friendly.id].face
  if (n === 36) {
    assert.equal(friendly.attention.watching, other.id)
    assert.equal(other.attention.watching, friendly.id)
    assert.ok(greeting.lift > 0.25 && greeting.nod > 0.025, 'Missing brow lift and nod')
    assert.ok(greeting.smile > frames[other.id].face.smile, 'The response should follow the first smile')
  }
  if (n === 84) {
    assert.ok(greeting.smile > pose(alone).face.smile + 0.5 && frames[other.id].face.smile > 0.55)
    assert.ok(greeting.press < 0.05 && friendly.attention.frustration === 0)
  }
  if (n === 216) assert.ok(greeting.smile < 0.1, 'Lingering greeting')
  assert.equal(alone.attention.frustration, 0, 'Voluntary stops and turns should be uneventful')

  // First someone is squeezed on both sides while still at walking speed.
  // A detour then clears for another walker, and a third must fully yield.
  if (n === 552) {
    assert.ok(street[5].speed > 1 && Math.min(...street[5].tuck) > 0.7)
    assert.ok(frames[5].face.knit > 0.35 && frames[5].face.smile < 0.03)
  }
  if (n === 636) assert.ok(street[2].speed > 0 && frames[2].face.press > 0.6)
  if (n === 780) assert.ok(frames[2].face.press < 0.1 && frames[2].face.knit < 0.15)
  const frame = frames[hurriedWalker.id]
  if (n === 840) assert.ok(hurriedWalker.speed === 0 && hurriedWalker.momentum > 0.3)
  if (n === 900) {
    assert.equal(hurriedWalker.status, 'Yielding')
    assert.ok(frame.face.knit > 0.72 && frame.face.press > 0.8 && frame.face.smile < 0.03)
  }
  if (n >= 816) {
    const speed = (frame.pelvis.y - previous[hurriedWalker.id].pelvis.y) / dt
    peakRise = Math.max(peakRise, speed)
  }
  previous = frames
}
assert.ok(hurriedWalker.speed > 0 && peakRise < 0.6, 'Sprang up on a recovery step')
console.log({ turn: walker.attention.turn, browLift: alert.lift, lipPress: passing.press, peakRise })
