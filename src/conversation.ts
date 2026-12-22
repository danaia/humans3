import { noise, smooth } from './identity'

// A shared clock keeps the two turns, the listener's responses and the
// speaker's gestures together even in slow motion or when stepping frames.
export function conversation(t: number, side: number, seed: number) {
  const lead = side > 0
  const round = Math.floor(t / 9.8)
  const time = t - round * 9.8
  const change = 5.6 + 0.6 * noise(round, seed)
  const age = time - (lead ? 0 : change)
  const duration = lead ? change : 9.8 - change
  const u = age / duration
  const window = (x: number, start: number, end: number, ease: number) =>
    smooth(start, start + ease, x) * smooth(end, end - ease, x)
  const speaking = window(age, 0, duration - 0.12, 0.42)
  const listening = lead ? (time - change) / (9.8 - change) : time / change
  const accent = (x: number, center: number, width: number) => smooth(width, 0, Math.abs(x - center))
  const response = accent(listening, 0.42, 0.11) + 0.65 * accent(listening, 0.53, 0.085)
  const glance = Math.max(
    window(u, 0.02, 0.36, 0.09), window(u, 0.64, 1, 0.1),
    window(listening, 0, 0.58, 0.11), window(listening, 0.77, 1, 0.1),
  )
  const emphasis = accent(u, 0.19, 0.09) + accent(u, 0.62, 0.095) + 0.75 * accent(u, 0.78, 0.08)
  const spread = window(u, 0.36, 0.88, 0.17)
  const primary = lead ? window(u, 0, 0.94, 0.12) : 0.83 * window(u, 0.07, 0.64, 0.17)
  const secondary = lead ? window(u, 0.34, 0.92, 0.15) : 0
  // Vary the spacing of syllables and leave a breath between clauses.
  const syllable = Math.sin(16.2 * t + 1.7 * Math.sin(2.3 * t + side))
  const jaw = speaking * (1 - 0.86 * accent(u, 0.39, 0.1)) * (0.21 + 0.115 * syllable)
  return { speaking, jaw, response, glance, emphasis, spread, primary, secondary }
}
