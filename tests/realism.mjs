import assert from 'node:assert/strict'
import { Object3D, PerspectiveCamera, Scene, Vector3 } from 'three'
import { budgets, RealismRenderer, renderSize } from '../src/realism.ts'

for (const [quality, budget] of Object.entries(budgets)) {
  for (const [width, height] of [[640, 360], [1281, 721], [5120, 2880], [2160, 3840]]) {
    const [w, h] = renderSize(width, height, quality)
    assert(w * h <= budget && w <= width && h <= height)
    assert(Math.abs(w / h - width / height) < .004)
    if (width * height <= budget) assert.deepEqual([w, h], [width, height])
  }
}

const camera = new PerspectiveCamera(32, 16 / 9, .04, 60)
const projection = camera.projectionMatrix.clone()
const inverse = camera.projectionMatrixInverse.clone()
const scene = new Scene()
let target = null
let width = 3200
const frames = [], shadows = []
const renderer = {
  shadowMap: { autoUpdate: true },
  extensions: { has: () => true },
  getDrawingBufferSize: (v) => v.set(width, 1800),
  setRenderTarget: (destination) => { target = destination },
  render: (object) => {
    if (object === scene) {
      frames.push(camera.projectionMatrix.clone())
      shadows.push(renderer.shadowMap.autoUpdate)
    }
  },
}
const effects = new RealismRenderer(renderer)
const draw = () => effects.render(scene, camera, 12, false, true)
for (let i = 0; i < 8; i++) {
  assert.equal(draw(), i < 7)
  assert(camera.projectionMatrix.equals(projection))
  assert(camera.projectionMatrixInverse.equals(inverse))
  assert.equal(target, null)
}
assert.deepEqual(shadows, [true, ...Array(7).fill(false)])
assert(renderer.shadowMap.autoUpdate)
assert.equal(new Set(frames.map(m => m.elements[8])).size, 8)
for (const axis of [8, 9]) {
  assert(Math.abs(frames.reduce((sum, m) => sum + m.elements[axis], 0)) < 1e-8)
}
width = 1800
assert(draw(), 'Resizing should discard the previous view')
effects.settings.strength = 0
assert(!draw())
assert(frames.at(-1).equals(projection))
effects.settings.strength = 100
assert(draw(), 'Re-enabling should start fresh')
// A fixed point on a turning head should resolve to its old location,
// even as the camera follows. New subjects cannot inherit this transform.
const head = new Object3D()
head.position.set(.3, .2, -1)
head.updateMatrixWorld()
const point = new Vector3(.04, 0, .09)
const expected = point.clone().applyMatrix4(head.matrixWorld).project(camera)
const track = subject => effects.render(scene, camera, 1, false, false, subject)
track(head)
const u = effects.temporal.uniforms
assert(!u.trackHead.value)
head.rotation.y = .31
head.position.x += .15
head.updateMatrixWorld()
camera.position.x += .12
camera.updateMatrixWorld()
track(head)
assert(u.trackHead.value)
const view = point.clone().applyMatrix4(head.matrixWorld).applyMatrix4(camera.matrixWorldInverse)
assert(view.applyMatrix4(u.headReprojection.value).distanceTo(expected) < 1e-6)
track(new Object3D())
assert(!u.trackHead.value)
renderer.extensions.has = () => false
const fallback = new RealismRenderer(renderer)
assert(!fallback.render(scene, camera, 12))
assert(frames.at(-1).equals(projection))
renderer.render = () => { throw new Error('Interrupted') }
assert.throws(draw, /Interrupted/)
assert(renderer.shadowMap.autoUpdate)
assert.equal(target, null)
assert(camera.projectionMatrix.equals(projection))
assert(camera.projectionMatrixInverse.equals(inverse))
fallback.dispose()
effects.dispose()
console.log('Realism buffer budgets, accumulation, camera restoration and bypass passed')
