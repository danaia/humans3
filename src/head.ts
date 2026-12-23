import { Color } from 'three'
import { mix, smooth, type Person } from './identity'
import { curve, Skin, tint, v } from './skin'
import { pi, rot, sides } from './walk'
import { dimensions, type Models } from './portrait'

const gaussian = (x: number) => Math.exp(-x * x)
const { cos, sin } = Math
// The throat rises from the sternal notch, narrows under the jaw and
// broadens into the back of the skull. Both attachment points are skinned
// so the jaw can turn and nod without taking the collar along with it.
export function buildNeck(s: Skin, top: number, neck: number, head: number, p: Person, skin: Color) {
  const { scale: k, neckRadius: r, neckRise: base, earRise } = p
  const profile = [
    [-0.01 * k, 1.53, 1.48, -0.006 * k],
    [0.025 * k, 1.31, 1.24, -0.009 * k],
    [base, 1.15, 1.12, -0.008 * k],
    [0.077 * k, 1.0, 1.08, -0.005 * k],
    [earRise - 0.067 * k, 0.92, 1.08, 0.003 * k],
    [earRise - 0.034 * k, 1.035, 1.21, 0.007 * k],
    [earRise + 0.009 * k, 0.95, 1.13, 0.014 * k],
  ]
  const rings = Array.from({ length: 29 }, (_, i) =>
    curve(profile, mix(profile[0][0], profile.at(-1)![0], i / 28)),
  )
  s.surface(48, 28, (a, i) => {
    const [y, rx, rz, center] = rings[i]
    const t = smooth(0, earRise, y)
    // Paired sternocleidomastoid muscles fan from the clavicles to
    // just behind the ears. Keep their relief subtle at rest.
    const band = gaussian((cos(a) - mix(0.94, -0.33, t)) / 0.22)
    const relief = 0.0048 * k * band * sin(pi * t)
    const x = (r * rx + relief) * sin(a)
    const larynx = gaussian(sin(a) / 0.37) * gaussian((t - 0.57) / 0.17) * (p.feminine ? 0.0014 : 0.004)
    // Draw the nape inward under the occipital bone. The jaw and
    // the front of the throat keep their full depth.
    const nape =
      0.245 * r * smooth(earRise - 0.097 * k, earRise - 0.046 * k, y) * smooth(-0.13, -0.97, cos(a))
    const z = center + (r * rz + relief + larynx) * cos(a) + nape
    const shadow = 1 - 0.27 * smooth(0.32, 0.82, t) * smooth(-0.12, 0.78, cos(a))
    const c = tint(skin, shadow * (0.9 + 0.075 * band) * mix(0.69, 1, smooth(0.13, 0.49, t)))
    if (y < base) return { x, y, z, c, bind: [top, neck, smooth(0, base, y)] }
    return { x, y: y - base, z: z - p.neckSet, c, bind: [neck, head, smooth(base, earRise, y)] }
  })
}

export function accessories(s: Skin, j: number, p: Person, data: Models, mouth = j) {
  const { face } = p
  const { sx, sy, sz, cy, cz } = dimensions(p, data)
  const width = sx * 100000,
    k = sy * 100000
  const fitted = (x: number, y: number, z: number) => v(x * width, y * k, z * k)
  const eye = cy + 3500 * sy
  const front = cz + 11100 * sz
  // The fitted surface ends at the lip margins. Back the small opening
  // with a recessed mouth cavity so hair and scenery cannot show through.
  // A narrower backing follows the smoker’s moving lips. Its sides
  // recede behind the corners even when the face is at rest.
  const size = p.smoker ? v(2230 * sx, 1150 * sy, 2760 * sz) : v(3400 * sx, 1550 * sy, 1250 * sz)
  s.ellipsoid(mouth, v(0, cy - 3500 * sy, cz + 8100 * sz), size, '#301718', rot(), p.smoker ? 24 : 10)
  if (p.glasses) {
    const frame = face === 0 ? '#231d1c' : '#48392c'
    for (const side of sides) {
      const q = rot(side * 0.26, -0.12, side * 0.08)
      const center = fitted(0.034 * side, eye / k, front / k)
      s.ellipsoid(j, center, fitted(0.034, 0.023, 0.006), frame, q, 20)
      s.ellipsoid(
        j,
        center.clone().add(v(0.001 * side, 0, 0.003)),
        fitted(0.03, 0.019, 0.005),
        '#29272b',
        q,
        20,
      )
      s.bar(
        j,
        fitted(0.064 * side, eye / k + 0.01, front / k - 0.011),
        fitted(0.077 * side, 0.026, -0.014),
        0.003,
        frame,
      )
    }
    s.bar(
      j,
      fitted(-0.012, eye / k + 0.006, front / k + 0.004),
      fitted(0.012, eye / k + 0.006, front / k + 0.004),
      0.003,
      frame,
    )
  }
  if (p.feminine && !p.age) {
    for (const side of sides) {
      // A hoop hangs from the fitted lobe, just forward of the hair.
      const point = (i: number) =>
        v(
          side * 0.075 * width,
          cy + sy * (-2380 + 1080 * sin((pi * i) / 8)),
          cz + sz * (1280 + 1100 * cos((pi * i) / 8)),
        )
      for (let i = 0; i < 16; i++) s.bar(j, point(i), point(i + 1), 0.00125, '#dbb779')
    }
  }
  if (p.cap) {
    // A fitted band clears the ears. The bill starts at the forehead.
    const band = [
      [0.035, 0.84],
      [0.035, 0.99],
      [0.039, 1],
      [0.046, 1],
      [0.068, 1],
      [0.09, 0.95],
      [0.112, 0.81],
      [0.133, 0.57],
      [0.143, 0.32],
      [0.146, 0],
    ]
    s.surface(48, band.length - 1, (a, i) => {
      const [y, r] = band[i]
      const seam = i < 2 || (i > 2 && cos(6 * a) < -0.99)
      const point = fitted(0.095 * r * sin(a), y + 0.012 * r * cos(a), 0.114 * r * cos(a) - 0.004)
      return { ...point, c: tint('#bba681', seam ? 0.8 : 1), bind: j }
    }, { rows: [1, 2, 4, 5, 6, 7, 8] })
    s.ellipsoid(j, fitted(0, 0.05, 0.105), fitted(0.087, 0.005, 0.071), '#cdba9b', rot(0, 0.09), 24)
  }
}
