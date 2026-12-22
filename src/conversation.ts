import { drift, noise, smooth } from './identity'

// A shared clock keeps the two turns, the listener's responses and the
// speaker's gestures together even in slow motion or when stepping frames.
export function conversation(t: number, side: number, seed: number) {
  const lead = side > 0
  const clock = t + 0.84
  const round = Math.floor(clock / 9.8)
  const time = clock - round * 9.8
  const change = 5.6 + 0.6 * noise(round, seed)
  const age = time - (lead ? 0 : change)
  const duration = lead ? change : 9.8 - change
  const u = age / duration
  const window = (x: number, start: number, end: number, ease: number) =>
    smooth(start, start + ease, x) * smooth(end, end - ease, x)
  const speaking = window(age, 0, duration - 0.12, 0.42)
  const listening = lead ? (time - change) / (9.8 - change) : time / change
  const accent = (x: number, center: number, width: number) => smooth(width, 0, Math.abs(x - center))
  const answer = 0.42 + 0.08 * noise(round, seed + side)
  const response = accent(listening, answer, 0.11) + 0.65 * accent(listening, answer + 0.11, 0.085)
  const glance = Math.max(
    window(u, 0.02, 0.36, 0.09), window(u, 0.64, 1, 0.1),
    window(listening, 0, answer + 0.19, 0.11), window(listening, 0.77, 1, 0.1),
  )
  const broad = smooth(-0.8, 0.45, noise(round, seed + 16))
  const first = 0.19 + 0.05 * noise(round, seed + 4)
  const emphasis = accent(u, first, 0.1) + accent(u, 0.55 + 0.08 * broad, 0.1) +
    (0.5 + 0.3 * broad) * accent(u, 0.79, 0.085)
  const spread = (0.4 + 0.6 * broad) * window(u, 0.36, 0.89, 0.18)
  const primary = lead ? window(u, 0, 0.94, 0.12) : 0.78 * window(u, 0.07, 0.64, 0.17)
  const secondary = lead ? broad * window(u, 0.34, 0.92, 0.15) : 0
  const sweep = drift(t * 1.37, seed + side * 31)
  // Vary the spacing of syllables and leave a breath between clauses.
  const syllable = Math.sin(16.2 * t + 1.7 * Math.sin(2.3 * t + side))
  const jaw = speaking * (1 - 0.86 * accent(u, 0.39, 0.1)) * (0.21 + 0.115 * syllable)
  return { speaking, jaw, response, glance, emphasis, spread, primary, secondary, sweep }
}

// Independent phrases for the two calls. Vary the breath, stress and
// length of the reply each time, including on subsequent street crossings.
export function phoneCall(t: number, side: number, seed: number) {
  const broad = side < 0
  const clock = (t + (broad ? 1.1 : 0.87)) / ((broad ? 7.8 : 5.9) + 0.68 * noise(0, seed + 94))
  const phrase = Math.floor(clock)
  const u = clock - phrase
  const vary = (channel: number) => noise(phrase, seed + channel)
  const end = (broad ? 0.71 : 0.59) + 0.1 * vary(95)
  const speech = u / end
  const listen = (u - end) / (1 - end)
  const pulse = (phase: number, at: number, width: number) => smooth(width, 0, Math.abs(phase - at))
  const speaking = smooth(0, 0.12, speech) * smooth(1, 0.86, speech)
  const response =
    pulse(listen, 0.36 + 0.13 * vary(96), 0.16) +
    0.69 * smooth(-0.7, 0.4, vary(103)) * pulse(listen, 0.7, 0.14)
  const stress = 0.47 + 0.09 * vary(97)
  const emphasis =
    pulse(speech, 0.2 + 0.045 * vary(98), 0.13) +
    pulse(speech, stress, broad ? 0.16 : 0.105) +
    smooth(-0.9, 0.28, vary(99)) * pulse(speech, 0.76 + 0.05 * vary(100), 0.13)
  const spread = (0.69 + 0.29 * vary(101)) * pulse(speech, broad ? stress : 0.73, broad ? 0.37 : 0.21)
  const energy = broad ? 0.96 + 0.04 * vary(104) : 0.87 + 0.12 * vary(104)
  const primary = energy * smooth(0, 0.17, speech) * smooth(1.06, 0.82, speech)
  const sweep = drift(t * (broad ? 0.91 : 1.32), seed + 102)
  const syllable = Math.sin((broad ? 15.7 : 17.6) * t + 1.65 * Math.sin(2.4 * t + seed))
  const jaw =
    speaking * (1 - 0.72 * pulse(speech, stress + 0.14, 0.1)) * (0.19 + 0.092 * syllable + 0.062 * emphasis)
  return { speaking, jaw, response, glance: 0, emphasis, spread, primary, secondary: 0, sweep }
}
