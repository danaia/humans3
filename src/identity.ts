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

export const styles = ['Elegant', 'Relaxed', 'Purposeful', 'Reserved', 'Brisk', 'Leisurely']
// Steps/min, step/leg, base width, hip shift, hip turn, arm swing, elbow flex,
// trunk pitch, heel lift, rise, relative double support duration.
const walks = [
  [110, 0.864, 0.066, 0.036, 0.158, 0.318, 0.19, 0.01, 1.05, 0.043, 0.202],
  [99, 0.798, 0.119, 0.045, 0.094, 0.27, 0.2, 0.057, 0.93, 0.049, 0.236],
  [119, 0.879, 0.104, 0.029, 0.111, 0.353, 0.3, 0.094, 1.04, 0.048, 0.185],
  [108, 0.696, 0.085, 0.025, 0.065, 0.122, 0.17, 0.062, 0.87, 0.035, 0.253],
  [132, 0.833, 0.082, 0.027, 0.122, 0.373, 0.43, 0.119, 1.1, 0.051, 0.169],
  [89, 0.68, 0.143, 0.047, 0.071, 0.187, 0.26, 0.035, 0.79, 0.039, 0.287],
]
const wardrobe = [
  ['#b3532c', '#26334e', '#f4ead9', '#281a16'],
  ['#ecd8b3', '#523f34', '#332a28', '#1c1413'],
  ['#23334a', '#ded1b6', '#f4ead9', '#3d281f'],
  ['#849275', '#eee2cf', '#372925', '#171317'],
  ['#d7982c', '#e8dac0', '#723c22', '#2e1f19'],
  ['#b7a695', '#484743', '#432f23', '#86817b'],
  ['#63705a', '#2b2929', '#f3eade', '#1b1716'],
  ['#272329', '#cbbc9d', '#242122', '#b87f48'],
]
export function identity(seed: number, face: number, style: number, outfit = face) {
  const rand = seededRandom(seed)
  const vary = (a: number, b: number) => mix(a, b, rand())
  const secondary = Math.floor(rand() * walks.length)
  const other = walks[secondary]
  const blend = vary(0.04, 0.26)
  const [cadence, ratio, width, shift, twist, swing, flex, lean, lift, rise, support] = walks[style].map(
    (v, i) => mix(v, other[i], blend) * vary(0.94, 1.06),
  )
  const feminine = [0, 3, 4, 7].includes(face)
  const height = feminine ? vary(1.57, 1.79) : vary(1.69, 1.94)
  const scale = height / 1.75
  const legs = height * vary(0.476, 0.499)
  const thigh = legs * vary(0.502, 0.524)
  const foot = scale * vary(0.96, 1.05)
  const size = vary(0.89, 1.15)
  const hip = scale * vary(0.092, 0.103) * (feminine ? 1.04 : 1)
  const trunk = height - legs - 0.079 * foot - 0.289 * scale
  const shoulder = scale * vary(0.178, 0.193) * (feminine ? 0.94 : 1.1) * (0.7 + 0.3 * size)
  const arm = height * vary(0.17, 0.186)
  const forearm = height * vary(0.141, 0.153)
  const [shirt, pants, shoe] = wardrobe[outfit]
  const hair = wardrobe[face][3]
  return {
    seed,
    face,
    style,
    secondary,
    blend,
    shirt,
    pants,
    shoe,
    hair,
    feminine,
    height,
    scale,
    size,
    hip,
    shoulder,
    thigh,
    shin: legs - thigh,
    legs,
    arm,
    forearm,
    trunk,
    foot,
    cadence,
    step: legs * ratio,
    width,
    shift,
    twist,
    swing,
    flex,
    lean,
    lift,
    rise,
    support,
    out: vary(0.026, 0.17),
    asym: vary(-0.089, 0.089),
    roll: vary(0.033, 0.069),
    gaze: vary(-0.048, 0.095),
    lag: vary(0.06, 0.28),
    bend: vary(0.012, 0.077),
    fit: vary(0.91, 1.12),
    phase: rand(),
    curls: [1, 2, 4, 5].includes(face),
    glasses: face === 0 || face === 5,
    bag: face === 3 || face === 6,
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
  const faces = order([0, 1, 2, 3, 4, 5, 6, 7])
  const styles = order([0, 1, 2, 3, 4, 5, 2, 0])
  const outfits = order([0, 1, 2, 3, 4, 5, 6, 7])
  return faces.map((f, i) => identity(Math.floor(rand() * 1e8), f, styles[i], outfits[i]))
}
