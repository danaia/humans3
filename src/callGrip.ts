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

  const nail = skin.clone().lerp(new Color('#ecc0b4'), 0.46)
  const crease = tint(skin, 0.92)
  const rim = rimRadius * 1000
  const edgeX = 1000 * phoneWidth / 2
  // Cross sections from the heel of the thumb to the pad. The web
  // extends under the index knuckle, on the outside of the handset.
  // Height, rear distance, depth, two radii, web reach and web depth.
  const thumb = [
    [-76, 12, 32, 1, 1], [-68, 17, 32, 13, 12], [-58, 21, 31, 19, 16],
    [-48, 25, 28, 20, 17], [-40, 30, 25, 18, 16, 5, 5], [-33, 35, 21, 16, 14, 8, 10],
    [-27, 40, 15, 14, 13, 13, 14], [-22, 45, 8, 12, 12, 17, 19],
    // Both phalanges share a straight axis parallel to the phone's long edge.
    ...[
      [-18, 10.4, 10.5, 18, 22], [-14, 10, 10, 15, 20],
      [-10, 9.7, 9.8, 10, 16], [-7, 9.8, 10, 6, 10], [-5, 9.9, 10, 2, 7],
      [-3, 9.6, 9.8, 0, 2], [-1, 9.1, 9.5], [1, 8.6, 9.4], [3, 8.5, 9.4],
      [6, 8.4, 9.2], [9, 8.3, 9], [12, 8, 8.8], [14, 7.6, 8.1], [16, 6.8, 7.4],
      [18, 5.3, 5.9], [19.5, 3.5, 3.6], [20, 0.01, 0.01],
    ].map(([y, ...shape]) => [y, edgeX + 8, 3, ...shape]),
  ]
  s.surface(24, thumb.length - 1, (a, i) => {
    const [y, x, z, w, d, reach = 0, lift = 0] = thumb[i]
    const back = side * Math.sin(a)
    const out = Math.cos(a)
    const web = Math.max(0, -back) ** 2
    let depth = z + d * size * out + lift * web
    let width = x + w * size * back - reach * web
    // The base lies over the back of the case. Only the last segment
    // wraps onto the rim, leaving the nail visible in profile.
    if (y <= -27) depth = Math.max(depth, rim + 1)
    if (y >= -27) width = Math.max(width, edgeX + 0.25 - 0.1 * Math.max(0, depth - rim) - Math.max(0, depth - 19))
    const c = y === -1 || (y === -5 && back < 0.4) ? crease : skin
    return point(v(side * width, y, depth), c)
  }, { rows: [4, 6, 7, 9, 11, 13, 16, 20, 22] })

  // Follow the thumb's taper with a curved nail bed and a thin free edge.
  const nailBed = skin.clone().lerp(new Color('#f4c4ba'), 0.65)
  const nailEdge = tint(nailBed, 1.28)
  s.panel(10, 8, (j, i) => {
    const u = j / 5 - 1
    const t = i / 8
    const y = 2 + 14.5 * t + (2.3 - 4 * t) * u ** 4
    const [, x, z, w, d] = curve(thumb, y)
    const a = side * 0.72 + u * 0.7
    const rise = 0.15 + 0.25 * (1 - u * u)
    const pos = v(side * x + (w * size + rise) * Math.sin(a), y, z + (d * size + rise) * Math.cos(a))
    return point(pos, i === 8 ? nailEdge : nailBed)
  }, { rows: [2, 5, 7] })

  // Sweep each finger through its knuckles and around the rounded rim.
  const finger = (radius: number, joints: number[][]) => {
    const path = new CatmullRomCurve3(joints.map(([x, y, z]) => v(-side * x, y, z)))
    const guide = v(0, -side, 0)
    const profile = [
      [0, 0.1], [4, 1.24], [6, 1.2],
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
      const edge = -side
      const limit = edgeX + 0.15 - Math.max(0, pos.z - rim) * 0.62
      if (i >= 16) pos.x = edge * Math.max(edge * pos.x, limit)
      const tip = i >= 19 && i <= 23 && c > 0.6 + 0.07 * (i - 21) ** 2
      const fold = (i === 12 || i === 18) && c < -0.1
      return point(pos, tip ? nail : fold ? crease : skin)
    }, { rows: [6, 12, 18, 22] })
  }
  finger(8.4, [[-14, -37, 28], [-12, -10, 31], [17, 13, 28], [43, 26, 15], [45, 31, -8]])
  finger(8.6, [[-3, -44, 30], [4, -18, 34], [32, -2, 29], [46, 7, 15], [45, 10, -10]])
  finger(8.1, [[9, -54, 29], [18, -32, 33], [40, -19, 26], [47, -14, 13], [45, -12, -8]])
  finger(7.1, [[16, -64, 28], [29, -47, 31], [42, -39, 24], [46, -34, 12], [44, -32, -7]])
}
