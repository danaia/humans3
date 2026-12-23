import { Vector3, type Camera } from 'three'
import type { Walker } from './crowd'
import { clamp, smooth } from './identity'

async function loadMix(context: AudioContext, master: GainNode) {
  async function decode(name: string) {
    const response = await fetch('/audio/' + name)
    if (!response.ok) throw new Error(`Cannot load ${name}`)
    return context.decodeAudioData(await response.arrayBuffer())
  }

  const [trees, road, cafe, shoes] = await Promise.all([
    decode('trees.mp3'), decode('road.mp3'), decode('cafe.mp3'), decode('steps.wav'),
  ])
  // Each recording has its own crossfade baked in and 250 ms of extra
  // audio on either side to keep the loop clear of MP3 encoder padding.
  function loop(buffer: AudioBuffer, seconds: number) {
    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = true
    source.loopStart = .25
    source.loopEnd = .25 + seconds
    const volume = context.createGain()
    source.connect(volume).connect(master)
    source.start(0, source.loopStart)
    return volume.gain
  }
  loop(trees, 27)
  loop(road, 31)
  const chatter = loop(cafe, 43)
  const listener = new Vector3()
  const right = new Vector3()
  const offset = new Vector3()
  const last = new WeakMap<Walker, Walker['now']>()

  return function update(camera: Camera, target: Vector3, walkers: Walker[]) {
    // Listen just behind the subject so a long lens doesn't put the
    // listener a whole block away. Keep elevation for the overhead view.
    listener.lerpVectors(target, camera.position, .32)
    listener.y = Math.max(1.6, camera.position.y)
    right.setFromMatrixColumn(camera.matrixWorld, 0)
    const nearShops = smooth(2, 9, Math.abs(listener.x))
    const streetLevel = smooth(18, 3, listener.y)
    chatter.setTargetAtTime(.45 + (.52 + .36 * nearShops) * streetLevel, context.currentTime, .3)
    for (const w of walkers) {
      const previous = last.get(w)
      if (previous === w.now) continue
      last.set(w, w.now)
      // A new cast or a route wrap replaces the footprints without a landing.
      if (previous !== w.prev || w.now.move < .08) continue
      offset.subVectors(w.now.print, listener)
      const distance = offset.length()
      if (distance >= 8) continue
      const strength = (1 - distance / 8) ** 2 * clamp(w.now.move) * w.opacity
      if (strength < .01) continue
      const step = context.createBufferSource()
      step.buffer = shoes
      step.playbackRate.value = .86 + .24 * w.p.phase + .08 * Math.random()
      const pan = context.createStereoPanner()
      pan.pan.value = .88 * offset.dot(right) / distance
      const gain = context.createGain()
      gain.gain.value = .62 * strength
      step.connect(gain).connect(pan).connect(master)
      // Twenty individual shoe contacts, each in a 400 ms slot.
      step.start(0, Math.floor(Math.random() * 20) * .4, .4)
    }
  }
}

export function streetAmbience(onChange: (enabled: boolean, failed: boolean) => void) {
  let context: AudioContext | undefined
  let master: GainNode
  let update: Awaited<ReturnType<typeof loadMix>> | undefined
  let enabled = false
  let playing = false
  let suspendTimer = 0
  const audible = () => enabled && playing && !document.hidden

  function failed(error: unknown) {
    console.warn('Street ambience unavailable', error)
    enabled = false
    update = undefined
    void context?.close()
    context = undefined
    onChange(false, true)
  }

  function sync() {
    if (!context) return
    clearTimeout(suspendTimer)
    if (audible()) {
      void context.resume().catch(failed)
    } else {
      suspendTimer = window.setTimeout(() => context?.suspend(), 160)
    }
    master.gain.setTargetAtTime(audible() && update ? .85 : 0, context.currentTime, audible() ? .14 : .022)
  }
  document.addEventListener('visibilitychange', sync)

  return {
    toggle() {
      enabled = !enabled
      onChange(enabled, false)
      if (!context) {
        try {
          context = new AudioContext()
          master = context.createGain()
          master.gain.value = 0
          master.connect(context.destination)
          loadMix(context, master).then(mix => {
            update = mix
            sync()
          }).catch(failed)
        } catch (error) {
          failed(error)
          return
        }
      }
      sync()
    },
    setPlaying(value: boolean) {
      playing = value
      sync()
    },
    frame(camera: Camera, target: Vector3, walkers: Walker[]) {
      if (audible()) update?.(camera, target, walkers)
    },
  }
}
