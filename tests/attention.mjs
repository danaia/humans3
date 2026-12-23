import assert from 'node:assert/strict'
import { Attention } from '../src/attention.ts'
import { closePass, population } from '../src/crowd.ts'
import { pose } from '../src/walk.ts'

const dt = 1 / 120
const walker = population(1)[0]
walker.automatic = false
for (let i = 0; i < 210; i++) walker.tick(dt, [])
// The old loop made people turn even on an empty crossing. Look ahead
// along the straight path until a real lane change calls for a glance.
assert.ok(Math.abs(walker.now.yaw - walker.now.steer - Math.PI / 2) < 0.001)
assert.ok(Math.abs(walker.attention.turn) < 0.05)

function reaction(temperament, patience) {
  const a = new Attention({ ...walker.p, temperament, patience })
  a.notice(0, 0, 7, 1, 0.55, 0.1, 0.9)
  for (let i = 0; i < 10; i++) a.tick(dt)
  assert.ok(a.yaw > 0.4 && a.headYaw < 0.13, 'Eyes should lead the head')
  assert.ok(a.neckYaw > 0 && a.neckYaw < a.headYaw, 'Neck should follow the skull')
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

// On a clear path a walker occasionally checks the pavement or looks
// across the street, then lets the neck and head return to neutral.
const casual = new Attention(walker.p)
const repeated = new Attention(walker.p)
let down = 0, aside = 0, tilt = 0, centered = 0
for (let i = 0; i < 30 / dt; i++) {
  for (const a of [casual, repeated]) {
    if (i % 10 === 0) a.notice(i * dt, 0, -1, 0, 0, 0, 0)
    const last = a.headDown
    a.tick(dt)
    assert.ok(Math.abs(a.headDown - last) < 1.7 * dt, 'Abrupt downward glance')
  }
  assert.equal(casual.headYaw, repeated.headYaw)
  assert.equal(casual.neckDown, repeated.neckDown)
  down = Math.max(down, casual.headDown)
  aside = Math.max(aside, Math.abs(casual.headYaw))
  tilt = Math.max(tilt, Math.abs(casual.tilt))
  if (Math.hypot(casual.headYaw, casual.headDown) < .03) centered += dt
}
assert.ok(down > .32 && down < .43 && aside > .3 && aside < .59)
assert.ok(tilt > .015 && centered > 8, 'Missing lateral tilt or quiet intervals')

const pavementHabit = new Attention(population(1)[3].p)
let downFrames = 0, left = 0, right = 0
for (let i = 0; i < 60 / dt; i++) {
  if (i % 10 === 0) pavementHabit.notice(i * dt, 0, -1, 0, 0, 0, 0)
  pavementHabit.tick(dt)
  if (pavementHabit.headDown > .22) downFrames++
  left = Math.min(left, pavementHabit.headYaw)
  right = Math.max(right, pavementHabit.headYaw)
}
const downShare = downFrames * dt / 60
assert.ok(downShare > .75 && downShare < .85, 'Pavement-focused gaze should occupy about 80% of a clear walk')
assert.ok(left < -.25 && right > .25, 'Pavement-focused walkers should still check both sides')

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
  yielding = street[2]
const alone = population(1)[1]
let previous = street.map(pose)
let peakRise = 0, ledTurn = false, recovered = false
const pavement = new Set(), surroundings = new Set()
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
    if (!w.station && !w.action && w.speed > .45 && w.attention.greeting === -1 &&
        w.attention.pressure < .14 && Math.abs(w.attention.turn) < .15) {
      if (w.attention.headDown > .25) pavement.add(w.id)
      if (Math.abs(w.attention.headYaw) > .29 && w.attention.headDown < .15) surroundings.add(w.id)
    }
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

  // Walker 03 now yields on a shorter stride instead of stopping.
  // Keep checking the stronger reaction when traffic actually forces a stop.
  const frame = frames[yielding.id]
  if (n === 139) assert.ok(yielding.speed > .15 && yielding.speed < .9 && yielding.momentum > .3)
  if (n === 180) {
    assert.equal(yielding.status, 'Walking')
    assert.ok(frame.face.knit > .5 && frame.face.press > .5 && frame.face.smile < .03)
  }
  if (n >= 420 && n <= 600 && yielding.speed > 1 && frame.face.press < .1 && frame.face.knit < .15) {
    recovered = true
  }
  if (n >= 136 && n <= 420) {
    const speed = (frame.pelvis.y - previous[yielding.id].pelvis.y) / dt
    peakRise = Math.max(peakRise, speed)
  }
  // The time and identity of the next lane change depend on who yields.
  for (const w of street) {
    const { face } = frames[w.id]
    if (w.attention.turn > .1 && w.gaze > w.attention.headYaw && w.attention.headYaw > .07 && face.lift > .01)
      ledTurn = true
  }
  previous = frames
}
assert.ok(ledTurn && recovered, 'Missing gaze lead or recovery after yielding')

// Test a full stop explicitly. An autonomous walker may now find a gap
// before the opening crowd holds them still long enough for this expression.
const held = new Attention(yielding.p)
for (let n = 0; n < 180; n++) held.tick(dt, 1)
const stoppedFace = held.face(1.5, 0, 0, 0)
assert.ok(stoppedFace.knit > .7 && stoppedFace.press > .72 && stoppedFace.smile < .03)
assert.ok([...pavement].some(id => !surroundings.has(id)) &&
  [...surroundings].some(id => !pavement.has(id)), 'Walkers should have distinct casual gaze habits')
assert.ok(peakRise < 0.6, 'Sprang up on a recovery step')
console.log({ turn: walker.attention.turn, browLift: alert.lift, lipPress: passing.press, peakRise })
