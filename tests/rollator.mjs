import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { population } from '../src/crowd.ts'
import { frontAxle, grip } from '../src/rollator.ts'
import { pose, sides } from '../src/walk.ts'

const dt = 1 / 120
const up = new V(0, 1, 0)
const arthur = crowd => crowd.find(w => w.p.rollator)
const mean = values => values.reduce((a, b) => a + b, 0) / values.length

function checkGrip(w, body) {
  for (const [i, l] of body.limbs.entries()) {
    const s = sides[i]
    const hand = new V(-s * .034, -.057, 0).multiplyScalar(w.p.scale * 1.04)
      .applyQuaternion(l.handQ).add(l.wrist)
    const target = new V(s * grip.x, grip.y, grip.z).applyAxisAngle(up, body.yaw).add(body.pos)
    assert(hand.distanceTo(target) < .001, 'Hand slipped off handle')
    assert(l.shoulder.distanceTo(l.wrist) < .95 * (w.p.arm + w.p.forearm), 'Elbow locked')
  }
}

// Compare successive stances on the same side so a fixed alternating
// rhythm cannot masquerade as a change of pace.
function rhythm(seed, inspect = false) {
  const w = arthur(population(seed))
  const steps = []
  let last = pose(w)
  for (let i = 0; i < 18 / dt; i++) {
    const count = w.count
    w.tick(dt, [])
    if (count !== w.count) {
      const distance = w.next.d - w.now.d
      steps.push({ side: w.now.side, duration: w.now.duration, distance, pace: distance / w.now.duration })
    }
    if (!inspect) continue
    const body = pose(w)
    checkGrip(w, body)
    assert(body.head.y < 1.52 && body.head.x > body.pelvis.x + .2)
    assert(body.limbs.some(l => l.foot.planted), 'Lost ground support')
    for (const [index, { foot }] of body.limbs.entries()) {
      const before = last.limbs[index].foot
      if (foot.planted && before.planted && foot.pivot === before.pivot)
        assert(foot.contact.distanceTo(before.contact) < 1e-5, 'Shoe slid')
    }
    last = body
  }
  return steps
}
const steps = rhythm(1, true)
assert.deepEqual(steps, rhythm(1))
assert.notDeepEqual(steps, rhythm(2))
const left = steps.filter(s => s.side > 0), right = steps.filter(s => s.side < 0)
for (const key of ['duration', 'distance'])
  assert(mean(left.map(s => s[key])) < .9 * mean(right.map(s => s[key])), 'Missing limp')
const speeds = right.map(s => s.pace)
assert(Math.max(...speeds) - Math.min(...speeds) > .12, 'No hesitation or recovery')
assert(steps.every(s => s.pace > 0 && s.pace < .65))

const crowd = population(1), w = arthur(crowd)
let nearest = Infinity
for (let i = 0; i < 45 / dt; i++) {
  const trip = w.trips
  for (const a of crowd) a.tick(dt, crowd)
  if (trip !== w.trips) assert.equal(w.opacity, 0)
  if (i % 4) continue
  const body = pose(w)
  checkGrip(w, body)
  for (const a of crowd) {
    if (a === w) continue
    const r = a.center.pos.sub(body.pos).applyAxisAngle(up, -body.yaw)
    r.z -= Math.min(frontAxle, Math.max(0, r.z))
    nearest = Math.min(nearest, r.length() - w.clearance - a.clearance)
  }
}
assert(w.trips > 0 && nearest > 0, 'Blocked route or frame overlap')
console.log('Walking frame: uneven timing, foot and hand contacts, clearance and return')
