import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Box3, Color, Frustum, Matrix4, Mesh, PerspectiveCamera, Texture, Vector3 } from 'three'
import { population } from '../src/crowd.ts'
import { chin, crown } from '../src/identity.ts'
import { crowdBounds, focalPixels, levelFor, PlaybackResolution } from '../src/lod.ts'
import { makePerson } from '../src/person.ts'
import { unpack } from '../src/portrait.ts'
import { pose } from '../src/walk.ts'

const bytes = readFileSync(new URL('../public/heads.bin', import.meta.url))
const data = unpack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))
const atlas = { data, sheets: [4, 2, 1, 1, 2].map((columns, i) => ({ columns, rows: i < 2 ? 2 : 1, map: new Texture() })), tones: data.faces.map(() => new Color()) }
const camera = new PerspectiveCamera(32, 1, 0.04, 60)
assert.equal(focalPixels(camera, 1600), focalPixels(camera, 1080))
assert.equal(focalPixels(camera, 800), 2 * focalPixels(camera, 400))

camera.position.set(0, 1, 5)
camera.lookAt(0, 1, 0)
camera.updateMatrixWorld()
const frustum = new Frustum().setFromProjectionMatrix(new Matrix4()
  .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
const center = new Vector3(2.55, 0, 0)
const box = new Box3()
assert(!frustum.intersectsBox(crowdBounds(box, center, 2, .72, new Vector3(0, 14, 0))))
assert(frustum.intersectsBox(crowdBounds(box, center, 2, .72, new Vector3(5.6, 14, 6.8))),
  'Keep a caster just outside the frame when its shadow reaches the viewport')
assert(!frustum.intersectsBox(crowdBounds(box, center.setX(8), 2, .72, new Vector3(5.6, 14, 6.8))))

const resolution = new PlaybackResolution()
for (let i = 0; i < 90; i++) resolution.sample(1 / 60)
assert.equal(resolution.scale, 1)
assert(!resolution.sample(2), 'A hidden tab should not lower playback resolution')
for (let i = 0; i < 24; i++) resolution.sample(1 / 30)
assert.equal(resolution.scale, .85)
for (let i = 0; i < 100; i++) resolution.sample(1 / 30)
assert.equal(resolution.scale, .6)
resolution.reset()
for (let i = 0; i < 90; i++) resolution.sample(1 / 60)
assert.equal(resolution.scale, .6, 'Recovery must wait for a sustained improvement')
for (let i = 0; i < 1200; i++) resolution.sample(1 / 60)
assert.equal(resolution.scale, 1)

for (const [i, boundary] of [130, 64, 32].entries()) {
  assert.equal(levelFor(boundary - 1, i), i)
  assert.equal(levelFor(boundary + 1, i + 1), i + 1)
  assert.equal(levelFor(boundary * 0.8, i), i + 1)
  assert.equal(levelFor(boundary * 1.2, i + 1), i)
}
assert.equal(levelFor(18, 0), 3)
assert.equal(levelFor(300, 3), 0)

const totals = [0, 0, 0, 0]
const people = population(1)
for (const walker of people) {
  const p = makePerson(walker.p, atlas, walker.callSide)
  const body = p.mesh
  const head = body.children.find((child) => child instanceof Mesh)
  const hair = head.children[0]
  const parts = [body, head, hair]
  const buffers = parts.map((m) => m.geometry.index)
  const frame = pose(walker)
  p.update(frame)
  body.updateMatrixWorld()
  const point = new Vector3()
  const { position, normal } = body.geometry.attributes
  for (let i = 0; i < position.count; i++) {
    assert.ok(point.fromBufferAttribute(normal, i).lengthSq() > 0.99, 'Missing cloth normal')
    body.applyBoneTransform(i, point.fromBufferAttribute(position, i))
    assert.ok(body.boundingSphere.containsPoint(point), 'Culling bounds clipped a limb')
  }
  // Visit every tier, then cut straight back to the portrait. No geometry,
  // skeleton, blink or root positions should be regenerated in this loop.
  const height = (crown - chin) * walker.p.headScale
  let previous = [Infinity, Infinity, Infinity]
  for (const [level, pixels] of [320, 95, 48, 20].entries()) {
    p.setDetail(pixels / height)
    const counts = parts.map(({ geometry: g }, i) => {
      const { start, count } = g.drawRange
      assert.equal(g.index, buffers[i])
      assert.ok(count > 0 && count % 3 === 0 && start + count <= g.index.count)
      const indices = g.index.array.subarray(start, start + count)
      assert.ok(indices.every((v) => v < g.attributes.position.count))
      return (count / 3) * (g.instanceCount ?? 1)
    })
    assert.ok(counts.every((n, i) => n < previous[i]))
    assert.equal(counts[1], data.levels.ranges[level].count / 3)
    assert.ok(head.morphTargetInfluences[0] > 0)
    totals[level] += counts.reduce((a, b) => a + b)
    previous = counts
  }
  p.setDetail(320 / height)
  assert.equal(head.geometry.drawRange.count, data.triangles.length)
  assert.equal(hair.geometry.instanceCount, 8)
  for (const m of [body, head]) {
    const close = { ...m.geometry.drawRange }
    m.onBeforeShadow()
    assert.ok(m.geometry.drawRange.count < close.count / 5)
    m.onAfterShadow()
    assert.deepEqual(m.geometry.drawRange, close)
  }
  p.dispose()
}
assert.ok(totals[3] < totals[0] / 20)
for (const sheet of atlas.sheets) sheet.map.dispose()
console.log({ trianglesPerPerson: totals.map((n) => Math.round(n / people.length)) })
