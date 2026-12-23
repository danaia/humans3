import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { population } from '../src/crowd.ts'
import { makePerson } from '../src/person.ts'
import { cigarette, lipContact } from '../src/smoke.ts'
import { pose } from '../src/walk.ts'

const w = population(1).find(w => w.p.smoker)
assert(w.station && !w.reader)
const model = makePerson(w.p)
const effect = cigarette(w.p.scale, w.p.seed)
const [prop, plume] = effect.group.children
const first = pose(w)
const vertex = new Vector3()
let pulls = 0, releasing = false, peak = 0
for (let i = 0; i <= 32 * 60; i++) {
  if (i) w.tick(1 / 60, [])
  const frame = pose(w)
  const { inhale, exhale, pucker } = frame.smoke
  effect.update(frame)
  assert.equal(w.speed, 0)
  for (const [side, limb] of frame.limbs.entries()) {
    const { wrist, handQ, elbow, foot } = limb
    assert(foot.planted && foot.contact.distanceTo(first.limbs[side].foot.contact) < 1e-6)
    const fingers = new Vector3(0, -1, 0).applyQuaternion(handQ)
    assert(fingers.angleTo(wrist.clone().sub(elbow)) < .7, 'Wrist bent too sharply')
  }
  const mouth = lipContact(pucker).multiplyScalar(w.p.scale).applyQuaternion(frame.headQ).add(frame.head)
  if (inhale > .99) {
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
  if (i % 30) continue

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
  assert(Math.abs(clearance) < .012, 'Lost contact with the pole')
}
assert.equal(pulls, 3)
assert(peak > 100 && peak < plume.geometry.attributes.center.count)
effect.update(first)
assert.equal(plume.geometry.instanceCount, 1, 'Rewinding must clear the smoke')
effect.dispose()
model.dispose()
console.log('Smoker holds the pole lean and grip through three draws and exhales.')
