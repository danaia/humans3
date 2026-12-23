/// <reference types="@webgpu/types" />
import { BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import type { OptimizerWeights } from 'three-drape'
import type { Person } from './identity'
import type { Pose } from './walk'

// A single device and model serve all close-ups. Keep the solver and its
// weights off the startup path, and out of browsers without a GPU adapter.
async function resources() {
  const adapter = await navigator.gpu?.requestAdapter()
  if (!adapter) return
  const device = await adapter.requestDevice({
    requiredFeatures: adapter.features.has('shader-f16') ? ['shader-f16'] : [],
  })
  const { loadWeights } = await import('three-drape')
  const { default: url } = await import('three-drape/public/nedo-48.bin?url')
  return { device, weights: await loadWeights(url) }
}
let shared: ReturnType<typeof resources> | undefined
export async function startDrape(p: Person) {
  const gpu = await (shared ??= resources())
  if (gpu) return simulateSkirt(p, gpu.weights, gpu.device)
}

const columns = 16
const rows = 6

// Work in the pelvis frame. A street wrap or camera cut must never be
// interpreted as a 20-metre shove. Only the loose portion below the seat
// needs simulation. The rendered pleats and waistband stay in the body draw.
export async function simulateSkirt(p: Person, weights: OptimizerWeights, device?: GPUDevice) {
  const { Drape } = await import('three-drape')
  const drape = await Drape.create({
    device,
    weights,
    backend: device ? 'webgpu' : 'cpu',
    params: { iterations: 6, damping: 3, windDrag: 1.4, velocitySmoothing: 0.09 },
  })
  const xyz: number[] = [],
    triangles: number[] = []
  for (let i = 0; i <= rows; i++) {
    const t = 1 - i / rows
    for (let j = 0; j < columns; j++) {
      const a = (2 * Math.PI * j) / columns
      xyz.push(
        (p.seat + (0.018 + 0.05 * t) * p.scale) * Math.sin(a),
        -0.33 * p.scale * t,
        (0.165 + 0.026 * t) * p.depth * Math.cos(a),
      )
      if (i === rows) continue
      const l = i * columns + j,
        r = i * columns + ((j + 1) % columns)
      triangles.push(l, r, l + columns, r, r + columns, l + columns)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(xyz, 3))
  geometry.setIndex(triangles)
  const mesh = new Mesh(geometry, new MeshBasicMaterial())
  const cloth = await drape.addCloth(mesh, { pin: (_, i) => i >= rows * columns })
  const spheres = [-1, 1].map((side) =>
    [0.09, 0.19, 0.29].map((y) =>
      drape.addSphere(new Vector3(side * p.hip, -y * p.scale, 0), (0.114 - y * 0.09) * p.depth),
    ),
  )
  const offsets = Array.from({ length: columns }, () => new Vector3())
  return {
    offsets,
    async step(frame: Pose, dt: number, wind: number) {
      const inverse = frame.pelvisQ.clone().invert()
      frame.limbs.forEach(({ hip, knee }, side) => {
        spheres[side].forEach(({ center }, i) => {
          center
            .copy(hip)
            .lerp(knee, ((0.09 + 0.1 * i) * p.scale) / p.thigh)
            .sub(frame.pelvis)
            .applyQuaternion(inverse)
        })
      })
      drape.params.wind = [wind, 0, -1.6 * frame.energy]
      await drape.step(dt)
      const point = new Vector3()
      for (const [j, offset] of offsets.entries()) {
        offset.fromBufferAttribute(geometry.attributes.position, j).sub(point.fromArray(xyz, 3 * j))
        if (!Number.isFinite(offset.lengthSq())) throw Error('Invalid cloth position')
        // Limit a delayed GPU result to secondary motion, leaving clearance
        // and the current pose under synchronous control.
        offset.clampLength(0, 0.058 * p.scale)
      }
    },
    reset() {
      cloth.reset()
      offsets.forEach((o) => o.setScalar(0))
    },
    dispose() {
      drape.dispose()
      geometry.dispose()
      mesh.material.dispose()
    },
  }
}
