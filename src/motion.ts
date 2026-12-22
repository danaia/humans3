import walks from './walks.json'
import { mix, type Person } from './identity'

type Channel = keyof (typeof walks)[number]
const channels = Object.keys(walks[0]) as Channel[]
export type Sample = Record<Channel, number>

// Kimodo curves from tools/bake_walks.py. Blend the coefficients so switching
// styles, even mid-transition, never resets a stride or moves its footfalls.
export class Motion {
  private curves
  constructor(private readonly person: Person) {
    this.curves = structuredClone(walks[person.style])
    this.blend(person.style, 1)
  }
  blend(style: number, amount: number) {
    const { secondary, blend } = this.person
    for (const key of channels) {
      const curve = this.curves[key]
      const target = walks[style][key]
      const other = walks[secondary][key]
      for (let i = 0; i < curve.length; i++) {
        curve[i] = mix(curve[i], mix(target[i], other[i], blend), amount)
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
