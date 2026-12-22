import { mix, smooth, type Person } from './identity'
import { curve, Skin, tint, v, type SurfacePoint, type Tone } from './skin'
import { pi, sides } from './walk'

const { sin, cos, abs } = Math
const capRows = 16

// One inset sleeve per side. The same curve is sampled along the edge
// of the chest panel and around the sleeve, including the underarm.
function armhole(p: Person, u: number) {
  const h = (1 - cos(pi * u)) / 2
  return {
    x: p.socket - p.sleeve * (0.026 + 0.012 * sin(pi * u) - 0.017 * h),
    y: mix(-0.143, 0.027, h) * p.sleeve,
    z: 0.079 * p.sleeve * sin(pi * u),
  }
}

export function sleeve(
  s: Skin,
  p: Person,
  side: number,
  clavicle: number,
  upper: number,
  lower: number,
  skin: Tone,
) {
  const { arm, forearm, sleeve: size, shirt } = p
  const length = arm + forearm
  // A short cuff leaves room for the elbow to fold up to the ear.
  const cutLength = p.outfit === 24 ? 0.375 : [0.59, 0.6, 0.4, 0.94, 0.35, 0.94, 0.94, 0.306][p.outfit % 8]
  const cuff = cutLength * length
  const cut = Math.min(cuff - 0.014 * size, 0.181 * size)
  const flesh = [
    [0.19, 0.053, 0.059],
    [0.39, 0.048, 0.054],
    [0.55, 0.038, 0.045],
    [0.65, 0.042, 0.048],
    [0.8, 0.034, 0.036],
    [0.96, 0.024, 0.029],
    [1.04, 0.022, 0.027],
  ]
  const widths = (distance: number, cloth: boolean) => {
    const [, w, d] = curve(flesh, distance / length)
    const ease = cloth ? (p.jacket ? 0.014 : 0.01) * p.fit : 0
    return [(w + ease) * size, (d + ease) * size]
  }
  const join = (y: number): [number, number, number] => [upper, lower, smooth(arm - 0.08, arm + 0.08, y)]
  // A turned wrist exposes the end of the forearm beside the phone.
  s.surface(24, 20, (a, i) => {
    const cap = Math.max(0, 4 - i) * pi / 8
    const y = mix(length, cuff - 0.03, Math.max(0, i - 4) / 16) + 0.024 * size * sin(cap)
    const [w, d] = widths(y, false)
    return {
      x: w * cos(cap) * sin(a),
      y: -y,
      z: d * cos(cap) * cos(a),
      c: tint(skin, mix(0.66, 1, smooth(cuff, cuff + 0.044, y))),
      bind: join(y),
    }
  })
  const rows = Math.ceil((cuff - cut) / 0.01) + 3
  const cap = 12
  s.surface(2 * capRows, rows + cap, (a, i) => {
    const f = cos(a),
      out = side * sin(a)
    if (i > rows) {
      const u = 0.5 + Math.asin(out) / pi
      const edge = armhole(p, u)
      const t = (rows + cap - i) / cap
      const [w, depth] = widths(cut, true)
      // Round over the deltoid, then fall tangent to the upper arm.
      // The shoulder ridge rides the clavicle while the cuff follows the elbow.
      const b = 1 - t
      const span = p.socket + w * out - edge.x
      const path = 1 - b ** 2.35
      const x = side * (edge.x + span * path)
      const y = mix(edge.y, -cut, t * t * (1.5 - 0.5 * t)) - 0.014 * size * t * b * out
      const z =
        mix(Math.sign(f) * edge.z + p.shoulderSet, depth * f, smooth(0, 1, t)) +
        0.007 * size * f * sin(pi * t)
      const follow = smooth(0, 1, t) * (1 - 0.48 * Math.max(0, out) * b)
      const seam = i === rows + cap ? 0.84 : 1
      return {
        x,
        y,
        z,
        c: tint(shirt, seam * (1 - 0.2 * smooth(0.05, -1, out) * b)),
        bind: [clavicle, upper, follow],
      }
    }
    const hem = Math.min(0.019 * size, (cuff - cut) * 0.48)
    const y =
      i < 3 ? cuff - (i === 0 ? 0.002 : i === 1 ? 0 : hem * 0.22) : mix(cuff - hem, cut, (i - 3) / (rows - 3))
    const [w, depth] = widths(y, true)
    const crease = Math.exp(-(((y - arm) / 0.077) ** 2))
    const fold =
      smooth(cut, cut + 0.076, y) *
      (0.016 * cos(7 * a + 8 * y + side) + (0.012 + 0.037 * crease) * sin(129 * y + 3 * f + 2 * sin(a)))
    const r = (1 + fold) * (i === 0 ? 0.68 : i < 3 ? 1.035 : 1)
    return {
      x: w * sin(a) * r,
      y: -y,
      z: depth * f * r,
      c: tint(shirt, (1 + 2 * fold) * (i === 0 ? 0.47 : i < 4 ? 0.87 : 1)),
      bind: join(y),
    }
  }, { rows: [1, 3, rows, rows + cap / 2] })
}

export function garment(s: Skin, p: Person, hem: number, spine: number, top: number, clavicles: number[]) {
  const { shirt, scale: k, trunk, waist, seat, jacket, tucked, depth: d } = p
  const neckline = (front: number) =>
    k * (0.066 - (p.feminine ? 0.048 : 0.039) * front ** 1.65 - 0.003 * front)
  const inner = p.face === 5 ? '#383337' : '#f4ead7'
  const underarm = armhole(p, 0)
  const pit = trunk + underarm.y
  const end = (tucked ? 0.113 : p.face === 3 ? 0.049 : 0.064) * k
  const side = tucked ? waist * 0.94 : seat * 1.056
  const middle = p.midriff
  const profile = [
    [end, side, tucked ? 0.109 : 0.137],
    [end + 0.022 * k, side * (tucked ? 1.048 : 0.991), tucked ? 0.12 : 0.135],
    [0.19 * k, middle, 0.123],
    [mix(0.19 * k, pit, 0.56), mix(middle, underarm.x, 0.65), 0.126],
    [pit, underarm.x, 0.132],
  ]
  const body = 30
  const rows = body + capRows
  const cut = Array.from({ length: body + 1 }, (_, i) => curve(profile, mix(end, pit, i / body)))
  // A single panel runs from the front hem, over the collarbones, down
  // the back. The outer edges meet below the armholes. u spans -1 to 1.
  function panel(u: number, row: number): SurfacePoint {
    const f = row <= rows ? 1 : -1
    const i = Math.min(row, 2 * rows - row)
    const [level, width, depth] = cut[Math.min(body, i)]
    const a = (u * pi) / 2
    const h = Math.max(0, (i - body) / capRows)
    const edge = armhole(p, h)
    const t = sin((h * pi) / 2)
    const x0 = i <= body ? width * sin(a) : edge.x * mix(sin(a), u, smooth(0, 0.61, h))
    const outside = abs(u)
    const rise = mix(0.069 * k, 0.027 * p.sleeve, smooth(0.029 * k, p.socket - 0.009 * p.sleeve, abs(x0)))
    const y0 = i <= body ? level : mix(pit + (trunk + rise - pit) * t, trunk + edge.y, outside ** 5)
    const gather = smooth(0.21 * k, end, y0)
    const front = f > 0
    const bust = smooth(0.22 * k, pit, y0) * smooth(0.9, 0, h)
    const chest = (front ? (p.feminine ? 0.022 : 0.004) + p.athletic * 0.016 : 0.004) * bust
    const belly = front ? 0.046 * Math.max(0, p.mass) * Math.exp(-(((y0 - 0.185 * k) / (0.13 * k)) ** 2)) : 0
    // Leave room for the fuller back of the trousers as the hips turn.
    const seatEase = front || tucked ? 0 : 0.029 * smooth(0.174 * k, end, y0)
    const z0 = ((depth + seatEase) * d + chest + belly) * cos((h * pi) / 2) ** 0.67
    const radius = Math.hypot(z0 * cos(a), edge.z * sin(a))
    const wrinkle =
      (1 - t) *
      (1 - outside ** 6) *
      (0.012 * cos(13 * a + 7 * y0 + p.phase) +
        0.006 * sin(22 * a - 9 * y0) +
        (0.003 + 0.027 * gather) * sin(92 * y0 + 4.6 * sin(2 * a + p.phase) + f)) *
      p.fit
    const x = x0 * (1 + wrinkle)
    // Drop the neckline to the sternal notch in front. Leave space for
    // the upper trapezius behind it and sweep the seams back to the sockets.
    let y = y0 + 0.006 * gather * sin(4 * a + p.phase + f * cos(a))
    const set = p.shoulderSet * smooth(0.2 * k, pit, level) * (0.5 + 0.5 * outside ** 2)
    const collarbone = Math.exp(-(((y0 - trunk + 0.016 * k - 0.16 * abs(x)) / (0.022 * k)) ** 2))
    const relief = (front ? 0.005 * collarbone : 0.008 * bust) * k * sin(2 * a) ** 2
    const z = f * (radius * (1 + wrinkle) + relief) + set
    if (h > 0) {
      const distance = Math.hypot(x, z + 0.006 * k)
      const facing = Math.max(0, z + 0.006 * k) / Math.max(distance, 0.0001)
      const dr = distance - p.neckRadius * (1.04 + 0.26 * facing)
      const target = trunk + neckline(facing) - 0.011 * k - Math.max(0, dr - 0.01 * k) * 0.74
      y = mix(y, target, smooth(0.048 * k, 0.017 * k, dr) * smooth(0.18, 0.74, t) * (1 - outside ** 8))
    }
    const c = tint(shirt, (1 + 2.6 * wrinkle) * (i < 2 ? 0.87 : 1) * (outside === 1 ? 0.84 : 1))
    const mid = trunk * 0.34
    if (y0 < mid) return { x, y, z, c, bind: [hem, spine, smooth(end, mid, y0)] }
    const upper = pit - 0.042 * k
    if (y0 < upper) return { x, y: y - mid, z, c, bind: [spine, top, smooth(mid, upper, y0)] }
    const sleeveWeight = smooth(upper, pit, y0) * smooth(0.35, 1, outside)
    return { x, y: y - trunk, z, c, bind: [top, clavicles[u < 0 ? 0 : 1], sleeveWeight] }
  }
  // Keep the edges of an open jacket on dedicated columns. The folded
  // placket and the inset shirt deform with exactly the same weights.
  function front(col: number, row: number) {
    const n = abs(col)
    const v = Math.min(row, 2 * rows - row)
    const open = 0.165 + 0.195 * smooth(15, rows, v) + 0.045 * smooth(11, 0, v)
    const u =
      n < 5
        ? (n / 4) * open
        : n === 5
          ? open + 0.005
          : n === 6
            ? open + 0.016
            : mix(open + 0.078, 1, (n - 7) / 17)
    const point = panel(Math.sign(col) * u, row)
    if (row >= rows || n > 7) return point
    const lapel = smooth(body - 7, rows - 6, row)
    const lift = k * smooth(rows, rows - 4, row)
    if (n <= 4) {
      point.c = tint(inner, (n === 4 ? 0.62 : 0.95) * (0.96 + 0.04 * cos(15 * u + row * 0.29)))
      point.z -= 0.01 * lift
    } else {
      point.c = tint(shirt, n === 5 ? 0.57 : n === 6 ? 1.14 : 0.93)
      point.z += lift * (n === 5 ? 0.002 : 0.009 + 0.009 * lapel)
    }
    return point
  }
  // The two halves of the armhole span exactly two sleeve quadrants.
  // Keep them in step even on the coarsest mesh, and retain the lapel fold.
  const seams = [1, body, rows - capRows / 2, rows, rows + capRows / 2, 2 * rows - body, 2 * rows - 1]
  if (jacket) {
    s.panel(48, 2 * rows, (j, row) => front(j - 24, row), {
      rows: seams, columns: [17, 18, 19, 20, 24, 28, 29, 30, 31],
    })
    for (let i = 5; i <= body; i += 7) {
      const { x, y, z, bind } = front(7, i)
      s.ellipsoid(
        bind,
        v(x, y, z + 0.001),
        v(0.0055, 0.0055, 0.003),
        p.face === 5 ? '#6b584b' : '#ab8c68',
        undefined,
        8,
      )
    }
  } else s.panel(40, 2 * rows, (j, row) => panel(j / 20 - 1, row), { rows: seams })

  if (p.bag) {
    const pack = p.outfit % 2 ? '#413732' : '#302f31'
    // Leave a channel for the elbow when it draws back past the ribs.
    const halfWidth = Math.min(0.14 * k, p.socket - 0.048 * p.sleeve)
    const rounded = (x: number) => Math.sign(x) * abs(x) ** 0.55
    for (const pocket of [false, true]) {
      const outline = pocket
        ? [
            [-0.326, 0],
            [-0.323, 0.85],
            [-0.302, 1],
            [-0.201, 1],
            [-0.174, 0.88],
            [-0.17, 0],
          ]
        : [
            [-0.354, 0],
            [-0.35, 0.8],
            [-0.319, 1],
            [-0.134, 0.98],
            [-0.06, 0.88],
            [-0.017, 0.65],
            [0.004, 0.35],
            [0.008, 0],
          ]
      s.surface(32, outline.length - 1, (a, i) => {
        const [height, width] = outline[i]
        const seam = pocket ? i === 4 : abs(cos(a) + 0.38) < 0.02
        return {
          x: rounded(sin(a)) * width * halfWidth * (pocket ? 0.87 : 1),
          y: height * k,
          z:
            -0.107 * d +
            k *
              (pocket ? -0.139 + 0.026 * width * rounded(cos(a)) : -0.056 + 0.077 * width * rounded(cos(a))),
          c: tint(pack, seam ? 0.48 : pocket ? 1.28 : 1),
          bind: top,
        }
      }, { rows: [1, 2, outline.length - 2] })
    }
    // Trace both straps over the actual shoulder surface and around the
    // ribs. Keep the padding soft and thin at the stitched edges.
    for (const side of sides) {
      const strap = (j: number, row: number) => {
        const h = abs(rows - row)
        const rim = j / 4 - 1
        const around = smooth(14, 29, h)
        const u = side * (0.72 - 0.21 * smooth(2, 16, h) + 0.49 * around) + 0.12 * rim * (1 - 0.6 * around)
        const part = panel(u, row)
        const depth = (0.011 + 0.007 * (1 - rim ** 2) - 0.014 * rim ** 6) * k
        part.y += depth * smooth(12, 0, h)
        part.z += depth * Math.sign(rows - row) * smooth(0, 6, h) * (1 - around)
        part.x += side * (depth * around - 0.026 * k * smooth(23, 29, h))
        part.c = tint(pack, abs(rim) === 1 ? 0.58 : 1.11 - 0.21 * rim ** 2)
        return part
      }
      s.panel(8, 58, (j, i) => strap(j, i + rows - 29))
    }
  }
  // Ribbed binding cups the sloping base of the neck. Its inner edge
  // is sized to the neck and its outer lip rolls onto the shirt.
  s.surface(64, 5, (a, i) => {
    const front = Math.max(0, cos(a))
    const rim = neckline(front)
    const rx = p.neckRadius * (1.04 + 0.14 * front)
    const rz = p.neckRadius * (1.14 + 0.16 * front)
    const edge = [0.018, 0.014, 0.012, 0.009, 0.004, -0.009][i] * k
    return {
      x: (rx + edge) * sin(a),
      y: rim + k * [-0.036, -0.015, -0.01, -0.002, 0, -0.008][i],
      z: (rz + edge) * cos(a) - 0.006 * k,
      c: tint(jacket ? inner : shirt, [0.92, 0.83, 0.91, 0.98, 0.82, 0.42][i]),
      bind: top,
    }
  }, { rows: [1, 3, 4] })
}
