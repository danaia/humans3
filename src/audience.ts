import { clamp, smooth } from './identity'
import type { Walker } from './crowd'

export const stage = { x: -10.48, z: 7.45, yaw: 1.52, seated: false }

// The audience faces the plane of the throws, just in front of Nico.
const focusX = stage.x + .41 * Math.sin(stage.yaw)
const focusZ = stage.z + .41 * Math.cos(stage.yaw)
export function audiencePlace(age: number) {
  const [x, z] = age === 9 ? [-8.48, 8.02] : [-8.96, 7.17]
  return { x, z, yaw: Math.atan2(focusX - x, focusZ - z), seated: false }
}

export function sitting(t: number, age: number) {
  return clamp((t - 4) / (age === 9 ? 1.78 : 1.5))
}

// The hips first sink between planted shoes, then roll back onto the
// pavement. The arms reach forward to balance before settling on the knees.
export function spectator(w: Walker) {
  const { p, time: t } = w
  const u = sitting(t, p.age!)
  const down = smooth(.045, .865, u)
  const fold = smooth(0, .49, u) * smooth(.94, .55, u)
  const back = p.legs * (p.age === 9 ? .65 : .72) * smooth(.12, .91, u)
  const settle = smooth(.7, 1, u)
  const reach = smooth(0, .47, u)
  const watch = w.show?.watch(t)
  const distance = Math.hypot(focusX - w.station!.x, focusZ - w.station!.z) + back
  const target = 1.76 + .64 * (watch?.elevation ?? 0)
  const aim = (height: number) => Math.atan2(target - height, distance)
  const turn = (watch?.focus ?? 0) / distance
  return { down, fold, back, settle, reach, aim, turn }
}
