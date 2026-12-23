import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { parseWeights } from 'three-drape'
import { hemMotion } from '../src/cloth.ts'
import { population } from '../src/crowd.ts'
import { simulateSkirt } from '../src/drape.ts'
import { makePerson } from '../src/person.ts'
import { Skin } from '../src/skin.ts'
import { pose } from '../src/walk.ts'

const walkers = population(1)
const tops = new Set(),
  bottoms = new Set()
for (const w of walkers) {
  tops.add(w.p.topStyle)
  bottoms.add(w.p.bottom)
  w.setGait((w.original + 1) % 6)
  for (const key of ['topStyle', 'bottom', 'shirt', 'pants']) assert.equal(w.target[key], w.p[key])
  if (w.p.bottom === 'pleats') assert.ok(w.p.feminine && w.p.tucked && !w.station?.seated)
  if (w.p.topStyle === 'suit') assert.equal(w.p.shirt, w.p.pants)
}
assert.equal(tops.size, 8)
assert.equal(bottoms.size, 6)

// A stopped pose still has momentum. Drawing the same paused frame twice
// must not advance it. The unbuttoned fronts respond independently.
const walker = walkers.find((w) => w.p.topStyle === 'field')
const skin = new Skin()
const hem = hemMotion(skin, walker.p)
const { mesh } = skin.mesh()
const bones = mesh.skeleton.bones
const frame = pose(walker)
const center = bones[hem.hem].position
for (let i = 0; i < 24; i++) hem.update({ ...frame, time: i / 60, swing: 1.6, energy: 1 })
assert.ok(center.distanceTo(frame.pelvis) > 0.004)
assert.ok(bones[hem.fronts[0]].quaternion.angleTo(bones[hem.fronts[1]].quaternion) > 0.05)
const stop = { ...frame, time: 0.4, energy: 0 }
hem.update(stop)
const paused = center.clone()
hem.update(stop)
assert.ok(paused.equals(center))
hem.update({ ...stop, time: 0.5 })
assert.ok(paused.distanceTo(center) > 0.001)
mesh.geometry.dispose()
mesh.material.dispose()
mesh.skeleton.dispose()

// Exercise the same solver proxy on the CPU in CI without a GPU adapter.
const skirt = walkers.find((w) => w.p.bottom === 'pleats')
const bytes = readFileSync(new URL(import.meta.resolve('three-drape/public/nedo-48.bin')))
const model = parseWeights(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))
const sim = await simulateSkirt(skirt.p, model)
for (let i = 0; i < 4; i++) {
  skirt.tick(1 / 60, [])
  await sim.step(pose(skirt), 1 / 60, 1.2)
  assert.ok(sim.offsets.every((v) => v.length() <= 0.059 * skirt.p.scale))
}
assert.ok(sim.offsets.some((v) => v.length() > 0.001))
sim.reset()
assert.ok(sim.offsets.every((v) => v.lengthSq() === 0))
sim.dispose()

// Sweep the fallback through a real crouch and back. All fabric must stay
// inside the renderer's culling sphere, even across LOD changes.
skirt.automatic = false
skirt.request('pickup')
const person = makePerson(skirt.p)
const body = person.mesh
const { position, fabric } = body.geometry.attributes
const point = new Vector3()
let low = Infinity
for (let i = 0; i < 720; i++) {
  skirt.tick(1 / 120, [])
  if (i % 12) continue
  const a = pose(skirt)
  low = Math.min(low, a.pelvis.y)
  person.setDetail([1200, 420, 210, 90][(i / 12) % 4])
  person.update(a)
  body.updateMatrixWorld()
  for (let j = 0; j < position.count; j += 7) {
    if (!fabric.getX(j)) continue
    body.applyBoneTransform(j, point.fromBufferAttribute(position, j))
    assert.ok(body.boundingSphere.containsPoint(point))
  }
}
assert.ok(low < 0.55)
person.dispose()
console.log({ tops: tops.size, bottoms: bottoms.size, crouch: low })
