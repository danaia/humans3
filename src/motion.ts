import walks from './walks.json'
import { mix, type Person } from './identity'

type Channel = keyof (typeof walks)[number]
const channels = Object.keys(walks[0]) as Channel[]
export type Sample = Record<Channel, number>
const follow: Partial<Sample> = {
  sway: 0.12,
  chestRoll: 0.16,
  chestYaw: 0.11,
  LeftUpper: 0.1,
  RightUpper: 0.1,
  LeftFore: 0.23,
  RightFore: 0.23,
}

// Kimodo curves from tools/bake_walks.py. Blend the coefficients so switching
// styles, even mid-transition, never resets a stride or moves its footfalls.
export class Motion {
  private curves
  constructor(private readonly person: Person) {
    this.curves = structuredClone(walks[person.style])
    this.blend(person.style, 1)
  }
  blend(style: number, amount: number) {
    const { secondary, blend, lag, mass, agility } = this.person
    const inertia = 0.86 + lag + 0.14 * mass - 0.12 * agility
    for (const key of channels) {
      const curve = this.curves[key]
      const target = walks[style][key]
      const other = walks[secondary][key]
      const delay = (follow[key] ?? 0) * inertia
      curve[0] = mix(curve[0], mix(target[0], other[0], blend), amount)
      // Apply a first-order lag directly to each cosine/sine pair. The
      // forearm trails the upper arm and small sharp reversals soften.
      // At zero lag (feet, legs and hips) the original samples are exact.
      for (let i = 1; i < curve.length; i += 2) {
        const a = mix(target[i], other[i], blend)
        const b = mix(target[i + 1], other[i + 1], blend)
        const k = delay * ((i + 1) / 2)
        const gain = 1 / (1 + k * k)
        curve[i] = mix(curve[i], (a - k * b) * gain, amount)
        curve[i + 1] = mix(curve[i + 1], (b + k * a) * gain, amount)
      }
    }
  }
  sample(phase: number): Sample {
    const basis = [1]
    for (let n = 1; n <= 6; n++) basis.push(Math.cos(n * phase), Math.sin(n * phase))
    const frame = {} as Sample
    for (const key of channels) {
      const curve = this.curves[key]
      let value = curve[0]
      for (let i = 1; i < curve.length; i++) value += curve[i] * basis[i]
      frame[key] = value
    }
    return frame
  }
}
