import { CatmullRomCurve3, Color, Quaternion, type Vector3 } from 'three'
import { smooth } from './identity'
import { finish } from './smoke'
import { curve, type Skin, tint, v } from './skin'

// The index and middle fingers part at release. Work in wrist-local
// millimetres with the palm facing +X and the thumb on the +Z edge.
export function smokingGrip(s: Skin, bind: number, palmRest: Vector3, scale: number, skin: Color) {
  const mm = scale / 1000
  const nail = skin.clone().lerp(new Color('#f2c7ba'), .4)
  const crease = tint(skin, .84)
  const point = (p: Vector3, c: Color) => ({ ...p.multiplyScalar(mm), bind, c })
  // A broad, slightly cupped palm narrowing into the wrist and knuckles.
  const palm = [
    [-98, 1, 1, 8], [-91, 11, 23, 6], [-82, 15, 36, 3],
    [-70, 17, 41, 1], [-48, 18, 41, 0], [-27, 21, 36, 1],
    [-9, 21, 29, 0], [6, 19, 25, 0], [18, 1, 1, 0],
  ]
  s.surface(28, palm.length - 1, (a, i) => {
    const [y, depth, width, z] = palm[i]
    const edge = Math.cos(a)
    const cup = Math.min(1, -y / 70) * edge ** 2
    return point(v(depth * Math.sin(a) + 5 * cup, y + 7 * cup, z + width * edge), skin)
  })
  // Sweep continuous skin over each joint. The nail lies on the outside
  // of the last phalanx, opposite the soft contact pad.
  const knuckles: { joint: number; pivot: Vector3 }[] = []
  function finger(radius: number, joints: number[][], thumb = false) {
    const path = new CatmullRomCurve3(joints.map(([x, y, z]) => v(x, y, z)))
    const pivot = path.getPoint(.25).multiplyScalar(mm)
    const knuckle = knuckles.length < 2 ? { joint: s.joint(palmRest.clone().add(pivot)), pivot } : null
    if (knuckle) knuckles.push(knuckle)
    const profile = [
      [0, .1], [4, thumb ? 1.13 : 1.22], [7, 1.13], [11, .99],
      [12, 1.07], [14, .94], [17, .9], [18, .96], [21, .89],
      [22, .75], [23, .52], [24, .01],
    ]
    const rings = Array.from({ length: 25 }, (_, i) => {
      const axis = path.getTangent(i / 24)
      const back = axis.clone().cross(v(0, 0, 1)).normalize()
      const across = axis.cross(back)
      return { at: path.getPoint(i / 24), back, across, r: radius * curve(profile, i)[1] }
    })
    s.surface(20, 24, (a, i) => {
      const { at, back, across, r } = rings[i]
      const c = Math.cos(a)
      const bed = i >= 19 && i <= 22 && c > .62 + .05 * (i - 21) ** 2
      const fold = (i === 12 || i === 18) && c < -.18
      const pos = at.clone().addScaledVector(back, c * r).addScaledVector(across, Math.sin(a) * r)
      const vertex = point(pos, bed ? nail : fold ? crease : skin)
      if (!knuckle) return vertex
      return { ...vertex, bind: [bind, knuckle.joint, smooth(4, 9, i)] as [number, number, number] }
    }, { rows: [5, 12, 18, 22] })
  }
  // At the filter (y = -145, z = 19) the two pads sit 25 mm apart.
  finger(9.2, [[0,-54,25], [0,-86,29], [4,-117,32], [16,-144,31], [24,-157,32]])
  finger(9.7, [[0,-56,8], [0,-89,9], [3,-122,7], [16,-146,6], [27,-162,6]])
  finger(8.9, [[0,-54,-9], [2,-84,-10], [17,-110,-13], [37,-117,-12], [51,-113,-10]])
  finger(7.8, [[3,-49,-24], [6,-76,-28], [22,-96,-30], [40,-98,-27], [50,-92,-23]])
  // The thenar pad and web blend the folded thumb into the palm.
  s.ellipsoid(bind, v(12, -46, 23).multiplyScalar(mm), v(15, 31, 17).multiplyScalar(mm), skin)
  finger(11, [[6,-23,16], [12,-39,22], [20,-54,30], [25,-75,30], [29,-95,22]], true)

  const pivot = v(0, 0, 0), q = new Quaternion(), bend = new Quaternion()
  const spreadAxis = v(1, 0, 0), curlAxis = v(0, 0, 1)
  return (wrist: Vector3, hand: Quaternion, time: number) => {
    const age = time - finish.release
    const spread = smooth(-.09, .07, age) * smooth(.36, .13, age)
    const relax = smooth(.12, .63, age)
    knuckles.forEach(({ joint, pivot: base }, i) => {
      q.copy(hand).multiply(bend.setFromAxisAngle(spreadAxis, (i ? 1 : -1) * (.108 * spread - .041 * relax)))
      q.multiply(bend.setFromAxisAngle(curlAxis, .24 * relax - .09 * spread))
      // Rotate around each knuckle, leaving its base attached to the palm.
      pivot.copy(base).applyQuaternion(hand).add(wrist)
      s.set(joint, pivot, q)
    })
  }
}
