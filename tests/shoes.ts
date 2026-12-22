import { Vector3 } from 'three'
import { cast } from '../src/identity'
import { Walker, pose } from '../src/walk'
import { makePerson } from '../src/person'

// Check the rendered soles too. The analytic contact can be correct while a
// shoe vertex still penetrates the pavement because of its skin weights.
const crowd = cast(1).map((p, i) => new Walker(p, i))
let hover = 0,
  low = 0
for (const w of crowd) {
  const man = makePerson(w.p)
  const m = man.mesh
  const weights = m.geometry.getAttribute('skinIndex')
  const pos = m.geometry.getAttribute('position')
  // A planted point only counts if the current level actually draws it.
  const levels = [1400, 420, 210, 90].map((scale) => {
    man.setDetail(scale)
    const { start, count } = m.geometry.drawRange
    const indices = m.geometry.index!.array.subarray(start, start + count)
    const shoes: number[][] = [[], []]
    for (const i of new Set(indices)) {
      const joint = m.skeleton.bones[weights.getX(i)]
      if (joint.position.y <= -w.p.legs) shoes[joint.position.x < 0 ? 0 : 1].push(i)
    }
    return shoes
  })
  const v = new Vector3()
  for (let tick = 0; tick < 500; tick++) {
    w.tick(1 / 60, [])
    const a = pose(w)
    man.update(a)
    m.updateMatrixWorld()
    for (const shoes of levels)
      for (let i = 0; i < 2; i++) {
        let min = Infinity
        for (const ix of shoes[i]) {
          v.fromBufferAttribute(pos, ix)
          m.applyBoneTransform(ix, v)
          min = Math.min(v.y, min)
        }
        if (a.limbs[i].foot.planted) hover = Math.max(hover, min)
        low = Math.min(low, min)
      }
  }
  man.dispose()
}
console.log({ hover, low })
if (!(hover < 0.001 && low > -0.001)) throw Error('Sole lost contact with pavement')
