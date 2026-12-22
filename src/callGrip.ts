import { CatmullRomCurve3, Color, type Vector3 } from 'three'
import { callGrip } from './actions'
import type { Person } from './identity'
import { phoneWidth, rimRadius } from './phone'
import { curve, type Skin, tint, v } from './skin'

// The callers never release the phone. Shape the closed hand once in
// handset millimetres and bind it to the wrist. +Z is away from the face,
// and the front edge (toward the nose) is +X for the right hand.
export function buildCallGrip(s: Skin, bind: number, p: Person, side: number, skin: Color) {
  const { offset, palm } = callGrip(p, side)
  const inverse = palm.invert()
  const mm = p.scale / 1000
  const size = p.feminine ? 1 : 1.09
  const point = (at: Vector3, c: Color) => {
    at.multiplyScalar(mm).add(offset).applyQuaternion(inverse)
    return { x: at.x, y: at.y, z: at.z, c, bind }
  }

  // Heel, palm and the sloping line of knuckles, from pinky to index.
  const rows = [
    [-19, 1, 1, 2, 34], [-10, 22, 18, 2, 34], [1, 28, 22, 2, 34],
    [18, 34, 22, 1, 32], [36, 40, 21, 1, 31], [48, 40, 20, 2, 30],
    [58, 36, 18, 3, 30], [66, 31, 15, 3, 30], [72, 21, 11, 0, 30], [78, 1, 1, -1, 30],
  ]
  s.surface(24, rows.length - 1, (a, i) => {
    const [d, w, depth, center, z] = rows[i]
    const x = w * Math.sin(a) * size
    const y = d * size - offset.y / mm + side * x * Math.max(0, d - 28) * 0.01
    return point(v(x - side * center, y, z + depth * size * Math.cos(a)), skin)
  })

  // Sweep each digit through its knuckles and around the rounded rim.
  const nail = skin.clone().lerp(new Color('#ecc0b4'), 0.46)
  const crease = tint(skin, 0.92)
  const rim = rimRadius * 1000
  const edgeX = 1000 * phoneWidth / 2
  const finger = (radius: number, joints: number[][], thumb = false) => {
    const path = new CatmullRomCurve3(joints.map(([x, y, z]) => v(-side * x, y, z)))
    const guide = thumb ? v(0, 0, side) : v(0, -side, 0)
    const profile = [
      [0, 0.1], [4, thumb ? 1.73 : 1.24], [6, thumb ? 1.61 : 1.2],
      [10, 1.02], [12, 1.09], [16, 0.91], [18, 1], [21, 0.98],
      [22, 0.9], [23, 0.65], [24, 0.001],
    ]
    const rings = Array.from({ length: 25 }, (_, i) => {
      const t = i / 24
      const axis = path.getTangent(t)
      const out = axis.clone().cross(guide).normalize()
      const across = axis.cross(out)
      const width = curve(profile, i)[1] * radius * size
      return { at: path.getPoint(t), out, across, width }
    })
    s.surface(16, 24, (a, i) => {
      const { at, out, across, width } = rings[i]
      const c = Math.cos(a)
      const pos = at.clone().addScaledVector(across, width * Math.sin(a)).addScaledVector(out, width * c)
      // Give the pads a flat contact patch tangent to the rim. Leave
      // enough width that the coarser LOD triangles also clear the case.
      const edge = thumb ? side : -side
      const limit = edgeX + 0.15 - Math.max(0, pos.z - rim) * 0.62
      if (i >= (thumb ? 9 : 16)) pos.x = edge * Math.max(edge * pos.x, limit)
      const tip = i >= 19 && i <= 23 && c > 0.6 + 0.07 * (i - 21) ** 2
      const fold = (i === 12 || i === 18) && c < -0.1
      return point(pos, tip ? nail : fold ? crease : skin)
    }, { rows: [6, 12, 18, 22] })
  }
  // The thumb runs up the hairline edge and lifts outward at the tip.
  finger(10.3, [[-12, -56, 31], [-33, -39, 26], [-49, -22, 8], [-49, -3, 1], [-48, 17, 13]], true)
  finger(8.4, [[-14, -37, 28], [-12, -10, 31], [17, 13, 28], [43, 26, 15], [45, 31, -8]])
  finger(8.6, [[-3, -44, 30], [4, -18, 34], [32, -2, 29], [46, 7, 15], [45, 10, -10]])
  finger(8.1, [[9, -54, 29], [18, -32, 33], [40, -19, 26], [47, -14, 13], [45, -12, -8]])
  finger(7.1, [[16, -64, 28], [29, -47, 31], [42, -39, 24], [46, -34, 12], [44, -32, -7]])
}
