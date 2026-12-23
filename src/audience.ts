import { clamp, noise, smooth } from './identity'
import { phraseTime } from './juggle'
import type { Walker } from './crowd'

export const stage = { x: -10.48, z: 7.45, yaw: 1.52, seated: false }

// The audience faces the plane of the throws, just in front of Nico.
const focusX = stage.x + .41 * Math.sin(stage.yaw)
const focusZ = stage.z + .41 * Math.cos(stage.yaw)
export function audiencePlace(age: number) {
  const [x, z] = age === 9 ? [-8.88, 7.72] : [-9.01, 7.27]
  return { x, z, yaw: Math.atan2(focusX - x, focusZ - z), seated: false }
}

const mia = { start: .45, strides: 4, sit: 4, duration: 1.78, hits: [.52, .96, 1.32, 1.67, 2.06, 2.55] }
const leo = { start: 1.82, strides: 6, sit: 6.04, duration: 1.5, hits: [.43, .73, .99, 1.27, 1.87, 2.14, 2.4, 2.72] }
export const cues = (age: number) => age === 9 ? mia : leo

export function sitting(t: number, age: number) {
  const { sit, duration } = cues(age)
  return clamp((t - sit) / duration)
}

// Mia draws one hand back, then closes the gap a little faster than
// she opened it. Vary timing and reach per stroke without frame noise.
function miaStroke(beat: number, round: number) {
  let from = .04
  for (let i = 0; i <= mia.hits.length; i++) {
    const to = i === mia.hits.length ? from + .54
      : mia.hits[i] + .025 * noise(i, 157 + round)
    if (beat <= to) {
      const apex = from + (to - from) * .51
      const open = (i ? smooth(from + .014, apex, beat) : 1) *
        (i === mia.hits.length ? 1 : smooth(to - .014, apex, beat))
      const width = i === mia.hits.length ? 1 : .92 + .11 * noise(i + 15, 291 + round)
      return open * width
    }
    from = to
  }
  return 1
}

// React at the end of every second trick. Leo notices Mia, copies her,
// pauses with open hands, then finishes with another flurry of claps.
export function applause(t: number, age: number) {
  const little = age === 4
  const period = 2 * phraseTime
  const round = Math.round(t / period)
  const delay = little ? .73 + .09 * Math.sin(round * 3.8) : 0
  const beat = t - round * period + .55 - delay
  const { hits } = cues(age)
  const end = hits[hits.length - 1]
  const raise = round ? smooth(0, little ? .39 : .46, beat) * smooth(end + .68, end + .16, beat) : 0
  const grin = round ? smooth(-.25, .35, beat) * smooth(end + 1.55, end + .18, beat) : 0
  const glance = round && little ? smooth(-.58, -.23, beat) * smooth(.25, -.06, beat) : 0
  let open = 1
  if (raise && little) {
    for (const hit of hits) open = Math.min(open, smooth(.014, .143, Math.abs(beat - hit)))
  } else if (raise) open = miaStroke(beat, round)
  const sway = little ? 0 : raise * Math.sin(beat * 3.8 + .37 * round)
  const bounce = little ? raise * .066 * Math.sin(beat * 10.4)
    : .025 * sway + raise * (.025 - .033 * open)
  return { raise, open, bounce, sway, grin, glance }
}

// The hips first sink between planted shoes, then roll back onto the
// pavement. The arms reach forward to balance before settling on the knees.
export function spectator(w: Walker, x: number, z: number) {
  const { p, time: t } = w
  const u = sitting(t, p.age!)
  const down = smooth(.045, .865, u)
  const fold = smooth(0, .49, u) * smooth(.94, .55, u)
  const back = p.legs * (p.age === 9 ? .65 : .72) * smooth(.12, .91, u)
  const settle = smooth(.7, 1, u)
  const reach = smooth(0, .47, u)
  const watch = w.show?.watch(t)
  const distance = Math.hypot(focusX - x, focusZ - z) + back
  const target = 1.76 + .64 * (watch?.elevation ?? 0)
  const aim = (height: number) => Math.atan2(target - height, distance)
  const turn = (watch?.focus ?? 0) / distance
  return { down, fold, back, settle, reach, aim, turn, ...applause(t, p.age!) }
}
