import * as T from 'three'

// Detail follows apparent size. Limit supersampling on high-density displays
// so a high pixel ratio doesn't turn a whole street into portraits.
export function focalPixels(camera: T.PerspectiveCamera, bufferHeight: number) {
  return 0.5 * Math.min(bufferHeight, 1080) * camera.projectionMatrix.elements[5]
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
