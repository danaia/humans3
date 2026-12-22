import { clamp, drift, mix, noise, smooth, type Person } from './identity'

// One controller per walker. Only perception runs at the lower scan rate.
// The eyes, neck and muscles settle continuously on the simulation clock.
export class Attention {
  private target = 0
  private below = 0
  private risk = 0
  private curve = 0
  private alarmAt = -10
  private clearAt = -10
  private engaged = false
  private follow = 0
  private lower = 0
  private readonly warmth: number
  private readonly expressiveness: number
  private readonly restless: number
  watching = -1
  turn = 0
  yaw = 0
  down = 0
  headYaw = 0
  headDown = 0
  pressure = 0

  constructor(private readonly p: Person) {
    const hurry = p.temperament === 'In a hurry'
    this.warmth = clamp(
      0.15 + 0.56 * p.patience + 0.23 * noise(1, p.seed + 719) + (p.temperament === 'Easygoing' ? 0.21 : 0),
    )
    this.expressiveness = (p.temperament === 'Focused' ? 0.76 : 1) * (1 + 0.22 * noise(2, p.seed + 719))
    this.restless = 0.55 + 0.65 * p.attention + (hurry ? 0.16 : 0)
  }

  notice(t: number, turn: number, id: number, interest: number, bearing: number, down: number, risk: number) {
    const p = this.p
    this.watching = id
    this.curve = turn
    this.risk = risk
    // A brief check on approach, then a separate response to finding space.
    // Use different thresholds so a slow pass cannot repeatedly trigger both.
    if (risk > 0.35 && !this.engaged) {
      this.engaged = true
      if (t - this.alarmAt > 1.7) this.alarmAt = t
    } else if (risk < 0.13 && this.engaged) {
      this.engaged = false
      this.clearAt = t
    }
    // Hold a fixation for a while, rather than sampling a new direction
    // each frame. Turns and real people take priority over casual glances.
    const beat = t * (0.36 + 0.21 * this.restless) + p.phase
    const n = Math.floor(beat)
    const glance = noise(n, p.seed + 486)
    const dwell = smooth(0.05, 0.12, beat - n) * smooth(0.81, 0.65, beat - n)
    const free = dwell * this.restless * (1 - smooth(0.04, 0.33, Math.abs(turn)))
    const aside = 0.21 * glance * free
    const check = 0.135 * free * smooth(0.22, 0.9, noise(n, p.seed + 487))
    this.target = mix(turn + aside, bearing, interest)
    this.below = mix(check, down, interest)
  }

  tick(dt: number) {
    const eyes = 1 - Math.exp(-dt * 34)
    const neck = 1 - Math.exp(-dt * (8.2 + 2.4 * this.p.agility))
    this.turn = mix(this.turn, this.curve, neck)
    this.yaw += clamp((this.target - this.yaw) * eyes, -6.4 * dt, 6.4 * dt)
    this.down += clamp((this.below - this.down) * eyes, -4.1 * dt, 4.1 * dt)
    // Two damped stages give the eyes time to arrive before the head.
    this.follow = mix(this.follow, this.yaw, neck)
    this.lower = mix(this.lower, this.down, neck)
    const change = this.follow * (0.6 + 0.13 * this.p.attention) - this.headYaw
    this.headYaw += clamp(change * neck, -1.62 * dt, 1.62 * dt)
    this.headDown = mix(this.headDown, this.lower * 0.68, neck)
    this.pressure = mix(this.pressure, this.risk, 1 - Math.exp(-dt * (this.risk > this.pressure ? 8 : 3)))
  }

  face(t: number, reading: number, picking: number, scan: number) {
    const { p, warmth, pressure } = this
    const rush = 1 - p.patience
    // Independent resting thoughts have a short onset and a slower release.
    const clock = t / (4.1 + 2.2 * p.phase) + p.phase
    const i = Math.floor(clock)
    const u = clock - i
    const thought = noise(i, p.seed + 672)
    const onset = 0.06 + 0.1 * (1 + noise(i, p.seed + 673))
    const idle = smooth(onset, onset + 0.09, u) * smooth(onset + 0.64, onset + 0.27, u)
    const alert = pulse(t - this.alarmAt, 0.145, 0.23, 0.67)
    const relief = pulse(t - this.clearAt, 0.32, 0.55, 1.55) * (1 - pressure)
    const route = smooth(0.07, 0.46, Math.abs(this.turn))
    const busy = Math.max(reading, picking)
    const outside = 1 - busy
    const tension = pressure * outside
    const driftSmile = idle * smooth(0.02, 0.7, thought)
    const thinking = idle * smooth(-0.1, -0.65, thought)
    const smile =
      (0.035 * warmth +
        (0.11 + 0.19 * warmth) * driftSmile +
        0.15 * reading * warmth +
        0.43 * warmth * relief * outside) *
      (1 - Math.max(picking, tension))
    const press = 0.21 * thinking + (0.21 + 0.36 * rush) * tension + 0.28 * picking
    const lift =
      (0.22 + 0.24 * p.attention) * alert * outside +
      0.15 * driftSmile +
      (0.1 + 0.17 * p.attention) * Math.abs(scan) +
      0.15 * route * outside +
      0.09 * reading
    const knit =
      0.045 * rush +
      0.18 * thinking +
      (0.17 + 0.27 * rush) * tension +
      0.22 * reading * (1 - warmth) +
      0.29 * picking +
      0.12 * route * rush * outside
    const breath = 0.055 + 0.036 * Math.sin(t * 1.68 + p.seed) + 0.032 * drift(t * 0.74, p.seed + 684)
    const strength = this.expressiveness
    return {
      smile: clamp(smile * strength, 0, 0.56),
      press: clamp(press * strength, 0, 0.56),
      lift: clamp(lift * strength, 0, 0.62),
      knit: clamp(knit * (1 - lift) * strength, 0, 0.48),
      jaw: clamp((breath + 0.19 * alert * outside + 0.11 * smile) * (1 - press), 0, 0.26),
      bias: (p.phase < 0.5 ? -1 : 1) * (0.14 + 0.09 * drift(t * 1.3, p.seed + 682)),
      nod: 0.047 * warmth * outside * pulse(t - this.clearAt, 0.18, 0.21, 0.48) - 0.028 * alert * outside,
    }
  }
}

function pulse(t: number, rise: number, hold: number, end: number) {
  return smooth(0, rise, t) * smooth(end, hold, t)
}
