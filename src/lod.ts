import * as T from 'three'

// Detail follows apparent size. Limit supersampling on high-density displays
// so a high pixel ratio doesn't turn a whole street into portraits.
export function focalPixels(camera: T.PerspectiveCamera, bufferHeight: number) {
  return 0.5 * Math.min(bufferHeight, 1080) * camera.projectionMatrix.elements[5]
}

// Include ground shadows as well as the body. A person just outside
// the frame can still cast a visible shadow into it.
export function crowdBounds(
  box: T.Box3, center: T.Vector3, height: number, reach: number, light: T.Vector3,
) {
  const shadow = height / light.y
  box.min.set(center.x - reach - Math.max(0, light.x * shadow), -.05,
    center.z - reach - Math.max(0, light.z * shadow))
  box.max.set(center.x + reach + Math.max(0, -light.x * shadow), height,
    center.z + reach + Math.max(0, -light.z * shadow))
  return box
}

// Change resolution only after sustained load. Ignore tab switches and
// let a fast display recover one step at a time to avoid reallocating
// render targets every time a pedestrian passes the camera.
const playbackScales = [1, .85, .72, .60]
export class PlaybackResolution {
  private tier = 0
  private elapsed = 0
  private frames = 0
  private recovery = 0
  private recoveryWindows = 4

  get scale() {
    return playbackScales[this.tier]
  }

  reset() {
    this.elapsed = this.frames = this.recovery = 0
  }

  sample(dt: number) {
    if (dt <= 0 || dt > .25) {
      this.reset()
      return false
    }
    this.elapsed += dt
    this.frames++
    if (this.elapsed < .75) return false
    const average = this.elapsed / this.frames
    this.elapsed = this.frames = 0
    if (average > .0195) {
      this.recovery = 0
      if (this.tier === playbackScales.length - 1) return false
      if (this.tier > 0) this.recoveryWindows = Math.min(16, this.recoveryWindows + 2)
      this.tier++
      return true
    }
    if (average < .0175 && this.tier > 0) {
      this.recovery++
      if (this.recovery >= this.recoveryWindows) {
        this.tier--
        this.recovery = 0
        return true
      }
    } else this.recovery = 0
    return false
  }
}

const boundaries = [130, 64, 32]
export function levelFor(pixels: number, previous?: number) {
  // Leave a dead band around each boundary. A head bob or a small camera
  // movement shouldn't toggle the mesh on every step. Allow instant cuts.
  let level = previous ?? 0
  const margin = previous === undefined ? 0 : 0.09
  while (level > 0 && pixels > boundaries[level - 1] * (1 + margin)) level--
  while (level < boundaries.length && pixels < boundaries[level] * (1 - margin)) level++
  return level
}

// All levels refer to the same vertices. Only the draw range changes during
// playback, so switching resolution needs no uploads or extra draw calls.
export function indexLevels(sets: ArrayLike<number>[]) {
  const indices = new Uint16Array(sets.reduce((n, set) => n + set.length, 0))
  let start = 0
  const ranges = sets.map((set) => {
    indices.set(set, start)
    const range = { start, count: set.length }
    start += set.length
    return range
  })
  return { indices, ranges }
}

export function installLevels(
  mesh: T.Mesh<T.BufferGeometry, T.Material>,
  levels: ReturnType<typeof indexLevels>,
) {
  const { geometry } = mesh
  const { ranges, indices } = levels
  geometry.setIndex(new T.BufferAttribute(indices, 1))
  let active = ranges[0]
  const hidden = { start: 0, count: 0 }
  geometry.drawRange = active
  // The street light resolves roughly 26 texels across a head. Keep this
  // silhouette independent of the viewer, including for offscreen casters.
  mesh.onBeforeShadow = () => {
    geometry.drawRange = ranges[3]
  }
  mesh.onAfterShadow = () => {
    geometry.drawRange = active
  }
  return (level: number) => {
    active = mesh.material.opacity === 0 ? hidden : ranges[level]
    geometry.drawRange = active
  }
}
