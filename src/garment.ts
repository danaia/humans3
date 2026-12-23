import type { hemMotion } from './cloth'
import { fabric } from './fabric'
import { mix, smooth, type Person } from './identity'
import { curve, Skin, tint, v, type SurfacePoint, type Tone } from './skin'
import { pi, sides } from './walk'

const { sin, cos, abs } = Math
const capRows = 16

function textile(p: Person) {
  return p.topStyle === 'puffer' ? fabric.nylon : p.topStyle === 'suit' ? fabric.wool : fabric.cotton
}

// Stitched channels compress the fill on both sides of each seam.
function quilting(height: number) {
  return 0.009 - 0.016 * ((1 + cos((2 * pi * height) / 0.102)) / 2) ** 4
}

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
  elbow: number,
  skin: Tone,
) {
  const { arm, forearm, sleeve: size, shirt } = p
  const length = arm + forearm
  // A short cuff leaves room for the elbow to fold up to the ear.
  const puff = p.topStyle === 'blouse'
  const short = puff || p.topStyle === 'tee'
  const cutLength = short ? (puff ? 0.32 : 0.39) : p.topStyle === 'field' && !p.couple ? 0.72 : 0.965
  const cuff = cutLength * length
  const cut = Math.min(cuff - 0.014 * size, (puff ? 0.112 : 0.165) * size)
  const flesh = [
    [0.19, 0.053, 0.059],
    [0.39, 0.048, 0.054],
    [0.55, 0.038, 0.045],
    [0.65, 0.042, 0.048],
    [0.8, 0.034, 0.036],
    [0.96, 0.024, 0.029],
    [1.04, 0.022, 0.027],
  ]
  const paddedEase = p.padded || (p.couple && p.feminine) ? 0.024 : short ? 0.016 : 0.012
  const widths = (distance: number, cloth: boolean) => {
    const [, w, d] = curve(flesh, distance / length)
    const ease = cloth ? (paddedEase + (puff ? 0.027 : 0)) * p.fit : 0
    return [(w + ease) * size, (d + ease) * size]
  }
  // A ring on the angle bisector retains volume when the forearm folds
  // all the way back towards the ear. Coordinates follow the first joint.
  function join(distance: number): Pick<SurfacePoint, 'y' | 'bind'> {
    const above = distance < arm
    return {
      y: above ? -distance : arm - distance,
      bind: [above ? upper : lower, elbow, smooth(0.085 * size, 0, abs(arm - distance))],
    }
  }
  // The couple’s sculpted wrists already extend inside the cuffs.
  if (!p.couple) s.surface(24, 20, (a, i) => {
    const cap = (Math.max(0, 4 - i) * pi) / 8
    const y = mix(length, cuff - 0.03, Math.max(0, i - 4) / 16) + 0.024 * size * sin(cap)
    const [w, d] = widths(y, false)
    return {
      x: w * cos(cap) * sin(a),
      ...join(y),
      z: d * cos(cap) * cos(a),
      c: tint(skin, mix(0.66, 1, smooth(cuff, cuff + 0.044, y))),
    }
  })
  s.fabric = textile(p)
  const rows = Math.ceil((cuff - cut) / 0.008) + 3
  const cap = 12
  s.surface(
    2 * capRows,
    rows + cap,
    (a, i) => {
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
        const pleats = puff ? 0.004 * cos(11 * a + 2 * t) : 0
        const loft = (puff ? 0.009 + pleats : p.padded ? 0.005 : 0) * size * sin(pi * t)
        const x = side * (edge.x + span * path + loft * out)
        const y = mix(edge.y, -cut, t * t * (1.5 - 0.5 * t)) - 0.014 * size * t * b * out
        const z =
          mix(Math.sign(f) * edge.z + p.shoulderSet, depth * f, smooth(0, 1, t)) +
          (0.007 * size * sin(pi * t) + loft) * f
        const follow = smooth(0, 1, t) * (1 - 0.48 * Math.max(0, out) * b)
        const seam = i === rows + cap ? 0.84 : 1
        return {
          x,
          y,
          z,
          c: tint(shirt, seam * (1 + 35 * pleats * sin(pi * t) - 0.2 * smooth(0.05, -1, out) * b)),
          bind: [clavicle, upper, follow],
        }
      }
      const hem = Math.min((short ? 0.015 : 0.039) * size, (cuff - cut) * 0.48)
      const y =
        i < 3
          ? cuff - (i === 0 ? 0.002 : i === 1 ? 0 : hem * 0.22)
          : mix(cuff - hem, cut, (i - 3) / (rows - 3))
      const [w, depth] = widths(y, true)
      const crease = Math.exp(-(((y - arm) / 0.077) ** 2))
      const fold =
        smooth(cut, cut + 0.076, y) *
        (0.016 * cos(7 * a + 8 * y + side) + (0.012 + 0.037 * crease) * sin(129 * y + 3 * f + 2 * sin(a)))
      const gather = smooth(cuff - hem * 2.2, cuff - hem, y)
      const seam =
        p.topStyle === 'puffer' ? quilting(cuff - y) * smooth(cut, cut + 0.06, y) * (1 - gather) : 0
      const roll = puff ? 0.69 : p.padded ? 0.76 : 1.025
      const ripple = gather * (puff || p.padded ? 0.049 : 0.014) * cos(10 * a + y * 18)
      const r = (1 + fold + ripple + seam / w) * (i === 0 ? 0.53 : i <= 3 ? roll : 1)
      return {
        x: w * sin(a) * r,
        ...join(y),
        z: depth * f * r,
        c: tint(shirt, (1 + 2 * (fold + ripple) + 18 * seam) * (i === 0 ? 0.47 : i <= 3 ? 0.76 : 1)),
      }
    },
    { rows: [1, 3, rows, rows + cap / 2] },
  )
  s.fabric = fabric.none
}

export function garment(
  s: Skin,
  p: Person,
  { hem, fronts }: ReturnType<typeof hemMotion>,
  spine: number,
  top: number,
  head: number,
  clavicles: number[],
) {
  const { shirt, scale: k, trunk, waist, seat, jacket, tucked, depth: d } = p
  const neckline = (front: number) =>
    k * (0.066 - (p.feminine ? 0.048 : 0.039) * front ** 1.65 - 0.003 * front)
  s.fabric = textile(p)
  const suit = p.topStyle === 'suit'
  const quilted = p.topStyle === 'puffer'
  const inner = suit ? '#f4f1ea' : '#e9dfcd'
  const underarm = armhole(p, 0)
  const pit = trunk + underarm.y
  const end = (tucked ? 0.104 : suit ? -0.036 : p.padded ? 0.035 : 0.021) * k
  const side = tucked ? waist * 0.91 : seat * (p.padded ? 1.074 : 1.061)
  const middle = p.midriff
  const profile = [
    [end, side, tucked ? 0.096 : 0.137],
    [end + (tucked ? 0.037 : 0.022) * k, side * (tucked ? 1.045 : 0.991), tucked ? 0.107 : 0.135],
    [0.19 * k, middle, 0.123],
    [mix(0.19 * k, pit, 0.56), mix(middle, underarm.x, 0.65), 0.126],
    [pit, underarm.x, 0.132],
  ]
  const body = 42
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
    const gather = smooth(0.21 * k, end, y0) * (tucked ? smooth(end, 0.166 * k, y0) : 1)
    const front = f > 0
    const bust = smooth(0.22 * k, pit, y0) * smooth(0.9, 0, h)
    const chest = (front ? (p.feminine && !p.age ? 0.022 : 0.004) + p.athletic * 0.016 : 0.004) * bust
    const taper = tucked ? smooth(0.14 * k, 0.21 * k, y0) : 1
    const belly = front
      ? 0.041 * taper * Math.max(0, p.mass) * Math.exp(-(((y0 - 0.185 * k) / (0.13 * k)) ** 2))
      : 0
    // Leave room for the fuller back of the trousers as the hips turn.
    const seatEase = tucked ? 0 : (front ? 0.009 : 0.043) * smooth(0.174 * k, end, y0)
    const z0 = ((depth + seatEase) * d + chest + belly) * cos((h * pi) / 2) ** 0.67
    const radius = Math.hypot(z0 * cos(a), edge.z * sin(a))
    const wrinkle =
      (1 - t) *
      (1 - outside ** 6) *
      (0.012 * cos(13 * a + 7 * y0 + p.phase) +
        0.006 * sin(22 * a - 9 * y0) +
        (0.003 + 0.027 * gather) * sin(92 * y0 + 4.6 * sin(2 * a + p.phase) + f)) *
      p.fit
    const band = p.padded ? smooth(0.048, 0.028, y0 - end) : 0
    const channel = quilted ? quilting(y0 - end - 0.035) * smooth(0.74, 0, h) : 0
    const bulk = (p.padded ? 0.013 * k : 0) * (1 - 0.72 * band) * (1 - t)
    const ease = (channel + bulk) * (1 - outside ** 6) * smooth(end, end + 0.052 * k, y0)
    const x =
      x0 * (1 + wrinkle * (suit ? 0.32 : 1)) +
      sin(a) * (channel * smooth(pit, pit - 0.08, y0) + (p.padded ? 0.011 * sin(pi * band) : 0))
    // Drop the neckline to the sternal notch in front. Leave space for
    // the upper trapezius behind it and sweep the seams back to the sockets.
    let y = y0 + 0.006 * gather * sin(4 * a + p.phase + f * cos(a))
    const set = p.shoulderSet * smooth(0.2 * k, pit, level) * (0.5 + 0.5 * outside ** 2)
    const collarbone = Math.exp(-(((y0 - trunk + 0.016 * k - 0.16 * abs(x)) / (0.022 * k)) ** 2))
    const relief = (front ? 0.005 * collarbone : 0.008 * bust) * k * sin(2 * a) ** 2
    const z = f * (radius * (1 + wrinkle * (suit ? 0.32 : 1)) + relief + ease * cos(a)) + set
    if (h > 0) {
      const distance = Math.hypot(x, z + 0.006 * k)
      const facing = Math.max(0, z + 0.006 * k) / Math.max(distance, 0.0001)
      const dr = distance - p.neckRadius * (1.04 + 0.26 * facing)
      const target = trunk + neckline(facing) - 0.011 * k - Math.max(0, dr - 0.01 * k) * 0.74
      y = mix(y, target, smooth(0.048 * k, 0.017 * k, dr) * smooth(0.18, 0.74, t) * (1 - outside ** 8))
    }
    const c = tint(
      shirt,
      (1 + 3.4 * wrinkle + channel * 22 - band * 0.2) * (i < 2 ? 0.81 : 1) * (outside === 1 ? 0.74 : 1),
    )
    const mid = trunk * 0.34
    if (y0 < mid) return { x, y, z, c, bind: [hem, spine, smooth(end, mid, y0)] }
    const upper = pit - 0.042 * k
    if (y0 < upper) return { x, y: y - mid, z, c, bind: [spine, top, smooth(mid, upper, y0)] }
    const sleeveWeight = smooth(upper, pit, y0) * smooth(0.35, 1, outside)
    return { x, y: y - trunk, z, c, bind: [top, clavicles[u < 0 ? 0 : 1], sleeveWeight] }
  }
  // Keep the edges of an open jacket on dedicated columns. The folded
  // placket can turn away from the inset shirt below the waist.
  function front(col: number, row: number) {
    const n = abs(col)
    const v = Math.min(row, 2 * rows - row)
    const lapel = smooth(21, rows - 10, v)
    const notch = 1 - 0.55 * smooth(2, 0, abs(v - body - 2))
    const facing = suit ? 0.21 * lapel * notch * smooth(rows, body + 4, v) : 0
    const open = suit
      ? 0.006 + 0.27 * smooth(19, rows - 3, v) + 0.13 * smooth(13, 0, v)
      : 0.166 + 0.156 * smooth(21, rows, v) + 0.045 * smooth(11, 0, v)
    const u =
      n < 5
        ? (n / 4) * open
        : n === 5
          ? open + 0.005
          : n === 6
            ? open + 0.016
            : mix(open + 0.078 + facing, 1, (n - 7) / 17)
    const point = panel(Math.sign(col) * u, row)
    if (
      fronts.length &&
      row < rows &&
      n >= 4 &&
      n < 24 &&
      Array.isArray(point.bind) &&
      point.bind[0] === hem
    ) {
      point.bind[0] = fronts[col < 0 ? 0 : 1]
    }
    if (row >= rows || n > 7) return point
    const lift = k * smooth(rows, rows - 4, row)
    if (n <= 4) {
      const insert = suit && row < 19 ? p.pants : inner
      point.c = tint(insert, (n === 4 ? 0.64 : 0.97) * (0.96 + 0.04 * cos(15 * u + row * 0.29)))
      point.z -= (suit ? 0.008 : 0.004) * lift
    } else {
      point.c = tint(shirt, n === 5 ? 0.57 : n === 6 ? 1.14 : 0.93)
      point.z += lift * (n === 5 ? 0.002 : 0.009 + 0.009 * lapel)
      if (suit && n === 7) {
        point.c = tint(shirt, 1.49)
        point.z += 0.012 * lapel * lift
      }
    }
    return point
  }
  // The two halves of the armhole span exactly two sleeve quadrants.
  // Keep them in step even on the coarsest mesh, and retain the lapel fold.
  const seams = [1, body, rows - capRows / 2, rows, rows + capRows / 2, 2 * rows - body, 2 * rows - 1]
  if (jacket) {
    s.panel(48, 2 * rows, (j, row) => front(j - 24, row), {
      rows: seams,
      columns: [16, 17, 18, 19, 20, 24, 28, 29, 30, 31, 32],
    })
    for (let i = suit ? 14 : 5; i <= (suit ? 23 : body); i += 9) {
      const { x, y, z, bind } = front(7, i)
      s.ellipsoid(
        bind,
        v(x, y, z + 0.001),
        v(0.0055, 0.0055, 0.003),
        suit ? '#17171d' : '#695c47',
        undefined,
        8,
      )
    }
  } else s.panel(40, 2 * rows, (j, row) => panel(j / 20 - 1, row), { rows: seams })

  trimmings(s, p, top, panel)
  if (p.hoodUp) raisedHood(s, p, top, head)
  s.fabric = fabric.none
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
      s.surface(
        32,
        outline.length - 1,
        (a, i) => {
          const [height, width] = outline[i]
          const seam = pocket ? i === 4 : abs(cos(a) + 0.38) < 0.02
          return {
            x: rounded(sin(a)) * width * halfWidth * (pocket ? 0.87 : 1),
            y: height * k,
            z:
              -0.107 * d +
              k *
                (pocket
                  ? -0.139 + 0.026 * width * rounded(cos(a))
                  : -0.056 + 0.077 * width * rounded(cos(a))),
            c: tint(pack, seam ? 0.48 : pocket ? 1.28 : 1),
            bind: top,
          }
        },
        { rows: [1, 2, outline.length - 2] },
      )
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
  s.surface(
    64,
    5,
    (a, i) => {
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
    },
    { rows: [1, 3, 4] },
  )
}

// Cross sections from the back of the hood to the drawcord channel, in
// head-local millimetres. The opening projects above the brow and gathers
// at the collar. Turn the fabric back inside the rim for the lining.
function raisedHood(s: Skin, p: Person, top: number, head: number) {
  const mm = p.headScale / 1000
  // Depth, half-width, crown, bottom, forward sweep at the opening.
  const sections = [
    [-138, .2, 8, 7, 0], [-135, 30, 53, -58, 0], [-127, 53, 84, -108, 0],
    [-109, 74, 109, -149, 0], [-83, 89, 129, -172, 0], [-52, 96, 140, -186, 0],
    [-21, 99, 143, -189, 0], [10, 98, 140, -186, .16], [38, 92, 129, -177, .51],
    [53, 87, 117, -170, .81], [57, 85, 114, -169, .89], [60, 86, 113, -168, .93],
    [66, 84, 109, -165, .99], [69, 81, 106, -162, 1], [68, 77, 102, -158, 1],
    [63, 74, 100, -155, .96], [54, 75, 103, -156, .83], [35, 81, 117, -164, .47],
    [5, 87, 129, -173, .12], [-35, 89, 134, -172, 0], [-80, 81, 118, -161, 0],
    [-110, 61, 92, -128, 0], [-125, 35, 60, -70, 0], [-128, .2, 8, 7, 0],
  ]
  const last = sections.length - 1
  const profile = sections.map((r, j) => [j, ...r])
  const rows = Array.from({ length: 2 * last + 1 }, (_, i) => curve(profile, i / 2))
  s.surface(80, rows.length - 1, (a, i) => {
    const [u, depth, width, crown, bottom, sweep] = rows[i]
    const side = cos(a), vertical = sin(a)
    const low = Math.max(0, -vertical)
    const high = Math.max(0, vertical)
    const y = mix(bottom, crown, .5 + .5 * vertical)
    const gather = smooth(-22, -128, y) * smooth(1, 4, u) * smooth(last, last - 4, u)
    const crease = gather * (4 * sin(y * .113 + depth * .054 + side) + 2.3 * cos(y * .19 - depth * .04))
    const x = side * (width + 9 * low + crease)
    const z = depth + sweep * (34 * high ** 3 + 41 * low ** 4 - 12 * low) - crease * low
    const seam = i === 20 || (abs(side) < .001 && (vertical > 0 || u < 7))
    const shade = (seam ? .59 : 1) * mix(1, .38, smooth(13, 16, u)) * (1 + .035 * crease)
    // The crown follows the head. Ease into the shoulders over the neck
    // so a glance down the street twists the cloth without moving the hem.
    return { x: mm * x, y: mm * y, z: mm * z, c: tint(p.shirt, shade),
      bind: [head, top, smooth(-32, -152, y)] }
  }, { rows: [4, 10, 16, 20, 22, 26, 30, 36, 42] })
}

// Sample the same pattern (including its joint weights) for the pocket
// facings, zipper tape and cords. Nothing floats off the chest in a turn.
function trimmings(s: Skin, p: Person, top: number, panel: (u: number, row: number) => SurfacePoint) {
  const { topStyle: style, shirt, scale: k, neckRadius: neck } = p
  const hood = style === 'hoodie'
  const zip = style === 'puffer' || style === 'zip'
  const suit = style === 'suit'
  if (hood || zip || style === 'mock' || p.jacket) {
    // Roll from the outer shoulder back down the inside of the collar.
    const profile = hood
      ? [
          [-0.024, 0.012],
          [-0.012, 0.043],
          [0.014, 0.054],
          [0.03, 0.048],
          [0.05, 0.049],
          [0.056, 0.042],
          [0.051, 0.03],
          [0.012, 0.016],
        ]
      : [
          [-0.028, 0.026],
          [-0.019, 0.023],
          [0.012, 0.015],
          [0.029, 0.016],
          [0.034, 0.012],
          [0.032, 0.006],
          [0.003, 0.004],
        ]
    s.surface(
      48,
      profile.length - 1,
      (a, i) => {
        const front = Math.max(0, cos(a))
        const [height, offset] = profile[i]
        const radius = neck * (1.12 + 0.17 * front) + offset * k
        const drop = (hood ? 0.082 : zip ? 0.032 : p.jacket ? 0.066 : 0.018) * front ** 2
        const back = hood ? Math.max(0, -cos(a)) ** 2 : 0
        const gather = p.hoodUp ? 1 - front : 0
        return {
          x: (radius - .014 * gather * k) * sin(a),
          y: (0.057 + height - drop - .041 * gather - back * (0.035 + 0.085 * smooth(5, 0, i))) * k,
          z: radius * cos(a) - (0.007 + back * (0.048 + 0.017 * sin(i * 0.6))) * k,
          c: tint(suit ? '#f7f4ee' : shirt, i === profile.length - 1 ? 0.29 : i === 1 ? 0.69 : 1),
          bind: top,
        }
      },
      { rows: [1, 3, profile.length - 2] },
    )
  }
  if (suit) {
    // Separate silk face and knot keep a hard edge against the shirt,
    // even when the draw range skips the centre shirt columns.
    s.panel(
      6,
      33,
      (j, i) => {
        const t = j / 3 - 1
        const width = mix(0.09, 0.055, i / 33) * mix(0.08, 1, smooth(0, 12, i))
        const point = panel(t * width, i + 20)
        point.z += (0.004 + 0.003 * (1 - t * t)) * k
        point.c = tint('#22232a', 1.06 - 0.36 * t)
        return point
      },
      { columns: [3], rows: [12, 22, 29] },
    )
    const { x, y, z, bind } = panel(0, 52)
    s.ellipsoid(bind, v(x, y, z + 0.007), v(0.017, 0.021, 0.012), '#292a32')
  }
  if (zip) {
    s.panel(
      4,
      53,
      (j, i) => {
        const point = panel((j - 2) * 0.014, i)
        point.z += (j === 2 ? 0.007 : 0.004) * k
        point.c = tint(shirt, j === 2 ? 1.55 : 0.42)
        return point
      },
      { columns: [1, 2, 3] },
    )
    const { x, y, z, bind } = panel(0, 49)
    s.ellipsoid(bind, v(x, y, z + 0.01), v(0.005, 0.014, 0.003), '#797673', undefined, 8)
  }
  if (hood) {
    // Folded hood fabric settles behind the shoulders.
    if (!p.hoodUp) s.ellipsoid(
      top,
      v(0, -0.039 * k, -0.127 * p.depth),
      v(0.127 * k, 0.102 * k, 0.053 * k),
      tint(shirt, 0.86),
      undefined,
      24,
    )
    s.panel(
      24,
      16,
      (j, i) => {
        const t = j / 12 - 1
        const point = panel(t * (0.5 - 0.19 * smooth(4, 15, i)), i + 6)
        const edge = abs(t) === 1 || i === 0 || i === 16
        point.z += (edge ? 0.004 : 0.012) * k
        point.c = tint(point.c, edge ? 0.53 : 1.11)
        return point
      },
      { rows: [1, 4, 15], columns: [1, 12, 23] },
    )
    for (const side of sides) {
      s.surface(8, 16, (a, i) => {
        const point = panel(side * (0.159 + 0.024 * cos(i * 0.24)), 36 + i)
        point.x += 0.0038 * sin(a) * k
        point.z += k * (0.008 + 0.0038 * cos(a) + 0.007 * smooth(9, 16, i))
        point.c = tint(shirt, i < 2 ? 2.5 : 0.64)
        return point
      })
    }
  }
  if (style === 'field' || suit) {
    for (const side of sides) {
      const start = suit ? 10 : 29
      const height = suit ? 4 : 14
      s.panel(
        10,
        height,
        (j, i) => {
          const point = panel(0.445 * side + (j - 5) * 0.039, start + i)
          const flap = i >= height - 3
          point.z += k * (flap ? 0.015 : 0.008)
          point.c = tint(shirt, j * (10 - j) === 0 || i === 0 || i === height - 3 ? 0.54 : flap ? 1.23 : 1)
          return point
        },
        { rows: [height - 3, height - 2] },
      )
    }
  }
}
