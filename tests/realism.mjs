import assert from 'node:assert/strict'
import { PerspectiveCamera, Scene } from 'three'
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
const frames = []
const renderer = {
  extensions: { has: () => true },
  getDrawingBufferSize: (v) => v.set(width, 1800),
  setRenderTarget: (destination) => { target = destination },
  render: (object) => {
    if (object === scene) frames.push(camera.projectionMatrix.clone())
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
renderer.extensions.has = () => false
const fallback = new RealismRenderer(renderer)
assert(!fallback.render(scene, camera, 12))
assert(frames.at(-1).equals(projection))
renderer.render = () => { throw new Error('Interrupted') }
assert.throws(draw, /Interrupted/)
assert.equal(target, null)
assert(camera.projectionMatrix.equals(projection))
assert(camera.projectionMatrixInverse.equals(inverse))
fallback.dispose()
effects.dispose()
console.log('Realism buffer budgets, accumulation, camera restoration and bypass passed')
