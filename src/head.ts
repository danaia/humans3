import { Color, Vector3 } from 'three'
import { clamp, mix, seededRandom, smooth, type Person } from './identity'
import { curve, Skin, tint, v } from './skin'
import { pi, rot, sides } from './walk'

export async function portraits() {
  const image = new Image()
  image.src = '/faces.jpg'
  await image.decode()
  const canvas = document.createElement('canvas')
  const w = (canvas.width = image.width),
    h = (canvas.height = image.height)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0)
  const rgb = ctx.getImageData(0, 0, w, h).data
  return (face: number, u: number, t: number) => {
    const i =
      4 *
      (Math.floor((((face % 4) + clamp(u, 0.01, 0.99)) * w) / 4) +
        w * Math.floor(((Math.floor(face / 4) + clamp(t, 0.01, 0.99)) * h) / 2))
    return new Color(rgb[i] / 255, rgb[i + 1] / 255, rgb[i + 2] / 255).convertSRGBToLinear()
  }
}
export type Atlas = Awaited<ReturnType<typeof portraits>>

// Jaw, cheeks, temples and cranium. The first value is height relative to
// the base of the skull. Front and rear depths are independent.
const skull = [
  [-0.097, 0.001, 0.051, 0.049],
  [-0.093, 0.023, 0.078, 0.018],
  [-0.082, 0.042, 0.085, -0.013],
  [-0.066, 0.055, 0.084, -0.04],
  [-0.042, 0.063, 0.087, -0.061],
  [-0.012, 0.071, 0.089, -0.083],
  [0.022, 0.073, 0.087, -0.097],
  [0.038, 0.074, 0.095, -0.101],
  [0.068, 0.074, 0.092, -0.098],
  [0.094, 0.066, 0.075, -0.083],
  [0.114, 0.046, 0.047, -0.062],
  [0.124, 0.002, -0.002, -0.009],
]
const gaussian = (x: number) => Math.exp(-x * x)
const { cos, sin, abs } = Math
export function buildHead(s: Skin, j: number, p: Person, atlas: Atlas, skin: Color) {
  const { face, hair } = p
  const rng = seededRandom(p.seed + 2031)
  const k = p.scale ** 0.55 * (p.feminine ? 1.025 : 1.04)
  const width = k * (0.964 + 0.07 * rng() + 0.06 * p.mass)
  const color = new Color(hair)
  const rows = 92,
    cols = 144
  const pupil = [0.3, 0.26, 0.27, 0.31, 0.3, 0.27, 0.29, 0.29][face]
  const lip = [0.85, 0.82, 0.83, 0.85, 0.86, 0.84, 0.86, 0.87][face]
  const profile = Array.from({ length: rows + 1 }, (_, i) => curve(skull, mix(-0.097, 0.124, i / rows)))
  s.surface(cols, rows, (a, i) => {
    const [y, rx, front, back] = profile[i]
    const x = rx * sin(a)
    const ax = abs(x)
    const f = cos(a)
    let z = mix(back, front, (1 + f) * 0.5)
    let c = skin
    if (f > 0) {
      // Shape eye sockets, cheekbones, nasal bridge, nostrils, lips and chin.
      const eye = gaussian((ax - 0.031) / 0.02)
      z += 0.008 * sin(a) ** 2 * f
      z +=
        f *
        (0.01 * gaussian((ax - 0.037) / 0.023) * gaussian((y + 0.009) / 0.021) -
          0.006 * eye * gaussian((y - 0.013) / 0.011) +
          0.003 * eye * gaussian((y - 0.029) / 0.009) +
          0.015 * gaussian(x / 0.009) * gaussian(y / 0.026) +
          0.016 * gaussian(x / 0.01) * gaussian((y + 0.018) / 0.009) +
          0.009 * gaussian((ax - 0.012) / 0.006) * gaussian((y + 0.023) / 0.005) +
          0.005 * gaussian(x / 0.024) * gaussian((y + 0.051) / 0.008))
      const t = mix(pupil, lip, (0.012 - y) / 0.065)
      c = skin
        .clone()
        .lerp(
          atlas(face, 0.5 + x / 0.118, t),
          smooth(0.0, 0.46, f) * smooth(0.066, 0.052, ax) * smooth(-0.087, -0.07, y) * smooth(0.079, 0.05, y),
        )
    }
    return { x: x * width, y: k * y, z: z * k, c: tint(c, 0.75 + 0.25 * smooth(-0.098, -0.064, y)), bind: j }
  })
  for (const side of sides) {
    const ear = v(side * 0.073, -0.002, -0.005).multiplyScalar(k)
    s.ellipsoid(j, ear, v(0.01, 0.03, 0.017).multiplyScalar(k), skin, rot(0, -0.17, -side * 0.16))
    s.ellipsoid(j, ear.clone().add(v(side * 0.007, 0, 0.001)), v(0.004, 0.017, 0.008), tint(skin, 0.57))
    if (p.feminine) {
      for (let i = 0; i < 12; i++) {
        const point = (a: number) =>
          v(side * 0.078, -0.039 + 0.014 * sin(a), -0.001 + 0.014 * cos(a)).multiplyScalar(k)
        s.bar(j, point((i * pi) / 6), point(((i + 1) * pi) / 6), 0.0017, '#e9b961')
      }
    }
  }
  if (p.glasses) {
    const frame = face === 0 ? '#231d1c' : '#48392c'
    for (const side of sides) {
      const q = rot(side * 0.26, -0.12, side * 0.08)
      const center = v(0.034 * side, 0.013, 0.094).multiplyScalar(k)
      s.ellipsoid(j, center, v(0.034, 0.023, 0.006), frame, q, 20)
      s.ellipsoid(j, center.clone().add(v(0.001 * side, 0, 0.003)), v(0.03, 0.019, 0.005), '#29272b', q, 20)
      s.bar(
        j,
        v(0.064 * side, 0.024, 0.083).multiplyScalar(k),
        v(0.077 * side, 0.019, -0.014).multiplyScalar(k),
        0.003,
        frame,
      )
    }
    s.bar(
      j,
      v(-0.012, 0.019, 0.098).multiplyScalar(k),
      v(0.012, 0.019, 0.098).multiplyScalar(k),
      0.003,
      frame,
    )
  }
  const long = p.outfit < 8 ? face === 3 || face === 4 : p.feminine && p.outfit % 2 === 1
  function lock(a: number, b: number) {
    const start = -0.041 + 0.111 * smooth(-0.56, 0.88, cos(a)) + 0.004 * sin(7 * a) + 0.003 * sin(3 * a)
    const y = mix(start, 0.124, b)
    const [, rx, front, back] = curve(skull, y)
    const bulk = 0.009 + 0.004 * sin(a * 7 + b * 2) + 0.002 * cos(a * 14 - b * 3)
    const radius = bulk * smooth(1, 0.92, b)
    const z = mix(back, front, (cos(a) + 1) / 2)
    return v((rx + radius) * width * sin(a), k * (y + b * bulk), k * (z + radius * cos(a)))
  }
  s.surface(88, 25, (a, i) => {
    const loc = lock(a, Math.max(0, i - 1) / 24)
    if (!i) {
      loc.x *= 0.83
      loc.z *= 0.85
      loc.y += 0.003
    }
    return { ...loc, bind: j, c: tint(color, 0.87 + 0.2 * sin(19 * a) + 0.2 * rng()) }
  })
  const r = face === 4 ? 0.037 : face === 2 ? 0.019 : 0.01
  for (let i = 0; i < (p.curls ? 210 : 62); i++) {
    const a = 2 * pi * rng()
    const b = rng() * 0.98
    const pos = lock(a, 0.055 + 0.935 * b)
    if (p.curls) {
      const scale = r * (0.63 + 0.53 * rng())
      if (face === 4) pos.z -= 0.026
      s.ellipsoid(j, pos, v(scale, scale, scale), tint(color, 0.64 + rng() * 0.71), rot(), 8)
    } else {
      const end = lock(a + 0.2, 0.34 + 0.64 * b)
      const start = lock(a, 0.6 * b)
      const mid = lock(a + 0.16, 0.16 + 0.65 * b).multiplyScalar(1.02)
      const tone = tint(color, 0.78 + 0.52 * rng())
      s.bar(j, start, mid, 0.004, tone)
      s.bar(j, mid, end, 0.004, tone)
    }
  }
  if (long) {
    for (let i = 0; i < 50; i++) {
      const a = mix(1.08, 2 * pi - 1.08, rng())
      const len = face === 4 ? 0.132 : 0.093
      const loc = v(0.081 * sin(a), -0.008, -0.03 + 0.075 * cos(a)).multiplyScalar(k)
      s.ellipsoid(
        j,
        loc,
        v(0.024, len * (0.8 + 0.36 * rng()), 0.033),
        tint(color, 0.75 + rng() * 0.53),
        rot(a, -0.27),
        10,
      )
    }
  }
  if ((face === 0 || face === 7) && !long) {
    const center = v(0, face === 0 ? 0.09 : 0.038, -0.108).multiplyScalar(k)
    for (let i = 0; i < 17; i++) {
      const a = (2 * pi * i) / 17
      s.ellipsoid(
        j,
        new Vector3(0.026 * sin(a), 0.029 * cos(a), 0).add(center),
        v(0.022, 0.021, 0.044),
        tint(color, 0.8 + 0.45 * rng()),
        rot(0.12, -0.35, a),
      )
    }
  }
  if ((face === 6 && p.outfit < 8) || p.outfit === 16) {
    s.ellipsoid(j, v(0, 0.079, -0.008), v(0.101, 0.076, 0.121), '#bba681', rot(), 24)
    s.ellipsoid(j, v(0, 0.071, 0.101), v(0.089, 0.007, 0.075), '#cdba9b', rot(0, 0.15), 24)
  }
}
