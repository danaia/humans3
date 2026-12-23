import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { population } from '../src/crowd.ts'
import { pose } from '../src/walk.ts'
import { makePerson } from '../src/person.ts'

const crowd = population(1)
const kids = crowd.filter(w => w.p.age)
const nico = crowd.find(w => w.p.juggler)
assert.deepEqual(kids.map(w => w.p.age), [9, 4])
assert(kids[0].p.height > kids[1].p.height + .25)
assert(kids[0].p.headScale / kids[0].p.height < kids[1].p.headScale / kids[1].p.height)
const dt = 1 / 120
const reactions = []
for (const w of kids) {
  const { p } = w
  assert(w.station && !w.reader && w.show === nico.routine)
  const initial = pose(w)
  const person = makePerson(p)
  const mesh = person.mesh, point = new Vector3()
  const positions = mesh.geometry.attributes.position
  const sit = p.age === 9 ? 4 : 6.04
  const seated = sit + (p.age === 9 ? 1.78 : 1.5)
  const predictions = [], contacts = [], travel = [0, 0]
  let last = initial, arrival, start, glanced = false, palmsTogether = false, steps = 0
  for (let i = 1; i <= 13 / dt; i++) {
    const forecast = new Vector3()
    w.predict(1, forecast)
    predictions.push(forecast)
    w.tick(dt, [])
    const a = pose(w)
    assert(!a.phone)
    if (i >= 120) assert(predictions[i - 120].distanceTo(a.pos) < 1e-6)
    if (w.speed) {
      start ??= w.time
      assert.equal(w.status, 'Walking over')
      assert(!arrival && w.time < sit)
    } else if (start) {
      arrival ??= a
      assert(a.pos.distanceTo(initial.pos) > 1.3)
    }
    assert(a.limbs.some(l => l.foot.planted))
    assert(a.head.distanceTo(last.head) < 1.3 * dt)
    for (const [j, { hip, knee, foot, elbow, shoulder, wrist }] of a.limbs.entries()) {
      if (!foot.planted && last.limbs[j].foot.planted) steps++
      if (!w.speed) {
        const planted = (arrival ?? initial).limbs[j].foot
        assert(foot.planted && foot.contact.distanceTo(planted.contact) < 1e-6)
      }
      for (const [start, end, length] of [[hip, knee, p.thigh], [knee, foot.ankle, p.shin],
        [shoulder, elbow, p.arm], [elbow, wrist, p.forearm]])
        assert(Math.abs(start.distanceTo(end) - length) < 1e-5)
      assert(last.limbs[j].wrist.distanceTo(wrist) < 1.5 * dt)
      if (w.time > seated) {
        assert(knee.y > hip.y)
        if (w.status === 'Seated') assert(wrist.distanceTo(knee) < .14 * p.scale)
      }
    }
    if (w.time <= sit) {
      if (!w.speed) assert.equal(w.status, 'Watching')
      assert(Math.abs(a.pelvis.y - initial.pelvis.y) < .08)
    } else if (w.time < seated) assert.equal(w.status, 'Sitting down')
    else {
      assert(['Applauding', 'Seated'].includes(w.status))
      const [right, left] = a.limbs
      if (w.status === 'Applauding') {
        for (const [j, limb] of a.limbs.entries()) {
          travel[j] += limb.wrist.distanceTo(last.limbs[j].wrist)
        }
      }
      const gap = left.wrist.distanceTo(right.wrist) / p.scale
      assert(gap > .04)
      if (gap < .05 && !palmsTogether) {
        assert.equal(w.status, 'Applauding')
        assert(a.face.smile > .75)
        assert(left.handQ.angleTo(right.handQ) < .01)
        contacts.push(w.time)
        palmsTogether = true
      }
      if (gap > .24) palmsTogether = false
      const view = new Vector3(0, 0, 1).applyQuaternion(a.headQ)
      const toShow = nico.center.pos.sub(a.head)
      toShow.y += 1.8
      if (p.age === 4 && w.time > 8.4 && w.time < 9.15) {
        if (view.dot(toShow.normalize()) < .7) glanced = true
      } else assert(view.dot(toShow.normalize()) > .93)
    }
    // Check the deformed seat against the pavement, independently of
    // the pelvis height. Different trouser cuts have different depths.
    if (i % 60 === 0 && w.time > seated) {
      person.update(a)
      mesh.updateMatrixWorld()
      let gap = Infinity
      for (let j = 0; j < positions.count; j++) {
        mesh.applyBoneTransform(j, point.fromBufferAttribute(positions, j))
        if (point.distanceTo(a.pelvis) < .24 * p.scale) gap = Math.min(gap, point.y)
      }
      assert(Math.abs(gap) < .003, 'Seat drifted off the ground')
    }
    last = a
  }
  assert.equal(w.status, 'Seated')
  assert.equal(steps, p.age === 9 ? 5 : 7)
  assert.equal(contacts.length, p.age === 9 ? 6 : 8)
  if (p.age === 4) {
    assert(glanced)
    assert(contacts[4] - contacts[3] > .5)
  } else {
    assert(travel[0] > 1.18 * travel[1], 'Mia should lead with the right hand')
    const intervals = contacts.slice(1).map((t, i) => t - contacts[i])
    assert(Math.max(...intervals) - Math.min(...intervals) > .1, 'Clap rhythm should vary')
  }
  reactions.push({ start, contacts, seat: last.pelvis })
  person.dispose()
}
const [mia, leo] = reactions
assert(mia.start + 1 < leo.start)
assert(leo.contacts[0] > mia.contacts[0] + .5 && leo.contacts[0] < mia.contacts.at(-1))
const apart = mia.seat.distanceTo(leo.seat)
assert(apart > .45 && apart < .67)
console.log('Mia leads the walk and applause. Leo sits beside her and copies the claps.')
