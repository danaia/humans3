import { lipContact } from './smoke'
import { embraceHand } from './embraceHands'
import { smokingGrip } from './smokingGrip'
import * as T from 'three'
import { chin, crown, mix, smooth, type Person } from './identity'
import { hemMotion, skirt } from './cloth'
import { fabric } from './fabric'
import { levelFor } from './lod'
import { twoLink } from './actions'
import { buildCallGrip } from './callGrip'
import { glassZ, pocketSeam } from './phone'
import { garment, sleeve } from './garment'
import { accessories, buildNeck } from './head'
import { portrait, type Atlas } from './portrait'
import { ball, pi, rot, sides, sole, type Pose } from './walk'
import { curve, Skin, tint, v, type SurfacePoint } from './skin'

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
    }, { rows: [1, 3, 6, 8, 9, 10, 12, 13] })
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
      [0.042, 0.029, 0.032],
    ],
    p.bottom === 'pleats' ? '#393334' : tint(p.pants, 0.66),
  )
}
function leg(s: Skin, p: Person, side: number, pelvis: number) {
  const { thigh, legs, pants, hip, scale: k } = p
  const upper = s.joint(v(side * hip, 0, 0))
  const lower = s.joint(v(side * hip, -thigh, 0))
  const bend = s.joint(v(side * hip, -thigh, 0))
  const ankle = s.joint(v(side * hip, -legs, 0))
  const tip = s.joint(v(side * hip, -legs - sole * p.foot, ball * p.foot))
  const wide = p.bottom === 'wide'
  const jeans = p.bottom === 'jeans'
  const gathered = p.bottom === 'joggers' || p.bottom === 'cargo'
  const tights = p.bottom === 'pleats'
  const tailored = p.bottom === 'tailored'
  s.fabric = jeans ? fabric.denim : tailored ? fabric.wool : fabric.cotton
  const hem = wide ? 0.094 : gathered ? 0.054 : 0.066
  const cloth = k * p.fit * (0.53 + 0.47 * p.size)
  // Hem to hip. More material at the seat, knee and ankle break.
  const section = [
    [0.013, 0.044, 0.044, 0],
    [0.016, hem, 0.077, 0],
    [0.024, hem + 0.002, 0.078, 0],
    [0.038, hem, 0.075, 0],
    [0.061, gathered ? 0.079 : hem + 0.003, 0.078, -0.003],
    [0.08, gathered ? 0.083 : hem - 0.003, 0.074, -0.004],
    [0.13, gathered ? 0.08 : hem, 0.075, -0.007],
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
  const patternScale = p.age ? k : 1
  const rows = 54
  const profile = Array.from({ length: rows + 1 }, (_, i) =>
    curve(section, mix(0.013, 1 + 0.144 * patternScale / legs, i / rows)),
  )
  // The spline clamps at the waistband. Stop at its first endpoint so
  // a lower-detail strip can't sample a repeated row with no normal.
  const last = profile.findIndex(([t]) => t >= section.at(-1)![0])
  const trouser = (a: number, i: number): SurfacePoint => {
    const [t, rx, rz, z] = profile[i]
    const fold = 0.029 * sin(7 * a + t * 5 + p.seed) + 0.017 * sin(11 * a - 4 * t) + 0.012 * cos(16 * a)
    const crease =
      (Math.exp(-((t - 0.1) ** 2) / 0.005) + Math.exp(-((t - 0.472) ** 2) / 0.005)) *
      0.042 *
      sin(157 * t + 3 * cos(a) + side)
    const seam = abs(cos(a)) < 0.03
    const press = tailored ? 0.063 * abs(cos(a)) ** 64 : 0
    const taper = tights ? mix(0.54, 0.71, smooth(0.05, 0.36, t)) : gathered ? 1.045 : 1
    const whiskers = jeans ? 0.021 * smooth(0.61, 0.82, t) * smooth(0.96, 0.81, t) *
      sin(112 * t + side * sin(a) * 6) * Math.max(0, cos(a)) : 0
    const rumple = (fold + crease) * (tights ? 0.15 : tailored ? 0.36 : 1.24) + whiskers
    const r = cloth * taper * (1 + rumple + press + (seam ? 0.018 : 0))
    const x = rx * r * sin(a) - side * smooth(0.72, 1, t) * 0.009
    const y = (t - 1) * legs + 0.006 * sin(a + side) * (1 - smooth(0.02, 0.16, t))
    const color = tint(
      tights ? '#393334' : pants,
      (1 + 3 * rumple + (jeans ? 0.32 * sin(pi * t) ** 2 * cos(a) ** 4 : 0)) *
        (gathered && t < 0.065 ? 0.66 : jeans && i === 2 ? 1.44 : 1) *
        (seam ? 0.75 : 1) *
        (i === 1 ? 0.62 : 1) *
        (1 - 0.22 * smooth(0.88, 1.04, t)),
    )
    const depth = rz * r * cos(a) + z
    // End the stocking under the lining. Continuing it to the waist
    // would expose the hidden upper tube when a folded hip closes.
    if (tights && y > -0.26) {
      const cap = mix(1, 0.02, smooth(-0.235 * k, -0.16 * k, y))
      return { x: x * cap, y, z: depth * cap, c: color, bind: upper }
    }
    if (y < -0.224 * patternScale) {
      const distance = y + thigh
      const w = smooth(0.109 * k, 0, abs(distance))
      return { x, y: distance < 0 ? distance : y, z: depth, c: color, bind: [distance < 0 ? lower : upper, bend, w] }
    }
    // Each trouser tube opens into half the waistband. Transition to the
    // pelvis bone through the seat so the seam stays joined in a long stride.
    const join = smooth(-0.195, 0.02, y / patternScale)
    const belt = smooth(0.005, 0.144, y / patternScale)
    const half = mix(p.seat + 0.002 * k, p.waist * 1.035, belt)
    const angle = Math.asin(side * sin(a))
    const arc = Math.max(0, (angle + pi / 3) * 0.6)
    const span = side * (half * sin(arc) - hip - 0.0015)
    const back = cos(a) < 0
    const radius = mix(back ? 0.159 : 0.122, 0.112, belt) * p.depth
    const dz = radius * cos(arc) * Math.sign(cos(a)) * smooth(-pi / 2, -pi / 3, angle)
    const inside = smooth(-0.22, -0.95, side * sin(a))
    const blend = mix(join, smooth(-0.186, -0.052, y / patternScale), inside)
    return { x: mix(x, span, blend), y, z: mix(depth, dz, blend), c: color, bind: [upper, pelvis, blend] }
  }
  const end = tights ? profile.findIndex(([t]) => (t - 1) * legs >= -0.16 * k) : last
  s.surface(36, end, trouser, { rows: [1, 2, 4, 6, 21, 22, 23, 25, 38, 46].filter(i => i < end) })
  if (jeans) {
    // The pocket tip and topstitch follow the transition into the seat.
    s.panel(8, 8, (j, i) => {
      const u = j / 4 - 1
      const point = trouser(pi + 0.63 * u, i + 38)
      point.y += 0.026 * abs(u) * (1 - i / 8)
      point.z -= k * (i === 8 ? 0.009 : 0.005)
      point.c = tint(pants, i === 0 || abs(u) === 1 ? 0.58 : i === 7 ? 1.48 : 1.06)
      return point
    }, { rows: [1, 7], columns: [1, 4, 7] })
  }
  if (p.bottom === 'cargo') {
    s.panel(10, 10, (j, i) => {
      const a = side * pi / 2 + (j - 5) * 0.15
      const point = trouser(a, i + 29)
      const rim = i === 0 || i === 10 || j === 0 || j === 10
      const thickness = (rim ? 0.005 : i >= 8 ? 0.033 : 0.024) * k
      point.x += sin(a) * thickness
      point.z += cos(a) * thickness
      point.c = tint(pants, rim || i === 7 ? 0.5 : i >= 8 ? 1.32 : 1)
      return point
    }, { rows: [1, 7, 8], columns: [1, 5, 9] })
  }
  s.fabric = fabric.none
  sneaker(s, ankle, tip, p)
  return (pose: Pose, i: number) => {
    const { hip, knee, kneeYaw, foot } = pose.limbs[i]
    const thighQ = bone(hip, knee, kneeYaw)
    const shinQ = bone(knee, foot.ankle, kneeYaw)
    s.set(upper, hip, thighQ)
    s.set(lower, knee, shinQ)
    s.set(bend, knee, thighQ.slerp(shinQ, 0.5))
    s.set(ankle, foot.ankle, foot.q)
    s.set(tip, foot.joint, foot.toeQ)
  }
}

// Sections in millimetres along the thumb from its interphalangeal joint.
// Keep the pad tangent to the glass 17 mm past the joint. Blend the skin
// across the bend so it keeps a continuous silhouette during a flick.
function makeThumb(s: Skin, palm: T.Vector3, side: number, h: number, skin: T.Color) {
  const mm = h / 1000
  const first = 42 * mm
  const root = palm.clone().add(v(0, -0.02, 0.022))
  const a = s.joint(root)
  const b = s.joint(root.clone().add(v(0, -first, 0)))
  const sections = [
    [-54, 0.2, 0.2], [-48, 11, 12], [-38, 15, 16], [-28, 14, 15], [-16, 12, 12],
    [-8, 10.4, 11], [-3, 12, 12], [1, 12, 12], [5, 10, 10.4], [9, 9.3, 10],
    [14, 9.8, 10.3], [17, 10, 10.6], [22, 9.9, 10.5], [27, 9.4, 9.6],
    [31, 7.9, 8.1], [34, 4.6, 5.3], [35, 0.2, 0.2],
  ]
  s.surface(16, sections.length - 1, (angle, i) => {
    const [d, depth, width] = sections[sections.length - 1 - i]
    const shade = d === 5 || d === -3 ? 0.91 : 1
    return {
      x: (sin(angle) * depth + side * 0.5) * mm,
      y: -first - d * mm,
      z: cos(angle) * width * mm,
      c: tint(skin, shade),
      bind: [a, b, smooth(-11, 10, d)],
    }
  })
  const nail = skin.clone().lerp(new T.Color('#ecc0b4'), 0.47)
  s.panel(8, 6, (j, i) => {
    const u = j / 4 - 1
    const d = mix(16 + 2.5 * u * u, 31 - 1.8 * u * u, i / 6)
    const [, depth, width] = curve(sections, d)
    const z = u * (6.7 - 0.85 * (i / 3 - 1) ** 2)
    const x = depth * Math.sqrt(1 - (z / width) ** 2) - 0.32
    return { x: -side * x * mm, y: -d * mm, z: -side * z * mm, c: tint(nail, i === 6 ? 1.2 : 1), bind: b }
  })
  return { a, b, first, end: v(0, -34 * mm, 0) }
}

function arm(s: Skin, p: Person, side: number, skin: T.Color, clavicle: number, calling: boolean) {
  const { socket: shoulder, arm, forearm, scale: k } = p
  const upper = s.joint(v(side * shoulder, p.trunk, 0))
  const lower = s.joint(v(side * shoulder, p.trunk - arm, 0))
  const palm = v(side * shoulder, p.trunk - arm - forearm, 0)
  const hand = s.joint(palm)
  const bend = s.joint(v(side * shoulder, p.trunk - arm, 0))
  sleeve(s, p, side, clavicle, upper, lower, bend, skin)
  const updateArm = (pose: Pose, i: number) => {
    const { shoulder, clavicleQ, elbow, wrist, upperQ, foreQ, handQ } = pose.limbs[i]
    s.set(clavicle, pose.chest, clavicleQ)
    s.set(upper, shoulder, upperQ)
    s.set(lower, elbow, foreQ)
    s.set(bend, elbow, upperQ.clone().slerp(foreQ, 0.5))
    s.set(hand, wrist, handQ)
  }
  if (p.couple) {
    const fingers = embraceHand(s, hand, palm, p, side, skin)
    return (pose: Pose, i: number) => {
      updateArm(pose, i)
      fingers(pose, i)
    }
  }
  if (p.smoker && side < 0) {
    const fingers = smokingGrip(s, hand, palm, k, skin)
    return (pose: Pose, i: number) => {
      updateArm(pose, i)
      const { wrist, handQ } = pose.limbs[i]
      fingers(wrist, handQ, pose.smokerTime)
    }
  }
  if (calling) {
    buildCallGrip(s, hand, p, side, skin)
    return updateArm
  }
  const h = k * (p.feminine ? 0.93 : 1.04)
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
  const thumb = makeThumb(s, palm, side, h, skin)
  return (pose: Pose, i: number) => {
    updateArm(pose, i)
    const { wrist, handQ, curl, texting, pinch, slide } = pose.limbs[i]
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
        const target = index < 0
          ? v(0.047, 0.052, -0.003)
          : v(index ? -0.046 : -0.024, 0.008 + index * 0.017 - slide * 0.035, index ? -0.003 : -0.015)
        target.multiplyScalar(scale).applyQuaternion(rotation).add(position)
        const length = end.length()
        target
          .sub(start)
          .clampLength((first + length) * 0.6, (first + length) * 0.995)
          .add(start)
        const pole = v(index < 0 ? -side : 0, 0, -1).applyQuaternion(rotation)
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
    const phone = pose.phone
    const hold = texting * (phone?.swipe?.weight ?? 0)
    fingers.forEach((finger, index) => {
      const start = finger.base.clone().applyQuaternion(handQ).add(wrist)
      // Rest the little finger under the case. Let the other three curl
      // only after the first segment has cleared the far edge.
      const spread = mix((1.5 - index) * 0.038, -0.075 * index, hold)
      const flex = mix(mix(curl * (1.22 - 0.147 * index), 0.19, texting), index ? 0.11 : 0.26, hold)
      const q = handQ.clone().multiply(rot(0, spread, -side * flex))
      const hook = mix(0.18 + 0.67 * curl + 0.55 * texting, index ? 1.32 : 0.52, hold)
      if (hold && phone) {
        const x = index ? 0.0483 * k - finger.first * cos(spread) * cos(flex) : -0.013 * k
        const y = index ? -0.055 * k + (index - 1.5) * 0.018 * h : -0.087 * k
        start.lerp(v(x, y, 0.024 * k).applyQuaternion(phone.rotation).add(phone.position), hold)
      }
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
      .lerp(v(-0.003, -0.03, 0.015), texting)
      .normalize()
    if (hold && phone?.swipe) {
      const { pad, lift, weight } = phone.swipe
      // The fleshy centre of the last segment touches the glass. Wrap the
      // knuckle around the case and solve back to the ball of the thumb.
      const m = h / k
      const angle = 0.39 + 14 * (pad + 0.012)
      const axis = v(cos(angle), sin(angle), 0)
      const joint = v(-0.046 - 0.35 * lift, pad - 0.017 * m * axis.y, glassZ - 0.0105 * m - lift)
      const base = v(-0.0625, -0.034 + 0.31 * (pad + 0.019), joint.z)
      base.z += Math.sqrt((thumb.first / k) ** 2 - base.distanceToSquared(joint))
      const local = handQ.clone().invert().multiply(phone.rotation)
      a.lerp(joint.clone().sub(base).normalize().applyQuaternion(local), weight).normalize()
      b.lerp(axis.applyQuaternion(local), weight).normalize()
      root.lerp(base.multiplyScalar(k).applyQuaternion(phone.rotation).add(phone.position), weight)
    }
    digit(
      thumb,
      root,
      handQ.clone().multiply(new T.Quaternion().setFromUnitVectors(down, a)),
      handQ.clone().multiply(new T.Quaternion().setFromUnitVectors(down, b)),
      -1,
    )
  }
}

function waistband(s: Skin, p: Person, base: number) {
  const { shirt, waist, depth: d, scale: k } = p
  if (!p.tucked) return
  if (p.bottom !== 'pleats') {
    // Slanted pocket openings follow the same hip cross section as the trousers.
    for (const side of sides) {
      const [a, b, c] = pocketSeam(p, side)
      s.bar(base, a, b, 0.005, tint(p.pants, 0.66))
      s.bar(base, b, c, 0.005, tint(p.pants, 0.69))
    }
    s.loft(
      base,
      [
        [0.1 * k, waist * 1.132, 0.132 * d],
        [0.14 * k, waist * 1.083, 0.125 * d],
        [0.142 * k, waist * 0.84, 0.1 * d],
      ],
      '#463025',
    )
    s.ellipsoid(base, v(0, 0.121 * k, 0.129 * d), v(0.025, 0.016, 0.005), '#c7a26a')
  }
  // Close the waist behind the hem on tucked tops.
  s.loft(
    base,
    [
      [0.098 * k, waist, 0.096 * d],
      [0.135 * k, waist * 0.89, 0.092 * d],
      [0.154 * k, waist * 0.79, 0.083 * d],
    ],
    shirt,
  )
}

export function makePerson(p: Person, atlas?: Atlas, callSide = 0) {
  const s = new Skin()
  const skin = atlas?.tones[p.face] ?? new T.Color()
  const base = s.joint(),
    spine = s.joint(v(0, p.trunk * 0.34, 0)),
    top = s.joint(v(0, p.trunk, 0)),
    neck = s.joint(v(0, p.trunk + p.neckRise, p.neckSet)),
    head = s.joint(v(0, p.trunk + p.earRise, p.headSet))
  const clavicles = sides.map(() => s.joint(v(0, p.trunk, 0)))
  const hem = hemMotion(s, p)
  const pleats = p.bottom === 'pleats' ? skirt(s, p, base) : undefined
  waistband(s, p, base)
  garment(s, p, hem, spine, top, head, clavicles)
  buildNeck(s, top, neck, head, p, skin)
  const mouth = atlas && p.smoker ? s.joint() : undefined
  const neutral = mouth !== undefined ? lipContact(0) : undefined
  if (atlas) accessories(s, head, p, atlas.data, mouth)
  const legs = sides.map((side) => leg(s, p, side, base))
  const arms = sides.map((side, i) => arm(s, p, side, skin, clavicles[i], side === callSide))
  const { mesh, detail } = s.mesh()
  let level: number | undefined
  const face = atlas && portrait(p, atlas)
  if (face) mesh.add(face.mesh)
  return {
    mesh,
    materials: [mesh.material, ...(face?.materials ?? [])],
    hair: face?.hair,
    face: face?.mesh,
    setDetail(pixelsPerMeter: number) {
      const pixels = (crown - chin) * p.headScale * pixelsPerMeter
      level = levelFor(pixels, level)
      detail(level)
      face?.detail(level, pixels)
    },
    update(a: Pose) {
      // The bones move in world space. Follow the hips with a conservative
      // reach bound instead of skinning every vertex for frustum culling.
      mesh.boundingSphere.set(a.pelvis, 0.65 * p.height)
      s.set(base, a.pelvis, a.pelvisQ)
      hem.update(a)
      pleats?.update(a, mesh.material.opacity > 0 && (level === 0 || level === 1))
      s.set(spine, a.spine, a.pelvisQ.clone().slerp(a.chestQ, 0.52))
      s.set(top, a.chest, a.chestQ)
      s.set(neck, a.neck, a.neckQ)
      s.set(head, a.head, a.headQ)
      if (mouth !== undefined && neutral) {
        const offset = lipContact(a.smoke?.pucker ?? 0).sub(neutral).multiplyScalar(p.scale)
        s.set(mouth, offset.applyQuaternion(a.headQ).add(a.head), a.headQ)
      }
      face?.update(a)
      legs.forEach((update, i) => update(a, i))
      arms.forEach((update, i) => update(a, i))
    },
    dispose() {
      pleats?.dispose()
      face?.dispose()
      mesh.skeleton.dispose()
      mesh.geometry.dispose()
      mesh.material.dispose()
    },
  }
}
