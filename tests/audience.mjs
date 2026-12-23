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
for (const w of kids) {
  const { p } = w
  assert(w.station && !w.reader && w.show === nico.routine)
  const initial = pose(w)
  const person = makePerson(p)
  const mesh = person.mesh, point = new Vector3()
  const positions = mesh.geometry.attributes.position
  let last = initial
  for (let i = 1; i <= 10 / dt; i++) {
    w.tick(dt, [])
    const a = pose(w)
    assert(!w.speed && !a.phone)
    assert(a.head.distanceTo(last.head) < 1.3 * dt)
    for (const [j, { hip, knee, foot, elbow, shoulder, wrist }] of a.limbs.entries()) {
      assert(foot.planted && foot.contact.distanceTo(initial.limbs[j].foot.contact) < 1e-6)
      for (const [start, end, length] of [[hip, knee, p.thigh], [knee, foot.ankle, p.shin],
        [shoulder, elbow, p.arm], [elbow, wrist, p.forearm]])
        assert(Math.abs(start.distanceTo(end) - length) < 1e-5)
      assert(last.limbs[j].wrist.distanceTo(wrist) < 1.5 * dt)
      if (w.time > 6) assert(knee.y > hip.y && wrist.distanceTo(knee) < .14 * p.scale)
    }
    if (w.time <= 4) {
      assert.equal(w.status, 'Watching')
      assert(Math.abs(a.pelvis.y - initial.pelvis.y) < .012)
    } else if (w.time < 5.45) assert.equal(w.status, 'Sitting down')
    if (w.time > 6) {
      assert.equal(w.status, 'Seated')
      const view = new Vector3(0, 0, 1).applyQuaternion(a.headQ)
      const toShow = nico.center.pos.sub(a.head)
      toShow.y += 1.8
      assert(view.dot(toShow.normalize()) > .93)
    }
    // Check the deformed seat against the pavement, independently of
    // the pelvis height. Different trouser cuts have different depths.
    if (i % 60 === 0 && w.time > 6) {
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
  person.dispose()
}
console.log('Both spectators stand, sit at four seconds and watch the show')
