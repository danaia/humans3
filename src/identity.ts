import { outfitFor } from './wardrobe'

// The same seeded sequence and interpolated lattice noise as clouds/reef/src/reef/noise.ts.
// Here the lattice axes are time and channel rather than geographic coordinates.
export function seededRandom(seed: number) {
  let s = seed | 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0
    return (s >>> 0) / 4294967296
  }
}
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
export function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
function hash(x: number, y: number) {
  let h = (x * 374761393 + y * 668265263) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1
}
export function noise(x: number, channel: number) {
  const i = Math.floor(x)
  return mix(hash(i, channel), hash(i + 1, channel), smooth(0, 1, x - i))
}
export const drift = (x: number, id: number) => 0.74 * noise(x, id) + 0.26 * noise(2 * x, id + 371)

// Skull landmarks in metres relative to the axis through the ears.
export const crown = 0.124
export const chin = -0.097

export const styles = ['Elegant', 'Relaxed', 'Purposeful', 'Reserved', 'Brisk', 'Leisurely']
// Steps/min, step/leg, base width, hip shift, hip turn, arm swing, elbow flex,
// trunk pitch, heel lift, rise, relative double support duration.
const walks = [
  [110, 0.864, 0.066, 0.036, 0.158, 0.318, 0.19, 0.01, 1.05, 0.043, 0.145],
  [99, 0.798, 0.119, 0.045, 0.094, 0.27, 0.2, 0.057, 0.93, 0.049, 0.17],
  [119, 0.879, 0.104, 0.029, 0.111, 0.353, 0.3, 0.094, 1.04, 0.048, 0.133],
  [108, 0.696, 0.085, 0.025, 0.065, 0.122, 0.17, 0.062, 0.87, 0.035, 0.182],
  [132, 0.833, 0.082, 0.027, 0.122, 0.373, 0.43, 0.119, 1.1, 0.051, 0.122],
  [89, 0.68, 0.143, 0.047, 0.071, 0.187, 0.26, 0.035, 0.79, 0.039, 0.207],
]
const accessories = [
  ['#f4ead9', '#281a16'],
  ['#332a28', '#1c1413'],
  ['#f4ead9', '#3d281f'],
  ['#372925', '#171317'],
  ['#723c22', '#2e1f19'],
  ['#432f23', '#86817b'],
  ['#f3eade', '#1b1716'],
  ['#242122', '#b87f48'],
  ['#e8ded0', '#4b3121'],
  ['#262024', '#312720'],
  ['#7b4e32', '#925337'],
  ['#e5ddd3', '#423b31'],
  ['#d6ccbe', '#161418'],
  ['#756359', '#ad9582'],
  ['#191a1f', '#251910'],
  ['#d9d2c4', '#776550'],
  ['#523c34', '#281b14'],
  ['#241a16', '#34291e'],
  ['#e6decb', '#332627'],
  ['#442627', '#252120'],
  ['#eee7d2', '#251318'],
  ['#ece4d2', '#39231a'],
  ['#432e26', '#211c1a'],
  ['#f2e5cb', '#372126'],
  ['#dbd6c6', '#251b18'],
  ['#3a2623', '#312622'],
  ['#51372c', '#a1988c'],
  ['#e3d8c9', '#201717'],
  ['#543125', '#8a442c'],
  ['#ffedce', '#1b1413'],
  ['#47342a', '#d9d1c6'],
  ['#ecdcc2', '#281811'],
  ['#fff1e3', '#311d17'],
  ['#df4934', '#522d18'],
  ['#faf2e5', '#512a1d'],
  ['#342a21', '#231719'],
  ['#2a2324', '#492f20'],
  ['#443527', '#231716'],
  ['#e5e7d7', '#815331'],
  ['#d7d5ce', '#2a1c1c'],
  ['#34221a', '#201b15'],
  ['#fce8d8', '#6b371e'],
  ['#523a2b', '#33231e'], // Smoker
  ['#eadfcc', '#573622'],
  ['#443630', '#231819'],
]

// Body and temperament have independent random streams from the gait control.
// The same pedestrian keeps their proportions and habits when changing style.
function traits(seed: number) {
  const rand = seededRandom(seed ^ 0x374fe1)
  const build = (['Lean', 'Athletic', 'Medium', 'Broad', 'Full'] as const)[Math.floor(rand() * 5)]
  const mass = { Lean: -0.5, Athletic: -0.16, Medium: 0, Broad: 0.53, Full: 1 }[build] + (rand() - 0.5) * 0.22
  const athletic = build === 'Athletic' ? 1 : 0
  const patience = rand()
  const attention = rand()
  const agility = clamp(0.52 + 0.25 * athletic - 0.23 * mass + (rand() - 0.5) * 0.38)
  const favor = rand() < 0.13 ? (rand() < 0.5 ? -1 : 1) * 0.1 : 0
  const temperament =
    patience < 0.28
      ? 'In a hurry'
      : attention > 0.62
        ? 'Observant'
        : patience > 0.68
          ? 'Easygoing'
          : 'Focused'
  return { build, mass, athletic, patience, attention, agility, favor, temperament }
}

export function identity(seed: number, face: number, style: number, outfit = face, runner = false) {
  const rand = seededRandom(seed)
  const kai = face === 12
  const rollator = face === 13
  const age = face === 14 ? 9 : face === 15 ? 4 : null
  const character = age ? {
    build: 'Lean' as const, mass: 0, athletic: 0, patience: .78, attention: .97,
    agility: .82, favor: 0, temperament: 'Observant',
  } : rollator ? {
    build: 'Lean' as const, mass: -.24, athletic: 0, patience: .91, attention: .78,
    agility: .18, favor: .034, temperament: 'Easygoing',
  } : kai ? {
    build: 'Athletic' as const, mass: -.18, athletic: 1, patience: .44, attention: .94,
    agility: .96, favor: 0, temperament: 'Focused',
  } : traits(seed)
  const { mass, athletic, patience, agility, favor } = character
  const vary = (a: number, b: number) => mix(a, b, rand())
  const secondary = Math.floor(rand() * walks.length)
  const other = walks[secondary]
  const blend = vary(0.04, 0.26)
  const [cadence, ratio, width, shift, twist, swing, flex, lean, lift, rise, support] = walks[style].map(
    (v, i) => mix(v, other[i], blend) * vary(0.94, 1.06),
  )
  const feminine = [0, 3, 4, 7, 8, 11, 14].includes(face)
  const height = age === 9 ? 1.34 : age === 4 ? 1.015 : rollator ? 1.72 : kai ? 1.8 : feminine ? vary(1.57, 1.79) : vary(1.69, 1.94)
  const scale = height / 1.75
  const legs = height * (age === 4 ? .423 : age === 9 ? .456 : vary(0.476, 0.499))
  const thigh = legs * vary(0.502, 0.524)
  const foot = scale * (age === 4 ? 1.09 : age === 9 ? 1.035 : vary(0.96, 1.05))
  const size = age === 4 ? 1.1 : age ? 1.015 : vary(0.97, 1.06) + mass * 0.33
  const hip = scale * vary(0.092, 0.103) * (feminine ? 1.04 : 1) * (1 + mass * 0.13)
  // Vertex to chin is 221 mm on the unscaled skull. Adult head size
  // changes less than stature. Budget the remaining height for the neck
  // and trunk, so a taller collar never changes the person's proportions.
  const headHeight = age === 4 ? .193 : age === 9 ? .21 : mix(feminine ? 0.219 : 0.232, height / 7.5, 0.6) + 0.003 * noise(1, seed + 810)
  const headScale = headHeight / (crown - chin)
  const neckRadius = (feminine ? 0.049 : 0.056) * (1 + mass * 0.105 + athletic * 0.073) * Math.sqrt(scale)
  const crownToShoulder = age === 4 ? .242 : age === 9 ? .272 : 0.314 * scale + 0.004 * noise(2, seed + 810) - 0.005 * mass
  const earRise = crownToShoulder - crown * headScale
  const trunk = height - legs - 0.079 * foot - crownToShoulder
  const shoulder = scale * vary(0.178, 0.193) * (feminine ? 0.94 : 1.1) * (1 + 0.12 * mass + 0.13 * athletic)
  const arm = height * vary(0.17, 0.186)
  const forearm = height * vary(0.141, 0.153)
  const clothes = outfitFor(feminine, outfit)
  const [shoe] = accessories[outfit]
  const hair = accessories[outfit < 8 ? face : outfit][1]
  const pace = 1 + 0.095 * athletic - 0.105 * mass + 0.09 * (0.5 - patience) - Math.abs(favor) * 0.48
  // Shared by the pattern, the pocket opening and the arm clearance solve.
  const { jacket, padded } = clothes
  // The joint sits medial to the deltoid. Avoid counting muscle volume
  // twice when the outer shoulder and the thickness of the sleeve increase.
  const socket =
    mix((feminine ? 0.153 : 0.172) * scale, shoulder * (feminine ? 0.96 : 0.91), 0.48) - 0.005 * mass * scale
  const shoulderSet = (-0.011 + 0.004 * noise(3, seed + 810)) * scale
  const seat = (hip + 0.095 * scale) * (0.69 + 0.31 * size)
  const waist = (feminine ? 0.137 : 0.159) * scale * size
  const depth = scale * (0.66 + 0.34 * size)
  const sleeve = scale * (0.67 + 0.33 * size + 0.063 * athletic) * (feminine ? 0.93 : 1.02)
  return {
    ...character,
    runner,
    kai,
    rollator,
    juggler: outfit === 31,
    smoker: outfit === 42,
    couple: outfit === 43 || outfit === 44,
    hoodUp: outfit === 42 && clothes.topStyle === 'hoodie',
    age,
    seed,
    face,
    outfit,
    style,
    secondary,
    blend,
    ...clothes,
    shoe: clothes.topStyle === 'suit' ? '#241f1f' : shoe,
    hair,
    feminine,
    height,
    scale,
    size,
    hip,
    shoulder,
    socket,
    shoulderSet,
    neckRadius,
    neckRise: 0.048 * scale,
    neckSet: -0.012 * scale,
    headSet: 0.024 * scale,
    headScale,
    earRise,
    midriff: Math.max(waist * (padded ? 1.13 : jacket ? 1.07 : 1.01), socket * (padded ? 0.94 : 0.81)),
    seat,
    waist,
    depth,
    sleeve,
    thigh,
    shin: legs - thigh,
    legs,
    arm,
    forearm,
    trunk,
    foot,
    cadence: age === 9 ? 128 : age === 4 ? 149 : rollator ? 70 : runner ? 158 : kai ? 140 : clamp(cadence * pace, 80, 144),
    step: age === 9 ? .34 : age === 4 ? .249 : rollator ? .32 : runner ? .8 : kai ? .64 : legs * clamp(ratio * (1 + 0.055 * athletic - 0.085 * mass - Math.abs(favor) * 0.42), 0.59, 0.92),
    width: rollator ? .168 : runner ? .105 : width + 0.041 * mass + 0.015,
    shift: shift * (1 + 0.14 * mass - 0.11 * athletic),
    twist: twist * (1 + 0.32 * (agility - 0.5)),
    swing,
    flex,
    lean: lean + 0.027 * mass + 0.015 * athletic,
    lift: rollator ? .48 : lift * (1 + (agility - 0.5) * 0.16),
    rise: rollator ? .021 : rise * (1 - mass * 0.1),
    support: rollator ? .29 : support * (1 + 0.17 * mass - athletic * 0.05),
    out: runner ? .052 : vary(0.026, 0.17),
    asym: vary(-0.089, 0.089),
    roll: vary(0.033, 0.069),
    gaze: rollator ? .19 : runner ? .048 : vary(-0.048, 0.095),
    lag: vary(0.06, 0.28),
    bend: vary(0.012, 0.077),
    fit: vary(0.91, 1.12),
    phase: rand(),
    cap: (face === 6 && outfit < 8) || outfit === 16,
    glasses: outfit < 8 ? face === 0 || face === 5 : outfit === 10 || outfit === 15,
    bag: outfit < 8 ? face === 3 || face === 6 : outfit === 11 || outfit === 14 || outfit === 28,
  }
}
export type Person = ReturnType<typeof identity>

export function cast(seed: number) {
  const rand = seededRandom(seed)
  function order(list: number[]) {
    if (seed !== 1)
      for (let i = list.length - 1; i > 0; --i) {
        const j = Math.floor(rand() * (i + 1))
        ;[list[i], list[j]] = [list[j], list[i]]
      }
    return list
  }
  const faces = order([0, 1, 2, 3, 4, 5, 6, 7, 5, 7, 3, 1, 4, 2, 0, 6, 1, 3])
  const styles = order([0, 1, 2, 3, 5, 0, 4, 1, 1, 2, 0, 5, 2, 1, 4, 3, 5, 3])
  const outfits = order(accessories.slice(0, faces.length).map((_, i) => i))
  return faces.map((f, i) => identity(Math.floor(rand() * 1e8), f, styles[i], outfits[i]))
}
