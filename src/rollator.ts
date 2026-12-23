import * as T from 'three'
import { drift, noise, smooth, type Person } from './identity'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

// All dimensions are in metres relative to the user's route centre.
// The hand solve, wheel rotation and traffic reservations share this frame.
export const grip = { x: .244, y: .833, z: .411 }
export const frontAxle = .722
export const frameReach = frontAxle + .087

// Choose pace per pair of footfalls. A brief hesitation belongs to the
// longer right stance. Let the following step recover some of that time.
export function supportedStep(p: Person, seed: number, n: number, side: number) {
  const cycle = Math.floor(n / 2)
  const pace = drift(n * .21, seed + 81)
  const pause = smooth(.53, .88, noise(cycle, seed + 28)) * (side < 0 ? 1 : .48)
  const timing = 1 - .21 * pace + .39 * pause + .046 * noise(n, seed + 42)
  const length = 1 + .11 * pace - .23 * pause
  return {
    duration: 60 / p.cadence * timing * (1 - side * .145),
    stride: p.step * length * (1 - side * .135),
  }
}

const rearAxle = .164
const radius = .087
const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const up = v(0, 1, 0)

export function rollatorModel(depth: T.Material, contact: T.Texture) {
  const group = new T.Group()
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: .46, metalness: .24 })
  const parts: T.BufferGeometry[] = []
  const black = 0x212429, rubber = 0x303134, alloy = 0xc5cbd1, enamel = 0x276573
  function add(geometry: T.BufferGeometry, color: number) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    if (g !== geometry) geometry.dispose()
    const rgb = new Float32Array(g.attributes.position.count * 3)
    const tint = new T.Color(color)
    for (let i = 0; i < rgb.length; i += 3) tint.toArray(rgb, i)
    g.setAttribute('color', new T.BufferAttribute(rgb, 3))
    parts.push(g)
  }
  function bar(a: T.Vector3, b: T.Vector3, r: number, color: number) {
    const q = new T.Quaternion().setFromUnitVectors(up, b.clone().sub(a).normalize())
    const mid = a.clone().lerp(b, .5)
    add(new T.CylinderGeometry(r, r, a.distanceTo(b), 12).applyQuaternion(q)
      .translate(mid.x, mid.y, mid.z), color)
  }
  function tube(points: T.Vector3[], r: number, color: number) {
    add(new T.TubeGeometry(new T.CatmullRomCurve3(points), 24, r, 8), color)
  }
  function box(w: number, h: number, d: number, x: number, y: number, z: number, color: number) {
    add(new RoundedBoxGeometry(w, h, d, 2, .014).translate(x, y, z), color)
  }
  function combine() {
    const merged = mergeGeometries(parts)
    for (const g of parts) g.dispose()
    parts.length = 0
    return merged
  }
  function insert(mesh: T.Mesh) {
    mesh.castShadow = mesh.receiveShadow = true
    mesh.customDepthMaterial = depth
    group.add(mesh)
  }

  // Molded seat with a small fabric bag, folding braces and padded backrest.
  box(.42, .044, .211, 0, .55, .594, black)
  box(.362, .154, .162, 0, .449, .612, 0x333a40)
  box(.354, .012, .008, 0, .476, .695, 0x9aabad)
  tube([v(-.23,.56,.65), v(-.209,.68,.72), v(0,.69,.76),
    v(.209,.68,.72), v(.23,.56,.65)], .013, enamel)
  bar(v(-.165,.688,.75), v(.165,.688,.75), .028, rubber)
  for (const s of [-1, 1]) {
    const x = grip.x * s, outer = .269 * s
    const at = (y: number, z: number) => v(x, y, z)
    bar(at(.218,.669), v(-x,.512,.543), .009, alloy)
    bar(at(radius,rearAxle), at(.545,.589), .016, enamel)
    bar(at(.171,frontAxle), at(.662,.519), .018, enamel)
    bar(at(.292,.354), at(.292,.664), .012, enamel)
    bar(at(.54,.489), at(.54,.68), .016, black)
    bar(at(.653,.521), at(.836,.502), .012, alloy)
    bar(at(.639,.527), at(.681,.517), .022, black)
    bar(at(.813,.504), at(.848,.50), .021, black)
    bar(at(grip.y,.323), at(grip.y,.507), .018, rubber)
    bar(at(grip.y,.321), at(grip.y,.334), .021, black)
    tube([at(.826,.49), at(.777,.463), at(.773,.389), at(.78,.354)], .006, black)
    // A brake cable loops outside the hand before meeting the rear hub.
    tube([at(.805,.504), v(.293*s,.72,.604), v(.285*s,.504,.53),
      v(.268*s,.225,.276), at(.12,rearAxle)], .003, black)
    for (const z of [frontAxle, rearAxle]) {
      bar(v(outer-.031,radius,z), v(outer+.031,radius,z), .012, alloy)
      if (z === frontAxle) {
        bar(at(.183,z), at(.219,z), .022, black)
        bar(at(radius,z), at(.191,z), .012, black)
      } else box(.033,.029,.079,x,.177,z,0x4a5054)
    }
    box(.011,.021,.054,.263*s,.288,.373,0xe9a153)
  }
  const frame = combine()
  insert(new T.Mesh(frame, material))

  // Rotate all four spoke sets from distance travelled, including when
  // paused or following a single frame. The forks stay fixed to the body.
  for (const [r, thickness, color] of [[radius-.014, .014, rubber], [.068,.007,black]]) {
    add(new T.TorusGeometry(r, thickness, 8, 32).rotateY(Math.PI/2), color)
  }
  bar(v(-.021,0,0), v(.021,0,0), .021, black)
  for (let i = 0; i < 7; i++) {
    const a = i * Math.PI * 2 / 7
    bar(v(0,0,0), v(0,.069*Math.cos(a),.069*Math.sin(a)), .005, 0x656d71)
  }
  const wheel = combine()
  const wheels = new T.InstancedMesh(wheel, material, 4)
  const matrix = new T.Matrix4()
  insert(wheels)
  const patch = new T.PlaneGeometry(.15, .23).rotateX(-Math.PI / 2)
  const shade = new T.MeshBasicMaterial({ map: contact, transparent: true, depthWrite: false })
  const patches = new T.InstancedMesh(patch, shade, 4)
  for (let i = 0; i < 4; i++)
    patches.setMatrixAt(i, matrix.makeTranslation(i % 2 ? .269 : -.269, .003, i < 2 ? rearAxle : frontAxle))
  group.add(patches)
  return {
    group, material, shade,
    update(pos: T.Vector3, yaw: number) {
      group.position.copy(pos)
      group.rotation.y = yaw
      const distance = pos.x * Math.sin(yaw) + pos.z * Math.cos(yaw)
      matrix.makeRotationX(distance / radius)
      for (let i = 0; i < 4; i++)
        wheels.setMatrixAt(i, matrix.setPosition(i % 2 ? .269 : -.269, radius, i < 2 ? rearAxle : frontAxle))
      wheels.instanceMatrix.needsUpdate = true
    },
    dispose() {
      patches.dispose()
      patch.dispose()
      shade.dispose()
      wheels.dispose()
      wheel.dispose()
      frame.dispose()
      material.dispose()
    },
  }
}
