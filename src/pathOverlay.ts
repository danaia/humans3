import * as T from 'three'
import type { Walker } from './crowd'
import { horizon, interval } from './traffic'

const segments = horizon / interval
const clear = new T.Color('#44faff')
const close = new T.Color('#ffad35')
const border = new T.Color('#0b1b2b')

// Draw the forecasts in the same ground plane as the shoes. A dark rim
// keeps the strokes visible across both the asphalt and white stripes.
export function pathOverlay(capacity: number) {
  const group = new T.Group()
  group.visible = false
  const material = new T.MeshBasicMaterial({
    transparent: true, opacity: .95, depthWrite: false, toneMapped: false,
    side: T.DoubleSide, forceSinglePass: true,
  })
  function batch(shape: T.BufferGeometry, count: number) {
    const mesh = new T.InstancedMesh(shape, material, capacity * count)
    mesh.frustumCulled = false
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.renderOrder = 1 + group.children.length
    group.add(mesh)
    return mesh
  }
  const arrow = new T.BufferGeometry()
  arrow.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, -.5, 0, -1, .5, 0, -1], 3))
  const layers = [true, false].map(outline => ({
    outline,
    lines: batch(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), segments),
    dots: batch(new T.CircleGeometry(1, 24).rotateX(-Math.PI / 2), 1),
    tips: batch(arrow, 1),
    stops: batch(new T.RingGeometry(outline ? .67 : .76, outline ? 1.1 : 1, 32).rotateX(-Math.PI / 2), 1),
  }))
  const meshes = layers.flatMap(({ lines, dots, tips, stops }) => [lines, dots, tips, stops])
  const points = Array.from({ length: segments + 1 }, () => new T.Vector3())
  const transform = new T.Object3D()
  function stamp(mesh: T.InstancedMesh, color: T.Color, x: number, z: number, yaw: number, width: number, length: number) {
    transform.position.set(x, .012, z)
    transform.rotation.y = yaw
    transform.scale.set(width, 1, length)
    transform.updateMatrix()
    mesh.setMatrixAt(mesh.count, transform.matrix)
    mesh.setColorAt(mesh.count, color)
    mesh.count++
  }

  function update(walkers: Walker[], camera: T.Camera) {
    for (const mesh of meshes) mesh.count = 0
    for (const w of walkers) {
      if (w.opacity < .2 || (w.station && !w.speed)) continue
      // Sample the planner at display time, including the full two seconds
      // after a pause or a frame step, without advancing the traffic clock.
      for (let i = 0; i <= segments; i++) w.predict(i * interval, points[i])
      const start = points[0], end = points[segments], middle = points[segments / 2]
      const distance = start.distanceTo(end)
      const scale = T.MathUtils.clamp(camera.position.distanceTo(start) / 24, .8, 1.8)
      const size = Math.min(scale, distance / .8)
      // Trim the shaft inside the arrowhead. A slowing walker can cover
      // less than the length of the arrow in the final quarter second.
      let last = segments - 1
      while (last > 0 && points[last].distanceTo(end) < .22 * size) last--
      const heading = Math.atan2(end.x - points[last].x, end.z - points[last].z)
      const dx = Math.sin(heading), dz = Math.cos(heading)
      const tint = w.forecast.interest > .12 ? close : clear
      for (const { outline, lines, dots, tips, stops } of layers) {
        const color = outline ? border : tint
        if (distance < .18) {
          stamp(stops, color, start.x, start.z, 0, .28, .28)
          continue
        }
        const width = scale * (outline ? .114 : .067)
        for (let i = 0; i <= last; i++) {
          const a = points[i], b = points[i + 1]
          const x = i === last ? end.x - .22 * size * dx : b.x
          const z = i === last ? end.z - .22 * size * dz : b.z
          const length = Math.hypot(x - a.x, z - a.z)
          if (length < .001) continue
          const yaw = Math.atan2(x - a.x, z - a.z)
          stamp(lines, color, (a.x + x) / 2, (a.z + z) / 2, yaw, width, length + .008)
        }
        const radius = size * (outline ? .123 : .092)
        if (middle.distanceTo(end) > .4 * size)
          stamp(dots, color, middle.x, middle.z, 0, radius, radius)
        const tip = size * (outline ? .38 : .29)
        const inset = outline ? 0 : .062 * size
        stamp(tips, color, end.x - inset * dx, end.z - inset * dz, heading, tip, tip)
      }
    }
    for (const mesh of meshes) {
      if (!mesh.count) continue
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor!.needsUpdate = true
    }
  }
  return { group, update }
}
