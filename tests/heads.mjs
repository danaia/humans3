import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { Color, Quaternion, Raycaster, Texture, Vector3 } from 'three'
import { population } from '../src/crowd.ts'
import { makePerson } from '../src/person.ts'
import { pose } from '../src/walk.ts'
import { hairMotion } from '../src/hairMotion.ts'
import { cuts, haircut } from '../src/hairStyles.ts'
import { crown, chin } from '../src/identity.ts'
import { dimensions, portrait, unpack } from '../src/portrait.ts'

const bytes = readFileSync(new URL('../public/heads.bin', import.meta.url))
const data = unpack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))
const atlas = { data, sheets: [4, 2, 1, 1, 2].map((columns, i) => ({ columns, rows: i < 2 ? 2 : 1, map: new Texture() })), tones: data.faces.map(() => new Color()) }
assert.equal(data.faces.length, 16)
for (const [i, face] of data.faces.entries()) {
  for (const other of data.faces.slice(0, i)) assert.notDeepEqual(face.shape, other.shape)
}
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
  const crowd = population(seed)
  assert.equal(crowd.length, 45)
  assert.equal(crowd.filter(w => w.p.smoker).length, 1)
  assert.deepEqual(crowd.slice(25, 31).map(w => w.p.face), [8, 9, 10, 11, 12, 13])
  assert.ok(crowd.slice(25, 31).every(w => !w.station && w.speed > 0))
  for (const walker of crowd) {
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
    assert.equal(head.mesh.material.map, atlas.sheets[p.face < 8 ? 0 : p.face < 12 ? 1 : Math.min(4, p.face - 10)].map)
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
    if (p.smoker) {
      const [blink, lips, cheeks] = head.mesh.geometry.morphAttributes.position
      assert(lips.count === blink.count && cheeks.count === blink.count)
      assert(lips.array.some((value, i) => i % 3 === 2 && value > .008))
      assert(cheeks.array.some(value => Math.abs(value) > .002))
      for (const field of [lips, cheeks]) assert(!field.array.subarray(3 * data.skinCount).some(Boolean))
      for (const [time, pucker, inhale] of [[0, 0, 0], [2.5, .94, 1], [4.3, .63, 0], [6, 0, 0]]) {
        walker.time = time
        head.update(pose(walker))
        const weights = head.mesh.morphTargetInfluences
        assert(Math.abs(weights[1] - pucker) < 1e-6 && weights[2] === inhale)
      }
    } else if (p.couple) {
      for (const [time, pucker] of [[2.3, 1], [4.5, 0], [7.95, 0], [9.4, 0]]) {
        head.update({ ...frame, time })
        const [lid, lips] = head.mesh.morphTargetInfluences
        assert.equal(lid, 1)
        assert.equal(lips, pucker)
      }
      head.update(frame)
      assert.equal(head.mesh.morphTargetInfluences[1], 0)
    } else assert.equal(head.mesh.morphTargetInfluences.length, 1)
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
// The dark mouth backing must stay behind the skin at both corners,
// including when the lips return to rest after a drag.
const smoker = population(1).find(w => w.p.smoker)
const model = makePerson(smoker.p, atlas)
for (const time of [0, 1.7, 2.5, 3.55, 4.3, 6]) {
  smoker.time = time
  const frame = pose(smoker)
  model.update(frame)
  model.mesh.updateMatrixWorld(true)
  for (const x of [-.021, -.017, .017, .021]) {
    const start = new Vector3(x, -.06, .12).applyQuaternion(frame.headQ).add(frame.head)
    const ray = new Raycaster(start, new Vector3(0, 0, -1).applyQuaternion(frame.headQ))
    const [skin] = ray.intersectObject(model.face, false)
    const [inside] = ray.intersectObject(model.mesh, false)
    assert(skin && inside && skin.distance < inside.distance, 'Mouth backing exposed at lip corner')
  }
}
model.dispose()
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
  const { profile, across, tangent } = g.attributes
  const axis = new Vector3(), direction = new Vector3()
  const shapes = new Set()
  for (let k = 0; k < profile.count; k += 2) {
    axis.fromBufferAttribute(across, k)
    direction.fromBufferAttribute(tangent, k)
    assert(Math.abs(axis.length() - 1) < .01)
    assert(Math.abs(axis.dot(direction)) < .01)
    assert.equal(profile.getX(k), profile.getX(k + 1))
    if (k % (profile.count / data.roots) === 0) {
      shapes.add(profile.getX(k))
      assert(Math.abs(profile.getZ(k) - .5) < .003)
      assert(Math.abs(profile.getW(k) - .5) < .003)
    }
  }
  assert(shapes.size > 8, 'Expected varied HairDeck profiles')
  const roots = g.attributes.position
  for (let i = 0; i < data.roots; i++) {
    const j = i * roots.count / data.roots
    const k = i * original.length / data.roots
    assert.equal(g.attributes.flex.getX(j), 0)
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
// Hair should move during a glance with no gait or translation, hold
// perfectly while paused, then settle and reset across a route wrap.
const motion = hairMotion()
const turn = { time: 0, head: new Vector3(), headQ: new Quaternion() }
const axis = new Vector3(0, 1, 0)
for (let i = 0; i <= 18; i++) {
  turn.time = i / 60
  turn.headQ.setFromAxisAngle(axis, Math.max(0, i - 3) * .04)
  motion.update(turn, .036)
}
const offset = motion.sway.clone()
assert(offset.length() > .002 && offset.length() <= .0541)
motion.update(turn, .036)
assert(motion.sway.equals(offset))
for (let i = 0; i < 120; i++) {
  turn.time += 1 / 60
  motion.update(turn, .036)
}
assert(motion.sway.length() < .0001)
turn.head.z = 15
turn.time += .016
motion.update(turn, .036)
assert.equal(motion.sway.length() + motion.lag.length(), 0)
// Compare the same walk sampled at different display rates.
function range(hz) {
  const walker = population(1)[7]
  const response = hairMotion()
  const positions = []
  for (let step = 0; step < 360; step++) {
    walker.tick(1 / 120, [])
    if (step % (120 / hz)) continue
    response.update(pose(walker), .036)
    positions.push(response.sway.x - response.lag.x)
  }
  return Math.max(...positions) - Math.min(...positions)
}
const travel = [30, 60, 120].map(range)
assert(Math.min(...travel) > .01 && Math.max(...travel) - Math.min(...travel) < .004)
head.hair.reset()
assert.equal(head.hair.style, initialCut)
assert.equal(head.hair.density, 100)
assert.deepEqual(hair.geometry.attributes.position.array, original)
head.dispose()
for (const sheet of atlas.sheets) sheet.map.dispose()
assert.ok(Math.max(...ratios) - Math.min(...ratios) > 0.06)
console.log({ portraits: ratios.length, attachments })
