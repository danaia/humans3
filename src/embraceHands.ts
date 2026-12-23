import { Color, Quaternion, type Vector3 } from 'three'
import { smooth, type Person } from './identity'
import { curve, tint, v, type Skin, type SurfacePoint } from './skin'
import type { Pose } from './walk'

const { sin, cos, PI } = Math
const across = v(1, 0, 0), bend = v(0, 0, 1)

// Wrist-local millimetres. Fingers run down -Y, the thumb lies on the
// +Z edge, and the dorsal surface faces out along side * X.
export function embraceHand(s: Skin, hand: number, rest: Vector3, p: Person, side: number, skin: Color) {
  const mm = p.scale * (p.feminine ? .94 : 1.04) / 1000
  const nail = skin.clone().lerp(new Color('#f3c0b4'), p.feminine ? .52 : .33)
  const nailTip = nail.clone().lerp(new Color('#fff1db'), .45)
  const shadow = tint(skin, .85)
  // Radius in depth and width, then offset towards the thumb. A broad,
  // flattened arch spans the metacarpals and narrows into the cuff.
  const palm = [
    [-34, 12, 15, 0], [-21, 21, 26, 0], [-6, 18, 25, 0],
    [5, 16, 25, 0], [21, 17, 29.5, 2.5], [37, 17, 34.5, 4.5],
    [56, 15, 36.1, 3.9], [70, 13, 36.1, 2.9], [81, 10, 34.2, 2.8],
    [87, 6, 32, 2], [91, .2, 27, 3],
  ]
  s.surface(36, 30, (a, i) => {
    const [d, depth, width, center] = curve(palm, -34 + 125 * i / 30)
    const u = cos(a), z = center + width * u
    const back = -side * sin(a)
    const arch = smooth(12, 70, d)
    const tendons = Math.cos((z - 9) * PI / 9.3) * smooth(17, 72, d)
    const pad = smooth(0, .66, u) * smooth(0, 31, d) * smooth(74, 40, d)
    const edge = smooth(-.25, -.92, u) * smooth(30, 70, d)
    const x = Math.sign(back) * Math.abs(back) ** .73 * depth - (5 - 1.8 * edge) * arch * u ** 2 -
      pad * (back < 0 ? 6 : 1) + Math.max(0, back) * tendons * .95
    // Let the outer edge run into the little finger without a ledge
    // where the knuckle meets the palm.
    const y = -d + arch * (4 * u * u - u)
    return { x: side * x * mm, y: y * mm, z: z * mm, c: tint(skin, .97 + .032 * back + .016 * tendons), bind: hand }
  }, { rows: [7, 17, 25, 28] })

  // A single tapered surface runs from inside the palm through all three
  // phalanges. Blend across each crease so flexion never opens a seam.
  function digit(index: number, base: Vector3, length: number, radius: number) {
    const thumb = index === 4
    const first = length * (thumb ? .41 : .47), second = length * .76
    const points = [0, first, second].map(d => base.clone().add(v(0, -d, 0)).multiplyScalar(mm))
    const joints = points.map(pt => s.joint(rest.clone().add(pt)))
    const profile = [
      [-.24, .22], [-.12, 1.09], [0, 1.11], [.14, 1.05], [.34, .94],
      [.45, .99], [.5, .97], [.61, .87], [.71, .83], [.76, .86],
      [.84, .8], [.91, .77], [.955, .63], [.986, .36], [1, .01],
    ]
    const ring = (a: number, t: number, polish = 0): SurfacePoint => {
      const r = radius * curve(profile, t)[1] * (index === 0 ? .86 + .14 * smooth(-.12, .14, t) : 1)
      const dorsal = -side * sin(a)
      const pad = smooth(.76, .91, t) * smooth(1, .91, t)
      const flat = smooth(.72, .84, t) * smooth(.42, .95, dorsal)
      const depth = r * (1 - .18 * flat + .13 * pad * Math.max(0, -dorsal)) + polish
      const root = index === 0 ? 1.25 * smooth(.16, -.14, t) : 0
      const x = -depth * sin(a) - side * (1.3 * pad + .6 * t + root)
      const pos = base.clone().add(v(x, -length * t, (r + polish) * cos(a))).multiplyScalar(mm)
      const section = t < .18 ? -1 : t < .6 ? 0 : 1
      const from = section < 0 ? hand : joints[section]
      if (section >= 0) pos.sub(points[section])
      const pivot = section < 0 ? 0 : section === 0 ? first / length : second / length
      const blend = smooth(pivot - .12, pivot + .12, t)
      const crease = Math.abs(t - pivot) < .023 && dorsal < -.2
      const c = polish ? (t > .927 ? nailTip : nail) : crease ? shadow : tint(skin, .98 + .032 * dorsal)
      return { ...pos, c, bind: [from, joints[section + 1], blend] }
    }
    const rows = [-.24, -.16, -.09, 0, .08, .16, .27, .36, .41, .47, .52, .6, .69, .76, .81, .87, .92, .955, .985, 1]
    s.surface(16, rows.length - 1, (a, i) => ring(a, rows[i]), { rows: [3, 9, 13, 17] })
    s.panel(10, 8, (j, i) => {
      const u = j / 5 - 1, t = i / 8
      const at = .795 + .156 * t + (.039 - .068 * t) * u ** 4
      return ring(-side * PI / 2 + u * .87, at, .17 + .32 * (1 - u * u))
    }, { rows: [2, 6, 7] })
    const shoulder = p.feminine && side < 0
    const curl = thumb ? 0 : (shoulder ? [.093, .14, .183, .225] : [.069, .135, .182, .175])[index]
    const fan = thumb ? 0 : [.026, .022, -.013, -.026][index]
    return { joints, points, thumb, index, curl, fan }
  }

  const digits = [
    digit(0, v(-side * 2, -73, -26.7), 58, 7.1),
    digit(1, v(-side * 2, -81, -9), 72, 8.1),
    digit(2, v(0, -84, 9), 79, 8.6),
    digit(3, v(-side * 1, -81, 27), 73, 8.2),
    digit(4, v(-side * 4, -29, 20), 74, 10.4),
  ]
  const pos = v(0, 0, 0), offset = v(0, 0, 0)
  const q = new Quaternion(), turn = new Quaternion()
  return (pose: Pose, i: number) => {
    const { wrist, handQ, curl: pressure } = pose.limbs[i]
    for (const { joints, points, thumb, index, curl, fan } of digits) {
      // Let the little finger settle first and the index trail. The thumb
      // opens slightly while the palm slides, then returns to the cloth.
      const wave = sin(pose.time * 1.7 - .39 * index + side + p.phase)
      const squeeze = .5 * pressure + .023 * wave
      const spread = thumb ? .642 - squeeze : fan + .015 * wave + (1.5 - index) * (pressure - .1) * .23
      const flex = thumb ? (side > 0 ? -.06 : .08) + .14 * squeeze : curl + squeeze
      pos.copy(points[0]).applyQuaternion(handQ).add(wrist)
      q.copy(handQ).multiply(turn.setFromAxisAngle(across, -spread))
      for (let k = 0; k < joints.length; k++) {
        if (k) {
          pos.add(offset.subVectors(points[k], points[k - 1]).applyQuaternion(q))
          if (thumb) q.multiply(turn.setFromAxisAngle(across, .22))
        }
        // The middle joint follows the knuckle, with a smaller delayed
        // response at the fingertip. Keep the distal pad on the fabric.
        const lag = .02 * sin(pose.time * 2.6 + index * .7 + side)
        const angle = k === 0 ? flex - lag : k === 1 ? flex * .93 + lag : flex * .54 + .5 * lag
        q.multiply(turn.setFromAxisAngle(bend, -side * angle))
        s.set(joints[k], pos, q)
      }
    }
  }
}
