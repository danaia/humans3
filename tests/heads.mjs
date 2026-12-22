import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { Color, Texture, Vector3 } from 'three'
import { population } from '../src/crowd.ts'
import { pose } from '../src/walk.ts'
import { crown, chin } from '../src/identity.ts'
import { dimensions, portrait, unpack } from '../src/portrait.ts'

const bytes = readFileSync(new URL('../public/heads.bin', import.meta.url))
const data = unpack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))
const atlas = { data, map: new Texture(), tones: data.faces.map(() => new Color()) }
assert.ok(data.triangles.every((i) => i < data.vertices))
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
atlas.map.dispose()
assert.ok(Math.max(...ratios) - Math.min(...ratios) > 0.06)
console.log({ portraits: ratios.length, attachments })
