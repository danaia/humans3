import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { Color, Texture, Vector3 } from 'three'
import { population } from '../src/crowd.ts'
import { pose } from '../src/walk.ts'
import { cuts, haircut } from '../src/hairStyles.ts'
import { crown, chin } from '../src/identity.ts'
import { dimensions, portrait, unpack } from '../src/portrait.ts'

const bytes = readFileSync(new URL('../public/heads.bin', import.meta.url))
const data = unpack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))
const atlas = { data, map: new Texture(), tones: data.faces.map(() => new Color()) }
assert.ok(data.triangles.every((i) => i < data.vertices))
for (const name of ['smile', 'press', 'lift', 'knit', 'jaw']) {
  for (const field of [name, name + 'Normal']) {
    const attr = data.expressions[field]
    assert.equal(attr.count, data.vertices)
    assert.ok(attr.array.subarray(0, 3 * data.skinCount).some(Boolean), field + ' is empty')
    assert.ok(!attr.array.subarray(3 * data.skinCount).some(Boolean), field + ' deforms an eyeball')
  }
}
const golden = (1 + Math.sqrt(5)) / 2
const ratios = []
let attachments = 0
for (const seed of [1, 3]) {
  for (const walker of population(seed)) {
    const { p } = walker
    const { jaw, top, breadth, scalp } = data.faces[p.face]
    const { sx, sy, sz, cy, cz, nape } = dimensions(p, data)
    const height = (crown - chin) * p.headScale
    assert.ok(Math.abs(jaw * sy + cy - chin * p.headScale) < 1e-6)
    assert.ok(Math.abs(top * sy + cy - crown * p.headScale) < 1e-6)
    const measured = breadth * 1e-5 * Math.sqrt(p.headScale) * (1 + 0.038 * p.mass)
    const width = sx * breadth
    // The guide should pull the fit partway towards phi without erasing variation.
    assert.ok((width - measured) * (width - height / golden) < 0)
    ratios.push(height / width)
    const head = portrait(p, atlas)
    for (const [name, attr] of Object.entries(data.expressions)) {
      assert.equal(head.mesh.geometry.getAttribute(name), attr, 'Expression buffer should be shared')
    }
    const hair = head.mesh.children[0].geometry
    const points = hair.attributes.position
    for (const geo of [hair, head.mesh.geometry]) {
      for (const attr of Object.values(geo.attributes)) assert.ok(attr.array.every(Number.isFinite))
      assert.ok(geo.index.array.every((i) => i < geo.attributes.position.count))
    }
    const origin = new Vector3()
    for (let i = 0; i < data.roots; i++) {
      const [x, y, z] = scalp.subarray(3 * i, 3 * i + 3)
      origin.set(x * sx, y * sy + cy, z * sz + cz - nape(y, z))
      const row = i * (points.count / data.roots)
      assert.ok(
        origin.distanceTo(new Vector3().fromBufferAttribute(points, row)) < 1e-6,
        'Detached hair root',
      )
      attachments++
    }
    const frame = pose(walker)
    let open = 1,
      closed = 0
    for (let time = 0; time < 9; time += 1 / 60) {
      head.update({ ...frame, time })
      const weight = head.mesh.morphTargetInfluences[0]
      open = Math.min(open, weight)
      closed = Math.max(closed, weight)
    }
    assert.ok(open < 0.5 && closed > 0.985, 'Missing blink')
    assert.ok(head.mesh.position.equals(frame.head))
    head.dispose()
  }
}
// Test the weights sent to the shader as a sidewalk reader checks the
// phone, then looks up. The eyes should converge only on the near target.
const reader = population(1)[18]
const head = portrait(reader.p, atlas)
const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' }
head.mesh.material.onBeforeCompile(shader)
const { aim, expression, jawBias } = shader.uniforms
const fixations = []
let lookedUp = false
for (let i = 0; i < 16 * 120; i++) {
  reader.tick(1 / 120, [])
  if (i % 4) continue
  const frame = pose(reader)
  head.update(frame)
  const { smile, press, lift, knit, jaw, bias } = frame.face
  assert.deepEqual(expression.value.toArray(), [smile, press, lift, knit])
  assert.deepEqual(jawBias.value.toArray(), [jaw, bias])
  if (frame.reading > 0.99) {
    assert.ok(aim.value.z > 0.06)
    fixations.push(aim.value.x)
  } else if (!frame.reading) {
    assert.equal(aim.value.z, 0)
    lookedUp = true
  }
}
assert.ok(lookedUp && Math.max(...fixations) - Math.min(...fixations) > 0.025)
// A cut swaps just the guide geometry. The range, width and instance
// count should be the only things changing as density and distance vary.
const hair = head.mesh.children[0]
const original = hair.geometry.attributes.position.array.slice()
const initialCut = haircut(reader.p)
const material = hair.material
for (const style of Object.keys(cuts)) {
  const old = hair.geometry
  let retired = false
  old.addEventListener('dispose', () => { retired = true })
  head.hair.setStyle(style)
  const g = hair.geometry
  assert.equal(head.hair.style, style)
  assert.equal(hair.material, material)
  assert.equal(retired, old !== g)
  assert.ok(g.attributes.position.array.every(Number.isFinite))
  assert(g.index.array.every(i => i < g.attributes.position.count))
  const roots = g.attributes.position
  for (let i = 0; i < data.roots; i++) {
    const j = i * roots.count / data.roots
    const k = i * original.length / data.roots
    assert.equal(roots.getX(j), original[k])
    assert.equal(roots.getY(j), original[k + 1])
    assert.equal(roots.getZ(j), original[k + 2])
  }
  for (const [level, pixels] of [420, 100, 44, 20].entries()) {
    let previous = 0
    for (const density of [50, 100, 140]) {
      head.hair.density = density
      head.detail(level, pixels)
      assert.equal(hair.geometry, g)
      assert.equal(g.instanceCount, level === 0 ? 8 : 1)
      assert(g.drawRange.start + g.drawRange.count <= g.index.count)
      const tris = g.drawRange.count / 3 * g.instanceCount
      assert(tris <= (level === 0 ? 221184 : 27648), 'Exceeded hair budget')
      const coverage = tris * material.uniforms.width.value
      assert(coverage > previous, 'Density should increase coverage')
      previous = coverage
    }
  }
}
head.hair.reset()
assert.equal(head.hair.style, initialCut)
assert.equal(head.hair.density, 100)
assert.deepEqual(hair.geometry.attributes.position.array, original)
head.dispose()
atlas.map.dispose()
assert.ok(Math.max(...ratios) - Math.min(...ratios) > 0.06)
console.log({ portraits: ratios.length, attachments })
