import * as T from 'three'
import { mix, smooth, type Person } from './identity'
import { twoLink } from './actions'
import { pocketSeam } from './phone'
import { buildHead, type Atlas } from './head'
import { ball, pi, rot, sides, sole, type Pose } from './walk'
import { curve, Skin, tint, v } from './skin'

const { sin, cos, abs } = Math
const down = v(0, -1, 0)
function bone(a: T.Vector3, b: T.Vector3, yaw: number) {
  const straight = rot(yaw)
  const local = b.clone().sub(a).normalize().applyQuaternion(rot(-yaw))
  return straight.multiply(new T.Quaternion().setFromUnitVectors(down, local))
}

function sneaker(s: Skin, ankle: number, tip: number, p: Person) {
  const f = p.foot
  // Longitudinal sections. The front of the sole flexes separately at push-off.
  const sections = [
    [-0.073, 0.003, 0, 0.047],
    [-0.07, 0.029, 0, 0.092],
    [-0.055, 0.042, 0, 0.11],
    [-0.028, 0.046, 0, 0.109],
    [0.006, 0.047, 0, 0.103],
    [0.042, 0.046, 0, 0.114],
    [0.063, 0.046, 0, 0.104],
    [0.088, 0.05, 0, 0.084],
    [0.118, 0.054, 0, 0.068],
    [0.13, 0.055, 0, 0.064],
    [0.146, 0.055, 0, 0.062],
    [0.164, 0.052, 0, 0.061],
    [0.184, 0.046, 0.004, 0.056],
    [0.201, 0.032, 0.01, 0.048],
    [0.208, 0.002, 0.023, 0.032],
  ]
  for (const bottom of [true, false]) {
    const c = bottom ? (new T.Color(p.shoe).r < 0.25 ? '#251e1a' : '#e8dbc2') : p.shoe
    s.surface(24, sections.length - 1, (a, i) => {
      const [z, w, lo, hi] = sections[i]
      const thickness = bottom ? 0.023 : Math.max(0.001, hi - lo - 0.018)
      const y =
        lo -
        sole +
        (bottom ? 0 : 0.018) +
        thickness * (0.5 + 0.5 * Math.sign(cos(a)) * abs(cos(a)) ** (bottom ? 0.25 : 0.73))
      return {
        x: -Math.sign(sin(a)) * w * abs(sin(a)) ** 0.57 * f,
        y: y * f,
        z: z * f,
        c: tint(c, bottom && cos(a) > 0.2 ? 0.69 : 1),
        bind: [ankle, tip, smooth(0.12, 0.141, z)],
      }
    })
  }
  for (let i = 0; i < 5; i++) {
    const z = 0.053 + i * 0.011
    const y = curve(sections, z)[3] - sole + 0.001
    s.bar(
      ankle,
      v(-0.024, y, z).multiplyScalar(f),
      v(0.024, y, z + 0.001).multiplyScalar(f),
      0.0026,
      tint(p.shoe, 1.15),
    )
  }
  s.loft(
    ankle,
    [
      [-0.026, 0.038, 0.044],
      [0.07, 0.034, 0.04],
      [0.12, 0.043, 0.046],
    ],
    '#cfc8b8',
  )
}
function leg(s: Skin, p: Person, side: number, pelvis: number) {
  const { thigh, legs, pants, hip, scale: k } = p
  const upper = s.joint(v(side * hip, 0, 0))
  const lower = s.joint(v(side * hip, -thigh, 0))
  const ankle = s.joint(v(side * hip, -legs, 0))
  const tip = s.joint(v(side * hip, -legs - sole * p.foot, ball * p.foot))
  const wide = [0, 3, 4].includes(p.face)
  const hem = wide ? 0.09 : 0.062
  const cloth = k * p.fit * (0.53 + 0.47 * p.size)
  // Hem to hip. More material at the seat, knee and ankle break.
  const section = [
    [0.013, 0.044, 0.044, 0],
    [0.016, hem, 0.077, 0],
    [0.024, hem + 0.002, 0.078, 0],
    [0.038, hem, 0.075, 0],
    [0.061, hem + 0.003, 0.078, -0.003],
    [0.08, hem - 0.003, 0.074, -0.004],
    [0.13, hem, 0.075, -0.007],
    [0.29, wide ? 0.083 : 0.071, 0.083, -0.013],
    [0.42, wide ? 0.083 : 0.069, 0.076, -0.003],
    [0.46, 0.078, 0.082, 0.001],
    [0.49, 0.074, 0.08, 0.003],
    [0.53, 0.078, 0.085, 0.003],
    [0.59, 0.083, 0.089, 0.003],
    [0.7, 0.092, 0.103, 0.005],
    [0.83, 0.099, 0.116, 0.003],
    [0.94, 0.105, 0.129, -0.009],
    [1.04, 0.102, 0.124, -0.012],
    [1.12, 0.079, 0.098, 0],
  ]
  const rows = 54
  const profile = Array.from({ length: rows + 1 }, (_, i) =>
    curve(section, mix(0.013, 1 + 0.144 / legs, i / rows)),
  )
  s.surface(36, rows, (a, i) => {
    const [t, rx, rz, z] = profile[i]
    const fold = 0.029 * sin(7 * a + t * 5 + p.seed) + 0.017 * sin(11 * a - 4 * t) + 0.012 * cos(16 * a)
    const crease =
      (Math.exp(-((t - 0.1) ** 2) / 0.005) + Math.exp(-((t - 0.472) ** 2) / 0.005)) *
      0.042 *
      sin(157 * t + 3 * cos(a) + side)
    const seam = abs(cos(a)) < 0.03
    const r = cloth * (1 + fold + crease + (seam ? 0.009 : 0))
    const x = rx * r * sin(a) - side * smooth(0.72, 1, t) * 0.009
    const y = (t - 1) * legs + 0.006 * sin(a + side) * (1 - smooth(0.02, 0.16, t))
    const color = tint(
      pants,
      (1 + 2 * (fold + crease)) *
        (seam ? 0.75 : 1) *
        (i === 1 ? 0.62 : 1) *
        (1 - 0.22 * smooth(0.88, 1.04, t)),
    )
    const depth = rz * r * cos(a) + z
    if (y < -0.224)
      return { x, y, z: depth, c: color, bind: [upper, lower, 1 - smooth(-thigh - 0.1, -thigh + 0.1, y)] }
    // Each trouser tube opens into half the waistband. Transition to the
    // pelvis bone through the seat so the seam stays joined in a long stride.
    const join = smooth(-0.195, 0.02, y)
    const belt = smooth(0.005, 0.144, y)
    const waist = (p.feminine ? 0.137 : 0.159) * k * p.size
    const half = mix((hip + 0.097 * k) * (0.69 + 0.31 * p.size), waist * 1.035, belt)
    const angle = Math.asin(side * sin(a))
    const arc = Math.max(0, (angle + pi / 3) * 0.6)
    const span = side * (half * sin(arc) - hip - 0.0015)
    const back = cos(a) < 0
    const radius = mix(back ? 0.159 : 0.122, 0.112, belt) * k * (0.66 + 0.34 * p.size)
    const dz = radius * cos(arc) * Math.sign(cos(a)) * smooth(-pi / 2, -pi / 3, angle)
    const inside = smooth(-0.22, -0.95, side * sin(a))
    const blend = mix(join, smooth(-0.186, -0.052, y), inside)
    return { x: mix(x, span, blend), y, z: mix(depth, dz, blend), c: color, bind: [upper, pelvis, blend] }
  })
  sneaker(s, ankle, tip, p)
  return (pose: Pose, i: number) => {
    const { hip, knee, foot } = pose.limbs[i]
    s.set(upper, hip, bone(hip, knee, pose.yaw + side * p.out * 0.55))
    s.set(lower, knee, bone(knee, foot.ankle, pose.yaw + side * p.out * 0.68))
    s.set(ankle, foot.ankle, foot.q)
    s.set(tip, foot.joint, foot.toeQ)
  }
}

function arm(s: Skin, p: Person, side: number, skin: T.Color) {
  const { shoulder, arm, forearm, scale: k, shirt } = p
  const upper = s.joint(v(side * shoulder, p.trunk, 0))
  const lower = s.joint(v(side * shoulder, p.trunk - arm, 0))
  const hand = s.joint(v(side * shoulder, p.trunk - arm - forearm, 0))
  const length = arm + forearm
  const size = k * (0.49 + 0.51 * p.size + 0.17 * p.athletic) * (p.feminine ? 0.93 : 1.03)
  const cuff = [0.56, 0.55, 0.38, 0.87, 0.31, 0.87, 0.87, 0.13][p.outfit % 8]
  const flesh = [
    [-0.12, 0.015, 0.017],
    [-0.04, 0.05, 0.06],
    [0.22, 0.054, 0.059],
    [0.42, 0.046, 0.051],
    [0.55, 0.039, 0.046],
    [0.65, 0.043, 0.049],
    [0.8, 0.034, 0.036],
    [0.96, 0.024, 0.029],
    [1.04, 0.022, 0.027],
  ]
  for (const sleeve of [false, true]) {
    const rows = sleeve ? 30 : 18
    s.surface(24, rows, (a, i) => {
      const t = sleeve ? mix(cuff, -0.132, i / rows) : mix(1.04, Math.max(-0.12, cuff - 0.085), i / rows)
      const [, w, d] = curve(flesh, t)
      const hem = sleeve && i <= 2
      const wrinkle =
        0.023 * sin(6 * a + 11 * t) +
        0.017 * sin(36 * t + 2 * cos(a)) +
        0.018 * sin(72 * t - 3 * sin(a)) * smooth(0.12, 0.57, t)
      const width = sleeve ? (1 + wrinkle) * (hem ? 1.13 : 1) * smooth(-0.139, -0.026, t) : 1
      const extra = sleeve ? (p.face === 7 ? 0.011 : 0.016) : 0
      const x = sin(a) * (w + extra) * size * width - side * 0.018 * smooth(0.04, -0.125, t)
      const z = cos(a) * (d + extra) * size * width
      const y = -t * length
      const c = sleeve
        ? tint(shirt, (hem ? 0.78 : 1) * (1 + wrinkle * 1.8))
        : tint(skin, mix(0.71, 1, smooth(cuff, cuff + 0.058, t)))
      return { x, y, z, c, bind: [upper, lower, 1 - smooth(-arm - 0.068, -arm + 0.068, y)] }
    })
  }
  const h = k * (p.feminine ? 0.93 : 1.04)
  const palm = v(side * shoulder, p.trunk - arm - forearm, 0)
  s.ellipsoid(
    hand,
    v(0, -0.045, 0).multiplyScalar(h),
    v(0.022, 0.059, 0.041).multiplyScalar(h),
    skin,
    rot(0, 0.05, -side * 0.12),
  )
  // Each finger has its own knuckle and middle joint. The little finger
  // folds first in a relaxed hand, while the index stays slightly open.
  const fingers = [0.055, 0.071, 0.08, 0.074].map((length, i) => {
    const base = v(-side * 0.003, -0.081 + 0.006 * Math.abs(i - 2), (i - 1.5) * 0.018).multiplyScalar(h)
    const first = length * 0.54 * h
    const a = s.joint(palm.clone().add(base))
    const b = s.joint(
      palm
        .clone()
        .add(base)
        .add(v(0, -first, 0)),
    )
    s.bar(a, v(0, 0, 0), v(0, -first, 0), 0.0096 * h, skin)
    const end = v(-side * 0.005, -length * 0.46 * h, 0)
    s.bar(b, v(0, 0, 0), end, 0.0084 * h, tint(skin, 0.95))
    return { base, first, end, a, b }
  })
  const thumbBase = s.joint(palm.clone().add(v(0, -0.02, 0.022)))
  const tip = s.joint(palm.clone().add(v(0, -0.058, 0.04)))
  const thumb = { a: thumbBase, b: tip, first: 0.042 * h, end: v(0, -0.034 * h, 0) }
  s.bar(thumbBase, v(0, 0, 0), v(0, -thumb.first, 0), 0.013 * h, skin)
  s.bar(tip, v(0, 0, 0), thumb.end, 0.0105 * h, skin)
  return (pose: Pose, i: number) => {
    const { shoulder, elbow, wrist, upperQ, foreQ, handQ } = pose.limbs[i]
    s.set(upper, shoulder, upperQ)
    s.set(lower, elbow, foreQ)
    s.set(hand, wrist, handQ)
    const { curl, texting, scroll, pinch, slide } = pose.limbs[i]
    // Curl around the two long edges of the case. Keep each middle joint
    // above the glass, and respect the finger lengths of this particular hand.
    const digit = (
      { a, b, first, end }: typeof thumb,
      start: T.Vector3,
      q1: T.Quaternion,
      q2: T.Quaternion,
      index: number,
    ) => {
      if (pinch && pose.phone) {
        const { position, rotation, scale } = pose.phone
        const target =
          index < 0
            ? v(0.047, 0.052, -0.003)
            : v(index ? -0.046 : -0.024, 0.008 + index * 0.017 - slide * 0.035, index ? -0.003 : -0.015)
        target.multiplyScalar(scale).applyQuaternion(rotation).add(position)
        const length = end.length()
        target
          .sub(start)
          .clampLength((first + length) * 0.6, (first + length) * 0.995)
          .add(start)
        const pole = v(index < 0 ? 1 : 0, 0, -1).applyQuaternion(rotation)
        const mid = twoLink(start, target, pole, first, length)
        q1.slerp(new T.Quaternion().setFromUnitVectors(down, mid.clone().sub(start).normalize()), pinch)
        q2.slerp(
          new T.Quaternion().setFromUnitVectors(end.clone().normalize(), target.sub(mid).normalize()),
          pinch,
        )
      }
      s.set(a, start, q1)
      s.set(b, v(0, -first, 0).applyQuaternion(q1).add(start), q2)
    }
    fingers.forEach((finger, index) => {
      const start = finger.base.clone().applyQuaternion(handQ).add(wrist)
      const flex = mix(curl * (1.22 - 0.147 * index), 0.19, texting)
      const q = handQ.clone().multiply(rot(0, (1.5 - index) * 0.038, -side * flex))
      const hook = 0.18 + 0.67 * curl + 0.55 * texting
      digit(finger, start, q, q.clone().multiply(rot(0, 0, -side * hook)), index)
    })
    const root = v(-side * 0.004, -0.022, 0.023)
      .multiplyScalar(h)
      .applyQuaternion(handQ)
      .add(wrist)
    const a = v(-side * 0.012, -0.034, 0.019)
      .lerp(v(0.036, -0.004, 0.02), texting)
      .normalize()
    const b = v(-side * (0.01 + curl * 0.013), -0.032, 0.004)
      .lerp(v(-0.003, -0.03, 0.015 + 0.02 * scroll), texting)
      .normalize()
    digit(
      thumb,
      root,
      handQ.clone().multiply(new T.Quaternion().setFromUnitVectors(down, a)),
      handQ.clone().multiply(new T.Quaternion().setFromUnitVectors(down, b)),
      -1,
    )
  }
}

function clothes(s: Skin, p: Person, base: number, spine: number, top: number, skin: T.Color) {
  const { shirt, scale: k, shoulder, trunk, hip } = p
  const waist = (p.feminine ? 0.137 : 0.159) * k * p.size
  const seat = (hip + 0.095 * k) * (0.69 + 0.31 * p.size)
  const d = k * (0.66 + 0.34 * p.size)
  const belt = p.face === 0 || p.face === 2
  // Slanted pocket openings follow the same hip cross section as the trousers.
  for (const side of sides) {
    const [a, b, c] = pocketSeam(p, side)
    s.bar(base, a, b, 0.005, tint(p.pants, 0.66))
    s.bar(base, b, c, 0.005, tint(p.pants, 0.69))
  }
  if (belt) {
    s.loft(
      base,
      [
        [0.1, waist * 1.132, 0.132 * d],
        [0.135, waist * 1.083, 0.125 * d],
        [0.138, waist * 0.84, 0.1 * d],
      ],
      '#463025',
    )
    s.ellipsoid(base, v(0, 0.121, 0.129 * d), v(0.025, 0.016, 0.005), '#c7a26a')
  }
  const jacket = [0, 3, 5, 6, 8, 10, 12, 16].includes(p.outfit)
  const tuck = [2, 4, 7].includes(p.face)
  const end = tuck ? 0.11 : p.face === 0 ? 0.13 : p.face === 3 ? 0.027 : 0.045
  const profile = [
    [-0.12, seat * 1.14, 0.158, -0.012],
    [0.01, seat * 1.23, 0.18, -0.007],
    [0.107, tuck ? waist : seat * 1.13, 0.149, 0],
    [
      0.13,
      tuck || p.face === 0 ? waist * 1.05 : Math.max(waist * 1.28, seat * 1.092),
      tuck ? 0.104 : 0.145,
      0,
    ],
    [0.162, waist * (jacket ? 1.27 : 1.12), 0.127, 0],
    [0.204, waist * (jacket ? 1.23 : 1.07), 0.121, 0],
    [trunk * 0.53, shoulder * 0.929, 0.127, 0.004],
    [trunk * 0.69, shoulder * 0.98, p.feminine ? 0.144 : 0.13, p.feminine ? 0.018 : 0.004],
    [trunk * 0.82, shoulder * 1.02, 0.127, 0.004],
    [trunk * 0.94, shoulder * 1.12, 0.099, 0],
    [trunk + 0.016, shoulder * 1.029, 0.082, -0.003],
    [trunk + 0.046, shoulder * 0.69, 0.065, -0.007],
    [trunk + 0.073, 0.073, 0.067, 0],
    [trunk + 0.074, 0.043, 0.04, 0],
  ]
  const rows = 38
  const rings = Array.from({ length: rows + 1 }, (_, i) => curve(profile, mix(end, trunk + 0.074, i / rows)))
  const inner = p.face === 5 ? '#303035' : '#f4ead7'
  s.surface(64, rows, (a, i) => {
    const [level, w, depth, dz] = rings[i]
    const t = (level - end) / (trunk + 0.074 - end)
    const seam = abs(sin(a)) < 0.018 && cos(a) > 0
    const open = jacket && cos(a) > 0.91 - 0.12 * smooth(0.62, 0.92, t)
    const fold =
      0.019 * cos(9 * a + level * 5) +
      0.014 * sin(17 * a - 6 * t) +
      0.015 * cos(62 * level + 3 * cos(a)) * (1 - t)
    const radius = (1 + fold) * (open ? 0.9 : 1)
    const x = w * sin(a) * radius * (tuck ? 1 - 0.28 * smooth(0.19, 0.1, level) : 1)
    const belly = Math.exp(-(((level - 0.188) / 0.128) ** 2)) * Math.max(0, p.mass) * 0.053
    const chest = smooth(0.23, 0.35, level) * smooth(0.5, 0.4, level) * p.athletic * 0.018
    const z = dz + depth * d * radius * cos(a) + (belly + chest) * Math.max(0, cos(a)) ** 2
    const y = level + 0.005 * sin(a * 4 + 0.6) * (1 - t)
    const edge = abs(cos(a) - (0.91 - 0.12 * smooth(0.62, 0.92, t))) < 0.04
    const c = tint(
      open ? inner : shirt,
      (1 + fold * 2.4) * (i === 0 ? 0.66 : 1) * (jacket && edge ? 0.7 : !jacket && seam ? 0.85 : 1),
    )
    if (level < trunk * 0.34) return { x, y, z, c, bind: [base, spine, smooth(0, trunk * 0.34, level)] }
    return { x, y: y - trunk * 0.34, z, c, bind: [spine, top, smooth(trunk * 0.34, trunk * 0.9, level)] }
  })
  // Join the hem to the waistband on cropped jackets.
  s.loft(
    base,
    [
      [0.098, waist, 0.096 * d],
      [0.135, waist * 0.99, 0.108 * d],
      [0.172, waist * 0.96, 0.105 * d],
    ],
    jacket ? inner : shirt,
  )
  // Collar and neck
  s.loft(
    top,
    [
      [0.012, 0.052, 0.06],
      [0.061, 0.055, 0.056, 0.009],
      [0.137, 0.053, 0.054, 0.021],
      [0.161, 0.05, 0.045, 0.021],
    ],
    tint(skin, 0.86),
  )
  s.loft(
    top,
    [
      [0.035, 0.077, 0.082],
      [0.065, 0.078, 0.074],
      [jacket ? 0.098 : 0.076, 0.069, 0.068],
      [jacket ? 0.1 : 0.078, 0.053, 0.055],
    ],
    tint(shirt, 0.81),
  )
  if (jacket)
    for (const side of sides) {
      s.ellipsoid(
        top,
        v(0.083 * side, -0.019, 0.079 * d),
        v(0.032, 0.089, 0.013),
        tint(shirt, 1.07),
        rot(side * 0.28, -0.4, -side * 0.19),
      )
      for (let i = 0; i < 3; i++)
        s.ellipsoid(top, v(0.095 * side, -0.104 - i * 0.06, 0.111 * d), v(0.006, 0.006, 0.004), '#aa8b66')
    }
  if (p.bag) {
    s.ellipsoid(top, v(0, -0.145, -0.146), v(0.145, 0.197, 0.088), '#392e2b')
    s.ellipsoid(top, v(0, -0.206, -0.222), v(0.124, 0.122, 0.035), '#4d403a')
    for (const side of sides) {
      const x = 0.135 * side
      s.bar(top, v(x, -0.172, -0.166), v(x, 0.064, -0.024), 0.021, '#42342d')
      s.bar(top, v(x, 0.064, -0.024), v(x, -0.108, 0.145), 0.018, '#42342d')
      s.bar(top, v(x, -0.108, 0.145), v(0.195 * side, -0.27, 0.01), 0.017, '#42342d')
    }
  }
}

export function makePerson(p: Person, atlas: Atlas) {
  const s = new Skin()
  const skin = atlas(p.face, 0.2, 0.56)
  const base = s.joint(),
    spine = s.joint(v(0, p.trunk * 0.34, 0)),
    top = s.joint(v(0, p.trunk, 0)),
    head = s.joint()
  clothes(s, p, base, spine, top, skin)
  buildHead(s, head, p, atlas, skin)
  const legs = sides.map((side) => leg(s, p, side, base))
  const arms = sides.map((side) => arm(s, p, side, skin))
  const mesh = s.mesh()
  return {
    mesh,
    update(a: Pose) {
      s.set(base, a.pelvis, a.pelvisQ)
      s.set(spine, a.spine, a.pelvisQ.clone().slerp(a.chestQ, 0.52))
      s.set(top, a.chest, a.chestQ)
      s.set(head, a.head, a.headQ)
      legs.forEach((update, i) => update(a, i))
      arms.forEach((update, i) => update(a, i))
    },
    dispose() {
      mesh.skeleton.dispose()
      mesh.geometry.dispose()
      mesh.material.dispose()
    },
  }
}
