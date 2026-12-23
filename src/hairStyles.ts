import { Vector3 } from 'three'
import { seededRandom, smooth, type Person } from './identity'
import type { Models, dimensions } from './portrait'

// Keep each person's initial style independent of camera distance and gait.
const firstCuts = ['bun', 'fade', 'quiff', 'bob', 'waves', 'sweep', 'crop', 'ponytail'] as const
const otherCuts = [
  'sweep', 'lob', 'curls', 'crop', 'long', 'quiff', 'chignon', 'sweep', 'crop',
  'bob', 'waves', 'curls', 'lob', 'waves', 'fade', 'bun', 'crop',
  'curls', 'sweep', 'quiff', 'waves', 'fade', 'sweep', 'curls', 'ponytail', 'sweep',
  'chignon', 'fade', 'sweep', 'long', 'lob', 'crop', 'quiff', 'curls', 'crop',
  'waves', 'quiff',
] as const
export const cuts = {
  crop: 'Crop', fade: 'Tapered coils', curls: 'Curls', sweep: 'Side sweep', quiff: 'Quiff',
  bob: 'Bob', lob: 'Long bob', long: 'Straight', waves: 'Waves', ponytail: 'Ponytail',
  bun: 'High bun', chignon: 'Low bun',
}
export type Cut = keyof typeof cuts

export function haircut(p: Person): Cut {
  if (p.cap) return 'crop'
  return p.outfit < 8 ? firstCuts[p.face] : otherCuts[p.outfit - 8]
}

const tau = 2 * Math.PI
const { sin, cos } = Math

// This runs once per cut. Work in head-local metres, then let the vertex
// shader fan each guide out into fibers and move the free ends during playback.
export function shapeGroom(p: Person, data: Models, fit: ReturnType<typeof dimensions>, cut: Cut) {
  const { steps, guides } = data
  const { sx, sy, sz, cy, cz, nape } = fit
  const scalp = data.faces[p.face].scalp
  const crop = cut === 'crop'
  const closeCrop = crop && p.smoker
  const pony = cut === 'ponytail'
  const pinned = pony || cut === 'bun' || cut === 'chignon'
  const coils = cut === 'fade' || cut === 'curls'
  const bob = cut === 'bob' || cut === 'lob'
  const loose = bob || cut === 'waves' || cut === 'long'
  const guide = guides[bob ? 3 : loose ? 4 : cut === 'quiff' ? 1 : 0]
  const nodes = crop ? 3 : steps
  const scale = p.headScale
  const random = seededRandom(p.seed + 830)
  const volume = (.92 + random() * .16) * (p.rollator && cut === 'sweep' ? .6 : 1)
  const width = scale * (closeCrop ? .0022 : crop ? .0044 : coils ? .0047 : .0056)
  const center = new Vector3(0, .026, -.01).multiplyScalar(scale)
  const radii = new Vector3(.082 * sx * 1e5, .105 * scale, .096 * scale)
  const tie = new Vector3(0, pony ? .52 : cut === 'bun' ? .68 : -.18, -1).normalize()
  const root = new Vector3(), normal = new Vector3(), side = new Vector3(), up = new Vector3()
  const points = Array.from({ length: nodes }, () => new Vector3())

  function lock(i: number) {
    const r = random(), spread = random(), phase = tau * random()
    const by = scalp[3 * i + 1], bz = scalp[3 * i + 2]
    root.set(scalp[3 * i] * sx, by * sy + cy, bz * sz + cz - nape(by, bz))
    points[0].copy(root)
    normal.copy(root).sub(center).divide(radii).normalize()
    const x = root.x / scale, y = root.y / scale, z = root.z / scale
    const sign = x < 0 ? -1 : 1
    const crown = smooth(.024, .108, y)
    const front = smooth(.002, .067, z)
    const temple = smooth(.021, .05, z) * smooth(.078, .044, y)
    // Adjacent follicles share a wave and a dye value. Randomness within
    // each section breaks up the silhouette without making the tips fuzzy.
    const section = 112 * x + 68 * z + 1.6 * sin(y * 75)
    const bundle = sin(section) * .65 + sin(171 * z - 46 * x) * .35
    const value = .5 + .28 * bundle + .4 * (spread - .5)
    if (coils) {
      side.set(normal.z, 0, -normal.x).normalize()
      up.crossVectors(normal, side)
    }
    const wisp = pinned && temple > .25 && spread > .69
    const fringe = (cut === 'chignon' || cut === 'waves' || pony) &&
      Math.abs(x) > .038 && z > .04 && y > .051 && y < .09 && (x < 0 || spread > .46)
    for (let j = 1; j < nodes; j++) {
      const t = j / (nodes - 1)
      const v = points[j]
      const rise = smooth(0, .23, t)
      if (fringe) {
        // Let a small group curl in front of the ear. Its second bend
        // follows the cheek instead of falling through the face.
        const length = (pony ? .076 : cut === 'chignon' ? .118 : .168) + .035 * spread
        const arc = Math.min(1, 2.3 * t)
        v.copy(root)
        const border = .078 + .007 * sin(8 * t + .8 * bundle) + .006 * r
        v.x += scale * (sign * border - x) * arc
        v.z += scale * (.016 * sin(t * 5.1 + .4 * bundle) - .025 * t) * rise
        v.y += scale * (.012 * sin(5 * t) - length * t)
      } else if (closeCrop) {
        // Clip the nape and temples close, leaving texture on the crown.
        const top = smooth(.043, .11, y + .013 * front)
        const length = (.0014 + .0055 * top) * (.9 + .2 * r)
        v.copy(root).addScaledVector(normal, scale * t * length)
        v.y -= scale * t * .002 * (1 - top)
        v.z -= scale * t * .004 * top
      } else if (crop) {
        const length = (p.cap ? .003 : .004 + .009 * crown) * (.8 + .4 * r)
        v.copy(root).addScaledVector(normal, scale * t * length)
        v.y -= scale * t * (p.cap ? .005 : .015) * (1 - crown)
        v.z -= scale * t * .009 * crown
      } else if (pinned) {
        if (wisp) {
          v.copy(root)
          v.x += scale * sign * (.011 * sin(t * 4 + r) + .021 * t)
          v.z += scale * (.011 * sin(t * 4) - .015 * t)
          v.y -= scale * (.037 + .051 * r) * t
          continue
        }
        // Draw the temples back around the ears and lift the front over
        // the forehead. The hair converges into a small ring at the tie.
        const u = Math.min(1, t * 1.72)
        const lift = sin(Math.PI * u)
        v.copy(normal).lerp(tie, u)
        v.x += lift * (.35 * normal.x + .035 * bundle)
        if (cut === 'chignon') v.x += lift * front * .45
        if (pony) v.y += lift * .14 * crown
        v.y += lift * (.54 * front + .065 * crown + .025 * bundle)
        v.normalize().multiply(radii).add(center)
        v.addScaledVector(normal, scale * lift * (.005 + .008 * crown + .003 * bundle))
        v.lerp(root, 1 - smooth(0, .18, u))
        const s = Math.max(0, (t - 1 / 1.72) / (1 - 1 / 1.72))
        const offset = scale * Math.sqrt(spread) * u * u
        if (pony) {
          const radius = offset * (.012 + .028 * smooth(0, .52, s))
          v.x += radius * cos(phase) + scale * .012 * sin(5 * s)
          v.y += radius * sin(phase) + scale * (.028 * sin(4 * s) - (.126 + .042 * r) * s * s)
          v.z -= scale * (.065 * sin(s * 2.3) + .014 * s) + radius * sin(phase) * s
        } else {
          const radius = offset * (.011 + .041 * sin(Math.PI * s))
          const angle = phase + 4.2 * s
          v.x += radius * sin(angle)
          v.y += radius * cos(angle) + scale * .018 * sin(Math.PI * s)
          v.z -= scale * (.049 + .018 * r) * sin(s * 2.35)
        }
      } else if (coils) {
        // Taper at the ears and nape. Helices are tangent to the local
        // scalp, so their tips form rounded clusters instead of spikes.
        const fade = smooth(-.012, .082, y + .012 * front)
        const length = (cut === 'fade' ? .002 + .027 * fade : .009 + .036 * fade) * volume
        const radius = scale * (.0006 + .005 * fade) * rise
        const twist = phase + t * (8.4 + 3.1 * spread)
        v.copy(root).addScaledVector(normal, scale * length * (.83 + .14 * bundle + .16 * r) * t)
        v.addScaledVector(side, radius * sin(twist))
        v.addScaledVector(up, radius * cos(twist))
        v.z -= scale * .009 * crown * t
        v.y -= scale * (.005 + .008 * r) * (1 - fade) * t
      } else {
        const k = (i * steps + j) * 3
        v.set(guide[k] * sx, guide[k + 1] * sy, guide[k + 2] * sz)
        if (loose) {
          v.add(root)
          const height = v.y / scale
          const fall = smooth(.095, -.036, height)
          const curl = cut === 'waves' ? .011 : cut === 'lob' ? .009 : cut === 'bob' ? .003 : .004
          const bend = (height - .018) * (cut === 'waves' ? 46 : 40) + 1.6 * bundle + .32 * r
          const reach = smooth(.02, .34, t) * (.4 + .6 * fall)
          v.x += scale * sign * reach * (curl * sin(bend) + .006 * bundle - (bob ? .015 : .006) * t ** 4)
          v.z += scale * reach * (.78 * curl * cos(bend) + .006 * sin(section))
          const layer = .017 * bundle + .009 * (r - .5)
          v.y += scale * t * t * (layer + (cut === 'bob' ? .026 : cut === 'lob' ? -.012 : .009))
          // Keep the ends behind the collar and soften the line at the jaw.
          const back = smooth(.01, -.065, v.z) * smooth(-.042, -.14, v.y)
          v.z -= back * .024 * scale
          v.y += back * .017 * scale
          if (p.couple && cut === 'waves') {
            // Sweep the side sections over the ear and let long, uneven
            // locks fall behind the shoulders as she raises her chin.
            const ends = smooth(.06, -.16, height)
            v.x += scale * sign * ends * .009
            v.z -= scale * ends * (.072 + .048 * t)
            v.y -= scale * t ** 2 * (.108 + .024 * bundle)
          }
        } else {
          const quiff = cut === 'quiff'
          const length = (.46 + .47 * crown) * volume
          v.multiplyScalar(length).add(root)
          v.y += scale * front * crown * sin(t * Math.PI) * (quiff ? .022 : .011)
          v.x += scale * crown * (.006 * bundle + (quiff ? -.017 : .012)) * rise
          v.z += scale * crown * front * sin(tau * t) * (quiff ? .011 : .005)
          // Comb the lower sections down over the nape. The baked crop
          // mostly describes the crown and has very short side guides.
          const lower = 1 - smooth(.026, .082, y)
          v.y -= scale * lower * (.011 + .014 * spread) * t * smooth(-.072, -.02, y)
          v.z -= scale * lower * .009 * t
          v.addScaledVector(normal, scale * lower * .005 * t)
          v.y = Math.max(v.y, root.y - scale * .028 - .09 * crown)
        }
        const loft = (.002 + crown * (.008 + .003 * bundle)) * volume
        v.addScaledVector(normal, scale * loft * rise * (1 - smooth(.24, .86, t)))
      }
    }
    // Soften the bends of long guides while leaving the roots and tips fixed.
    if (loose || pinned) {
      for (let j = 1; j < nodes - 1; j++) {
        points[j].multiplyScalar(.6).addScaledVector(points[j - 1], .2).addScaledVector(points[j + 1], .2)
      }
    }
    if (p.couple && cut === 'waves') {
      // Align the bends across locks by height, including the shorter fringe.
      for (let j = 1; j < nodes; j++) {
        const v = points[j]
        const fall = smooth(.09, -.067, v.y / scale) * smooth(0, 3, j)
        const wave = 46 * v.y / scale + .7 * bundle + 5 * z
        v.x += scale * sign * fall * (.009 + .015 * sin(wave))
        v.z += scale * fall * (.021 * cos(wave) - .023)
      }
    }
    // Keep alternate styles tucked beneath the hood when the hair menu
    // changes the cut. Leave the visible fringe and follicle roots in place.
    if (p.hoodUp && !crop) {
      const room = scale * (.009 + .015 * front * crown)
      for (let j = 1; j < nodes; j++) {
        points[j].sub(root).clampLength(0, room).add(root)
      }
    }
    const tiePoint = pony && !fringe && !wisp ? 1 / 1.72 : 0
    const mobility = pinned && !pony && !fringe && !wisp ? .25 : pony && (fringe || wisp) ? .6 : 1
    return { r, value, tiePoint, mobility, widthScale: fringe ? .14 + .23 * r : wisp ? .065 : .84 + .29 * spread }
  }
  const motion = pony ? .036 : loose ? (bob ? .015 : .023) : pinned ? .013 : crop ? .001 : coils ? .005 : .007
  return { nodes, width, points, lock, motion }
}
