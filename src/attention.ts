import { clamp, drift, mix, noise, smooth, type Person } from './identity'

export type Passer = { id: number; bearing: number; down: number; ahead: number; returning: boolean }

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
  private greetingAt = -10
  private considerAt: number
  private encounters = 0
  private concern = 0
  private heldUp = 0
  private follow = 0
  private lower = 0
  private nextGlance: number
  private glanceAt = -10
  private glanceIndex = 0
  private glanceSide: number
  private glanceYaw = 0
  private glanceDown = 0
  private glanceHold = 0
  neckYaw = 0
  neckDown = 0
  tilt = 0
  private readonly warmth: number
  private readonly expressiveness: number
  private readonly restless: number
  private readonly groundChance: number
  private readonly pavementFocused: boolean
  watching = -1
  greeting = -1
  turn = 0
  yaw = 0
  down = 0
  headYaw = 0
  headDown = 0
  pressure = 0
  frustration = 0

  constructor(private readonly p: Person) {
    const hurry = p.temperament === 'In a hurry'
    this.groundChance = 0.5 + 0.44 * noise(0, p.seed + 490)
    this.pavementFocused = this.groundChance > .74
    this.glanceSide = noise(0, p.seed + 486) < 0 ? -1 : 1
    this.nextGlance = this.pavementFocused ? .19 + .65 * p.phase : .38 + 2.4 * p.phase
    this.considerAt = Math.max(0, 1.3 + 3.5 * noise(1, p.seed + 756))
    this.warmth = clamp(
      0.15 + 0.56 * p.patience + 0.23 * noise(1, p.seed + 719) + (p.temperament === 'Easygoing' ? 0.21 : 0),
    )
    this.expressiveness = (p.temperament === 'Focused' ? 0.76 : 1) * (1 + 0.22 * noise(2, p.seed + 719))
    this.restless = 0.55 + 0.65 * p.attention + (hurry ? 0.16 : 0)
  }

  notice(
    t: number,
    turn: number,
    id: number,
    interest: number,
    bearing: number,
    down: number,
    risk: number,
    passer?: Passer,
  ) {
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
      if (t - this.clearAt > 1.8) this.clearAt = t
    }
    // Give a greeting a chance to come back even if the other walker
    // recently decided against initiating one. Don't chain replies.
    if (t - this.greetingAt > 1.15) this.greeting = -1
    if (passer && risk < 0.2 && this.pressure < 0.23 && this.frustration < 0.16) {
      const reply = passer.returning && t - this.greetingAt > 3 && passer.ahead > 0.65
      if (reply || (t >= this.considerAt && passer.ahead > 0.94)) {
        const chance = 0.14 + 0.52 * this.warmth + 0.13 * p.attention
        this.considerAt = t + 1.2 + 1.15 * p.phase
        if (reply || 0.5 + 0.5 * noise(this.encounters++, p.seed + 755) < chance) {
          this.greetingAt = t + (reply ? 0.1 + 0.09 * p.phase : 0)
          this.greeting = passer.id
          this.considerAt = t + 4.8 + 3.6 * p.phase
        }
      }
      if (this.greeting === passer.id) {
        const glance = pulse(t - this.greetingAt, 0.095, 0.48, 0.94) * smooth(0.1, 0.74, passer.ahead)
        if (glance > 0) {
          this.watching = passer.id
          interest = (0.68 + p.attention * 0.16) * glance
          bearing = passer.bearing
          down = passer.down
        }
      }
    }
    // Some walkers follow the pavement for several strides, punctuated
    // by quick checks of the street on alternating sides.
    if (t >= this.nextGlance) {
      const i = this.glanceIndex++
      this.glanceAt = t
      const side = noise(i, p.seed + 486)
      const ground = this.pavementFocused ? i % 2 === 0 : .5 + .5 * noise(i, p.seed + 487) < this.groundChance
      // Check the pavement a few steps ahead, or look across the street.
      // Side glances can land above or below eye level.
      this.glanceYaw = ground ? .17 * side : this.glanceSide * (.45 + .37 * Math.abs(side))
      if (!ground) this.glanceSide *= -1
      this.glanceDown = ground
        ? .49 + .105 * noise(i, p.seed + 488)
        : .015 + .17 * noise(i, p.seed + 488)
      const hold = noise(i, p.seed + 489)
      this.glanceHold = this.pavementFocused
        ? (ground ? 7 + .6 * hold : .73 + .12 * hold)
        : (ground ? 1.18 : 1.06) + .29 * hold
      const rest = this.pavementFocused ? .08 : (1.75 + 1.03 * noise(i, p.seed + 485)) / this.restless
      this.nextGlance = t + this.glanceHold + .43 + rest
    }
    const dwell = pulse(t - this.glanceAt, .24, this.glanceHold, this.glanceHold + .43)
    // Nearby people can still draw the peripheral gaze. A real conflict
    // or a deliberate social look takes priority over a casual glance.
    const free = dwell * (1 - smooth(.06, .34, Math.abs(turn))) *
      (1 - smooth(.035, .27, risk)) * (1 - smooth(.10, .39, interest))
    this.target = mix(turn + this.glanceYaw * free, bearing, interest)
    this.below = mix(this.glanceDown * free, down, interest)
  }

  tick(dt: number, obstruction = 0) {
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
    // The base of the neck catches up after the skull and releases last.
    // A little lateral flexion follows a glance, especially when listening.
    const settle = 1 - Math.exp(-dt * (5.5 + 2 * this.p.agility))
    this.neckYaw = mix(this.neckYaw, this.headYaw, settle)
    this.neckDown = mix(this.neckDown, this.headDown, settle)
    const cant = -.13 * this.neckYaw + .13 * this.neckDown * (this.p.phase < .5 ? -1 : 1)
    this.tilt = mix(this.tilt, clamp(cant, -.086, .086), settle)
    // A predicted near miss is brief. Having to shorten a step or wait
    // builds frustration more slowly and can last even at zero velocity.
    this.concern = mix(this.concern, this.risk, 1 - Math.exp(-dt * 12))
    this.pressure = mix(
      this.pressure,
      this.concern,
      1 - Math.exp(-dt * (this.concern > this.pressure ? 8 : 3.8)),
    )
    this.heldUp = mix(this.heldUp, obstruction, 1 - Math.exp(-dt * 8))
    const rate = this.heldUp > this.frustration ? 5.4 - 2.1 * this.p.patience : 2.4
    this.frustration = mix(this.frustration, this.heldUp, 1 - Math.exp(-dt * rate))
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
    const alert = pulse(t - this.alarmAt, 0.26, 0.34, 0.93)
    const relief = pulse(t - this.clearAt, 0.48, 0.64, 1.72)
    const hello = t - this.greetingAt
    const route = smooth(0.07, 0.46, Math.abs(this.turn))
    const busy = Math.max(reading, picking)
    const outside = 1 - busy
    const blocked = this.frustration * outside
    const tension = pressure * outside * (1 - blocked)
    const ease = (1 - blocked) ** 2 * (1 - tension) * outside
    // The brows acknowledge the glance, then the cheeks rise and the
    // smile lingers as the eyes return to the path.
    const flash = pulse(hello, 0.24, 0.29, 0.64) * ease
    const greeting = pulse(hello - 0.055, 0.41 + 0.09 * p.phase, 0.67, 1.54 + 0.2 * p.phase) * ease
    const driftSmile = idle * smooth(0.02, 0.7, thought) * ease
    const thinking = idle * smooth(-0.1, -0.65, thought) * (1 - greeting) * ease
    const smile =
      (0.025 + 0.14 * relief) * warmth * ease +
      (0.1 + 0.13 * warmth) * driftSmile * (1 - greeting) +
      (0.39 + 0.27 * warmth) * greeting +
      0.15 * reading * warmth
    const press = 0.13 * thinking + (0.14 + 0.2 * rush) * tension + 0.23 * picking
    const lift =
      (0.18 + 0.14 * p.attention) * alert * outside * (1 - blocked) +
      0.09 * driftSmile +
      0.3 * flash +
      0.085 * greeting +
      (0.08 + 0.14 * p.attention) * Math.abs(scan) +
      0.15 * route * outside * (1 - blocked) +
      0.09 * reading
    const knit =
      0.045 * rush +
      0.12 * thinking +
      (0.12 + 0.19 * rush) * tension +
      0.22 * reading * (1 - warmth) +
      0.29 * picking +
      0.12 * route * rush * outside
    const breath = 0.055 + 0.036 * Math.sin(t * 1.68 + p.seed) + 0.032 * drift(t * 0.74, p.seed + 684)
    const strength = this.expressiveness
    // A sustained obstruction reads even on a reserved face. The brow
    // tightens first, followed by the corners of the mouth and the jaw.
    const frown = blocked * (0.77 + 0.19 * rush) * mix(1, strength, 0.42)
    const lips = clamp(press * strength + frown, 0, 0.96)
    return {
      smile: clamp(smile * strength, 0, 0.78),
      press: lips,
      lift: clamp(lift * strength, 0, 0.48),
      knit: clamp(knit * (1 - lift) * strength + frown * (1.14 - 0.25 * blocked), 0, 0.9),
      jaw: clamp((breath + 0.1 * alert * outside + 0.14 * smile) * (1 - lips), 0, 0.23),
      bias: (p.phase < 0.5 ? -1 : 1) * (0.14 + 0.09 * drift(t * 1.3, p.seed + 682)),
      nod:
        (0.057 + 0.042 * warmth) * ease * pulse(hello - 0.13, 0.23, 0.27, 0.68) +
        0.061 * frown -
        0.025 * flash -
        0.02 * alert * outside,
    }
  }
}

function pulse(t: number, rise: number, hold: number, end: number) {
  return smooth(0, rise, t) * smooth(end, hold, t)
}
