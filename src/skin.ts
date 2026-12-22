import * as T from 'three'
import { mix, clamp } from './identity'
import { pi, rot } from './walk'

export type Tone = T.Color | string
export type Joint = number
type Weight = [Joint, Joint, number]
type Bind = Joint | Weight
export type SurfacePoint = { x: number; y: number; z: number; c: Tone; bind: Bind }
export const tint = (color: Tone, k: number) => new T.Color(color).multiplyScalar(k)
export const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)

// One skinned draw per pedestrian. Coordinates are relative to the first
// joint in a blend. The bind skeleton stands upright with both arms down.
export class Skin {
  private positions: number[] = []
  private colors: number[] = []
  private indices: number[] = []
  private weights: number[] = []
  private joints: number[] = []
  private rest: T.Vector3[] = []
  private bones: T.Bone[] = []

  joint(at = new T.Vector3()) {
    this.rest.push(at)
    return this.bones.push(new T.Bone()) - 1
  }
  set(j: Joint, p: T.Vector3, q: T.Quaternion) {
    this.bones[j].position.copy(p)
    this.bones[j].quaternion.copy(q)
  }
  // Each row winds around the girth. Connect successive rows with shared
  // normals. Shape and clothing functions can vary every sample independently.
  surface(cols: number, rows: number, point: (a: number, i: number) => SurfacePoint) {
    this.panel(cols, rows, (j, i) => point((2 * pi * j) / cols, i), true)
  }
  // Open panels can run over a shoulder or along a strap without closing
  // the two edges across the armhole.
  panel(cols: number, rows: number, point: (j: number, i: number) => SurfacePoint, wrap = false) {
    const start = this.positions.length / 3
    const stride = wrap ? cols : cols + 1
    for (let i = 0; i <= rows; i++)
      for (let j = 0; j < stride; j++) {
        const { x, y, z, c, bind } = point(j, i)
        const [one, two, w] = typeof bind === 'number' ? [bind, bind, 0] : bind
        const base = this.rest[one]
        this.positions.push(x + base.x, y + base.y, z + base.z)
        const rgb = typeof c === 'string' ? new T.Color(c) : c
        this.colors.push(rgb.r, rgb.g, rgb.b)
        this.weights.push(1 - w, w, 0, 0)
        this.joints.push(one, two, 0, 0)
        if (i !== rows && j < cols) {
          const a = start + i * stride + j,
            b = start + i * stride + ((j + 1) % stride)
          this.indices.push(a, b, a + stride, b, b + stride, a + stride)
        }
      }
  }
  ellipsoid(bind: Bind, center: T.Vector3, size: T.Vector3, c: Tone, q = rot(), n = 12) {
    const steps = Math.max(5, Math.floor(n * 0.6))
    this.surface(n, steps, (a, i) => {
      const b = pi * (i / steps - 0.5)
      const p = v(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b))
        .multiply(size)
        .applyQuaternion(q)
        .add(center)
      return { ...p, c, bind }
    })
  }
  bar(bind: Bind, a: T.Vector3, b: T.Vector3, r: number, c: Tone) {
    const q = new T.Quaternion().setFromUnitVectors(v(0, 1, 0), b.clone().sub(a).normalize())
    this.ellipsoid(bind, a.clone().lerp(b, 0.5), v(r, a.distanceTo(b) * 0.57, r), c, q, 8)
  }
  // Ascending profile [height, half width, half depth, forward offset, brightness].
  loft(bind: Bind, profile: number[][], c: Tone, cols = 24) {
    this.surface(cols, profile.length - 1, (a, i) => {
      const [y, rx, rz, z = 0, k = 1] = profile[i]
      return { x: rx * Math.sin(a), y, z: z + rz * Math.cos(a), c: tint(c, k), bind }
    })
  }
  mesh() {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(this.joints, 4))
    geo.setAttribute('skinWeight', new T.Float32BufferAttribute(this.weights, 4))
    geo.setIndex(this.indices)
    geo.computeVertexNormals()
    const mesh = new T.SkinnedMesh(geo, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 }))
    this.bones.forEach((b, i) => {
      b.position.copy(this.rest[i])
      mesh.add(b)
    })
    mesh.bind(new T.Skeleton(this.bones))
    mesh.frustumCulled = false
    mesh.castShadow = mesh.receiveShadow = true
    this.positions = []
    this.weights = []
    this.indices = []
    this.joints = []
    this.colors = []
    return mesh
  }
}

// Smooth lookup through an anatomical profile, including endpoints.
export function curve(values: number[][], y: number) {
  let k = 0
  while (k < values.length - 2 && values[k + 1][0] < y) k++
  const a = values[Math.max(0, k - 1)],
    b = values[k],
    c = values[k + 1],
    d = values[Math.min(values.length - 1, k + 2)]
  const t = clamp((y - b[0]) / (c[0] - b[0]))
  return b.map(
    (x, i) =>
      mix(x, c[i], t * t * (3 - 2 * t)) + 0.5 * t * (1 - t) * ((1 - t) * (c[i] - a[i]) + t * (b[i] - d[i])),
  )
}
