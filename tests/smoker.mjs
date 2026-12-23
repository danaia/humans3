import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { population } from '../src/crowd.ts'
import { makePerson } from '../src/person.ts'
import { cigarette, finish, lipContact } from '../src/smoke.ts'
import { pose, rot } from '../src/walk.ts'

const w = population(1).find(w => w.p.smoker)
assert(w.station && !w.reader)
assert.equal(w.opacity, 1, 'Initial appearance should be fully visible')
const model = makePerson(w.p)
const effect = cigarette(w.p.scale, w.p.seed)
const [prop, plume] = effect.group.children
const first = pose(w)
const vertex = new Vector3()
let previous = first
const landings = [0, 0]
const stances = []
let landed, pressed = false
const mesh = model.mesh
const weights = mesh.geometry.attributes.skinIndex
const grip = []
// Finger joints must rotate about the knuckles in the hand's bind pose.
for (let j = 0; j < weights.count; j++) {
  const a = mesh.skeleton.bones[weights.getX(j)].position
  const b = mesh.skeleton.bones[weights.getY(j)].position
  if (a.x === -w.p.socket && b.x === a.x && b.y < a.y - .06 && b.y > a.y - .1) grip.push(j)
}
assert(grip.length > 0)
let pulls = 0, releasing = false, peak = 0
for (let i = 0; i <= 36 * 60; i++) {
  if (i) w.tick(1 / 60, [])
  const frame = pose(w)
  const { inhale = 0, exhale = 0, pucker = 0 } = frame.smoke ?? {}
  effect.update(frame)
  const t = frame.smokerTime
  const forward = new Vector3(0, 0, 1).applyQuaternion(frame.headQ)
  if (t >= finish.stamp && t <= finish.untwist) {
    const eyes = new Vector3(0, .013, .078).multiplyScalar(w.p.scale).applyQuaternion(frame.headQ).add(frame.head)
    const gaze = new Vector3(0, 0, 1).applyQuaternion(rot(frame.eyeYaw, -frame.eyePitch)).applyQuaternion(frame.headQ)
    assert(forward.y < -.85, 'Chin lifted before the shoe finished twisting')
    assert(gaze.angleTo(landed.clone().sub(eyes)) < .05, 'Gaze missed the cigarette')
  }
  if (t > finish.untwist + .17 && t < finish.untwist + .21) {
    assert(frame.eyePitch > 0 && forward.y < -.85, 'Eyes should lead the chin back up')
  }
  if (t >= finish.walk - .1 && t <= finish.walk + .55) {
    assert(Math.abs(forward.y) < .14 && forward.x > .9, 'Look ahead before the first stride')
  }
  if (t < finish.walk) assert.equal(w.speed, 0)
  if (t > finish.release + .55 && !landed) {
    landed = new Vector3(.039 * w.p.scale, 0, 0).applyQuaternion(prop.quaternion).add(prop.position)
    assert(landed.y > 0 && landed.y < .005)
  }
  if (t > finish.stamp + .1) {
    assert.equal(prop.children[2].material.emissiveIntensity, 0)
    assert(prop.scale.y < .5)
    const stub = new Vector3(.039 * w.p.scale, 0, 0).applyQuaternion(prop.quaternion).add(prop.position)
    assert(stub.distanceTo(landed) < .003, 'Butt followed the hand')
    if (t < finish.walk) {
      assert(frame.limbs[0].foot.contact.distanceTo(landed) < .005, 'Shoe missed cigarette')
      pressed = true
    }
  }
  if (t > finish.walk) {
    assert(!frame.smoke && !w.station)
    assert(frame.head.distanceTo(previous.head) < .04)
    previous = frame
    continue
  }
  assert(frame.limbs.some(l => l.foot.planted), 'Must have a supporting foot')
  assert(frame.head.distanceTo(previous.head) < (t < finish.rise ? .006 : .013), 'Head jumped during a weight shift')
  for (const [side, limb] of frame.limbs.entries()) {
    const { wrist, handQ, elbow, foot } = limb
    const last = previous.limbs[side].foot
    assert(foot.contact.distanceTo(last.contact) < .025, 'Foot jumped between frames')
    if (foot.planted) {
      assert(Math.abs(foot.contact.y) < 1e-6)
      if (last.planted) {
        assert(foot.contact.distanceTo(last.contact) < 1e-6, 'Planted toe slid')
        if (side || t < finish.stamp) assert.equal(foot.yaw, last.yaw)
      } else landings[side]++
    } else assert(foot.contact.y > 0)
    const fingers = new Vector3(0, -1, 0).applyQuaternion(handQ)
    assert(fingers.angleTo(wrist.clone().sub(elbow)) < .7, 'Wrist bent too sharply')
  }
  const mouth = lipContact(pucker).multiplyScalar(w.p.scale).applyQuaternion(frame.headQ).add(frame.head)
  if (inhale > .99) {
    if (previous.smoke.inhale <= .99) stances.push(frame)
    assert(frame.limbs.every(l => l.foot.planted))
    assert(pucker > .9)
    assert(prop.position.distanceTo(mouth) < .001)
    assert(prop.children[2].material.emissiveIntensity > 3)
  }
  if (exhale > .1) {
    assert(prop.position.distanceTo(mouth) > .1)
    if (!releasing) pulls++
  }
  releasing = exhale > .1
  peak = Math.max(peak, plume.geometry.instanceCount)
  previous = frame
  if (i % 30 && (i % 6 || frame.limbs.every(l => l.foot.planted))) continue

  // Compare the hoodie sleeve to the tapered signal pole in street.ts.
  model.update(frame)
  model.mesh.updateMatrixWorld(true)
  let clearance = Infinity
  for (let j = 0; j < model.mesh.geometry.attributes.position.count; j++) {
    model.mesh.getVertexPosition(j, vertex)
    const radius = .069 - .024 * vertex.y / 3.78
    const gap = Math.hypot(vertex.x - 3.92, vertex.z + 3.72) - radius
    clearance = Math.min(clearance, gap)
  }
  for (const j of grip) {
    mesh.getVertexPosition(j, vertex)
    assert(vertex.distanceTo(frame.limbs[0].wrist) < .19, 'Finger stretched away from hand')
  }
  if (t < finish.rise) assert(Math.abs(clearance) < .012, 'Lost contact with the pole')
  if (t > finish.release) assert(clearance > .05, 'Still leaning after release')
}
assert.equal(pulls, 3)
assert.deepEqual(landings, [3, 2])
assert.equal(stances.length, 3)
const [crossed, open, tucked] = stances
assert(crossed.limbs[0].foot.contact.z < crossed.limbs[1].foot.contact.z)
assert(open.limbs[0].foot.contact.z > open.limbs[1].foot.contact.z + .3)
assert(tucked.limbs[0].foot.ankle.y > open.limbs[0].foot.ankle.y + .05)
assert(open.chestQ.angleTo(tucked.chestQ) > .4, 'Torso should turn against the pole')
assert(pressed)
assert(previous.pelvis.x > first.pelvis.x + 3 && w.speed > .6)
assert.equal(plume.geometry.instanceCount, 0)
assert(peak > 100 && peak < plume.geometry.attributes.center.count)
for (let i = 0; !w.trips && i < 60 * 12; i++) w.tick(1 / 60, [])
assert(w.station && w.trips === 1)
assert.equal(w.opacity, 0, 'Return to the pole must start invisible')
effect.update(pose(w))
assert.equal(plume.geometry.instanceCount, 1, 'Rewinding must clear the smoke')
for (let i = 0; i < 90; i++) {
  const opacity = w.opacity
  w.tick(1 / 60, [])
  assert(w.opacity >= opacity && w.opacity - opacity < .025, 'Return should fade in gradually')
  if (i === 38) assert(Math.abs(w.opacity - .5) < .01)
}
assert.equal(w.opacity, 1)
effect.dispose()
model.dispose()
console.log('Smoker finishes three draws, drops the cigarette, puts it out and walks away.')
