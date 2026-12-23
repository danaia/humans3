import * as T from 'three'
import { mix, seededRandom, smooth } from './identity'
import take from './juggle.json'

const beat = 11 / 30
const tau = 2 * Math.PI
const gravity = 9.81
export const ballRadius = .04
export const phraseTime = 12 * beat
const eventTime = (n: number) => n * beat + .028 * Math.sin(tau * n / 12) + .009 * Math.sin(tau * n / 6)

export const tricks = ['Columns', 'Tennis', 'Box', 'Reverse cascade', 'Three-ball flash', 'Half shower'] as const
type Trick = typeof tricks[number]
type Point = { time: number, center: T.Vector3, velocity: T.Vector3 }
type Exchange = { side: number, catch: Point, release: Point }
const right = -1, left = 1

// A score describes contacts, not sampled ball paths. The same colour
// comes back every third entry, even when the hands throw in unison.
function score(trick: Trick, scale: number) {
  function point(time: number, x: number, y: number, z: number, vx: number, vy: number): Point {
    return {
      time: eventTime(time),
      center: new T.Vector3(x, y, z).multiplyScalar(scale),
      velocity: new T.Vector3(vx, vy, 0).multiplyScalar(scale),
    }
  }
  const events: Exchange[] = Array.from({ length: 12 }, (_, i) => {
    const side = i % 2 ? left : right
    const variant = (n: number) => Math.sin(tau * n / 12 + .8)
    return {
      side,
      catch: point(i - 1, side * (.314 - .016 * variant(i - 1)), 1.203 + .015 * variant(i - 1),
        .386 + .008 * Math.cos(tau * (i - 1) / 6), .28 * side, -1.27),
      release: point(i, side * (.112 + .017 * variant(i)), 1.238 + .015 * variant(i),
        .404 + .008 * Math.cos(tau * i / 6), -.46 * side, 1.62),
    }
  })
  const extra: Exchange[] = []
  if (trick === 'Columns' || trick === 'Box') {
    // Two outside balls rise together in columns. In the box, a low
    // horizontal pass shuttles beneath the alternating vertical throws.
    const box = trick === 'Box'
    const lane = box ? .275 : .312
    function vertical(side: number, arrival: number, toss: number, x = side * lane): Exchange {
      return {
        side,
        catch: point(arrival, x, 1.21, .407, 0, -1.25),
        release: point(toss, x, 1.237, .407, 0, 1.67),
      }
    }
    function pass(side: number, toss: number): Exchange {
      return {
        side,
        catch: point(toss - .88, side * .235, 1.135, .365, side * .46, -.68),
        release: point(toss, side * .195, 1.135, .365, -side * 1.35, .73),
      }
    }
    // Launch the incoming middle ball closer to the centre line, so
    // it clears the ball descending into the outside hand.
    events[1].release.center.x = .052 * scale
    events[2].release = vertical(right, 1, 2.5).release
    events[3] = vertical(left, 1.93, 2.5)
    events[6] = vertical(left, 4.59, 5.5)
    events[8] = vertical(right, 7.59, 8.5)
    events[9] = vertical(left, 7.59, 8.5)
    if (box) {
      events[2].release = pass(right, 2.5).release
      events[4] = vertical(right, 3.12, 4)
      events[5] = pass(left, 4)
      events[7] = vertical(right, 6.12, 7)
      extra.push(pass(right, 5.5), pass(left, 7))
    } else {
      events[4] = vertical(right, 3.12, 4, 0)
      events[5] = vertical(right, 4.59, 5.5)
      events[7] = vertical(left, 6.12, 7, 0)
    }
    events[10].catch = point(9.12, box ? -lane : 0, 1.21, .407, 0, -1.2)
  } else if (trick === 'Three-ball flash') {
    // Compress three releases, then delay all three landings. The gap
    // between the last toss and first catch leaves both hands free.
    events[3].release.center.x = .075 * scale
    events[3].release.center.z = .468 * scale
    events[5].catch.center.x = .362 * scale
    for (let k = 0; k < 3; k++) {
      const launch = events[k + 3].release
      const arrival = events[k + 6].catch
      launch.time = eventTime(2.8 + .84 * k)
      arrival.time = eventTime(5.46 + .86 * k)
      launch.velocity.y *= 1.21
      arrival.velocity.y *= 1.18
    }
  } else {
    // Tennis sends the same colour over the top. A half shower uses
    // every throw from one hand. Reverse cascade turns both hands out.
    const every = trick === 'Tennis' ? 3 : trick === 'Half shower' ? 2 : 1
    for (let i = 2; i <= 8; i += every) {
      const s = events[i].side
      const high = every === 1 ? .042 : .17
      const lead = every === 3 ? .146 : every === 2 ? .103 : 0
      events[i].release = point(i - lead, .364 * s, 1.255 + high, .51, -.48 * s, 1.65)
      // The underneath throw travels in a separate plane.
      if (i === 2 || every > 1) events[i - 1].release.center.z = .356 * scale
      if (i === 8 || every > 1) events[(i + 4) % 12].catch.center.z = .356 * scale
      events[i + 3].catch = point(i + 2 + lead, -.122 * s, 1.218 + high, .485, -.3 * s, -1.2)
    }
  }
  // Lead in and out with the same two cascade throws in every score.
  const shift = (p: Point, dt: number) => ({ ...p, time: p.time + dt })
  const shifted = (e: Exchange, dt: number) => ({
    side: e.side, catch: shift(e.catch, dt), release: shift(e.release, dt),
  })
  const loop = [...events.slice(-3).map(e => shifted(e, -phraseTime)), ...events,
    ...events.slice(0, 3).map(e => shifted(e, phraseTime))]
  const hands = [right, left].map(s => loop.concat(extra).filter(e => e.side === s).sort((a, b) => a.catch.time - b.catch.time))
  const colors = [0, 1, 2].map(id => loop.filter((_, i) => i % 3 === id))
  // The red ball makes two additional passes during the box.
  colors[2].push(...extra)
  colors[2].sort((a, b) => a.catch.time - b.catch.time)
  return { hands, colors }
}

function current(events: Exchange[], t: number) {
  let i = 0
  while (i + 1 < events.length && events[i + 1].catch.time <= t) i++
  return i
}

function hand(events: Exchange[], t: number, scale: number, flash: boolean) {
  const i = current(events, t)
  const e = events[i], side = e.side
  const loaded = t < e.release.time
  const from = loaded ? e.catch : e.release
  const to = loaded ? e.release : events[i + 1].catch
  const seconds = to.time - from.time
  const u = (t - from.time) / seconds
  const center = from.center.clone().lerp(to.center, smooth(0, 1, u))
  // Match velocities on either side of each release and catch. On
  // longer rests, let the hand settle instead of digging a deeper scoop.
  const rest = Math.max(0, seconds - beat) * 8
  const a = u * (1 - u) ** 2 * seconds / (1 + rest * u)
  const b = u ** 2 * (u - 1) * seconds / (1 + rest * (1 - u))
  center.addScaledVector(from.velocity, a).addScaledVector(to.velocity, b)
  const scoop = Math.sin(Math.PI * u) * (loaded ? 1 : -1)
  center.z -= .022 * scoop
  let curl = .2 + .27 * scoop + .09 * scoop ** 2
  const palm = new T.Quaternion().setFromEuler(new T.Euler(
    -.12 + .15 * scoop, side * (Math.PI / 2 - .28 - .22 * scoop), -side * Math.PI / 2, 'YXZ',
  ))
  if (flash && !loaded) {
    const clap = smooth(eventTime(4.48), eventTime(4.94), t) * smooth(eventTime(5.46), eventTime(5), t)
    if (clap) {
      const q = new T.Quaternion().setFromEuler(new T.Euler(-1.92, 0, 0))
      const contact = new T.Vector3(-side * .033, 1.38, .39).multiplyScalar(scale)
      center.lerp(contact, clap)
      palm.slerp(q, clap)
      curl *= 1 - clap
    }
  }
  return { side, center, palm, curl }
}

export type CatchHand = ReturnType<typeof hand>

// Alternate two-handed figures with crossing patterns. Shuffle each
// group independently so each set covers all six without a repeat.
export class Routine {
  private readonly scores
  private set = -1
  private sightline = { time: -1, focus: 0, elevation: 0 }
  private order: Trick[] = []
  constructor(private readonly scale: number, private readonly seed: number) {
    this.scores = new Map(tricks.map(name => [name, score(name, scale)]))
  }
  name(time: number) {
    const index = Math.floor(time / phraseTime)
    const set = Math.floor(index / tricks.length)
    if (set !== this.set) {
      const random = seededRandom(this.seed + Math.imul(set, 0x9e3779b9))
      const shuffle = (parity: number) => {
        const group = tricks.filter((_, i) => i % 2 === parity)
        for (let i = group.length - 1; i > 0; i--) {
          const j = Math.floor(random() * (i + 1))
          ;[group[i], group[j]] = [group[j], group[i]]
        }
        return group
      }
      const crossing = shuffle(1)
      this.order = shuffle(0).flatMap((name, i) => [name, crossing[i]])
      this.set = set
    }
    return this.order[index % tricks.length]
  }
  // The two spectators follow the same airborne targets as Nico.
  // Reuse his sample when all three poses share a simulation tick.
  watch(time: number) {
    if (this.sightline.time !== time) this.sample(time)
    return this.sightline
  }
  sample(time: number) {
    const t = time - Math.floor(time / phraseTime) * phraseTime
    const name = this.name(time)
    const { hands, colors } = this.scores.get(name)!
    const flash = name === 'Three-ball flash'
    const arms = hands.map(events => hand(events, t, this.scale, flash))
    const balls = colors.map(events => {
      const i = current(events, t)
      const { side, release } = events[i]
      if (t < release.time) return arms[side === right ? 0 : 1].center.clone()
      const target = events[i + 1].catch
      const age = t - release.time
      const flight = target.time - release.time
      const point = release.center.clone().lerp(target.center, age / flight)
      point.y += .5 * gravity * age * (flight - age)
      return point
    })
    const f = (t / phraseTime * take.length) % take.length
    const j = Math.floor(f)
    const base = take[j].map((v, k) => mix(v, take[(j + 1) % take.length][k], f - j))
    // Follow the upper part of the pattern. Weighting by height avoids
    // snapping the gaze between balls as they pass each other.
    let sum = 0, x = 0, y = 0
    for (const ball of balls) {
      const weight = smooth(1.3, 2.2, ball.y)
      sum += weight
      x += weight * ball.x
      y += weight * (ball.y - 1.7)
    }
    const lift = flash ? smooth(2.6, 4.1, t / beat) * smooth(8, 6, t / beat) : 0
    const focus = x / (.35 + sum)
    const elevation = y / (.35 + sum) + .16 * lift
    this.sightline = { time, focus, elevation }
    return { balls, arms, base, focus, elevation, lift }
  }
}

export function jugglingBalls(depth: T.Material) {
  const shape = new T.SphereGeometry(ballRadius, 32, 20)
  const material = new T.MeshStandardMaterial({ roughness: .39, metalness: .04 })
  const mesh = new T.InstancedMesh(shape, material, 3)
  mesh.boundingSphere = new T.Sphere()
  mesh.castShadow = mesh.receiveShadow = true
  mesh.customDepthMaterial = depth
  const colors = [0xffb51a, 0x19d8f2, 0xff3850]
  colors.forEach((c, i) => mesh.setColorAt(i, new T.Color(c)))
  const matrix = new T.Matrix4()
  return {
    mesh, material,
    update(balls: T.Vector3[]) {
      balls.forEach((p, i) => mesh.setMatrixAt(i, matrix.makeTranslation(p.x, p.y, p.z)))
      mesh.instanceMatrix.needsUpdate = true
      mesh.boundingSphere!.setFromPoints(balls).radius += ballRadius
    },
    dispose() {
      mesh.dispose()
      shape.dispose()
      material.dispose()
    },
  }
}
