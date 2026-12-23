import { cigarette } from './smoke'
import * as T from 'three'
import type { Atlas } from './portrait'
import { jugglingBalls, ballRadius } from './juggle'
import { rollatorModel, grip } from './rollator'
import { handset } from './phone'
import { makePerson } from './person'
import { v } from './skin'
import { pose, pi, Walker, sole, type Pose } from './walk'
import { clamp } from './identity'

function skeleton() {
  const group = new T.Group()
  const g = new T.BufferGeometry()
  const coords = new T.Float32BufferAttribute(new Float32Array(3 * 2 * 18), 3)
  g.setAttribute('position', coords)
  const overlay = { depthTest: false, depthWrite: false, fog: false, transparent: true }
  const line = new T.LineSegments(g, new T.LineBasicMaterial({ color: 0xe3ff06, ...overlay }))
  const joints = new T.Points(g, new T.PointsMaterial({ color: 0xe3ff06, size: 0.036, ...overlay }))
  for (const obj of [line, joints]) {
    obj.frustumCulled = false
    obj.renderOrder = 2
    group.add(obj)
  }
  function update(a: Pose) {
    let index = 0
    function chain(...points: T.Vector3[]) {
      for (let i = 1; i < points.length; i++) {
        for (const p of [points[i - 1], points[i]]) coords.setXYZ(index++, p.x, p.y, p.z)
      }
    }
    chain(a.pelvis, a.spine, a.chest, a.neck, a.head)
    for (const l of a.limbs) {
      chain(a.pelvis, l.hip, l.knee, l.foot.ankle, l.foot.joint)
      chain(a.chest, l.shoulder, l.elbow, l.wrist)
    }
    g.setDrawRange(0, index)
    coords.needsUpdate = true
  }
  return {
    group,
    update,
    fade(opacity: number) {
      line.material.opacity = joints.material.opacity = opacity
    },
    dispose() {
      g.dispose()
      joints.material.dispose()
      line.material.dispose()
    },
  }
}

export function actor(w: Walker, atlas: Atlas, map: T.Texture) {
  const person = makePerson(w.p, atlas, w.callSide)
  // A shadow map stores depth, not opacity. Thin its coverage in light
  // space so a walker fading at a facade doesn't leave a solid silhouette.
  const coverage = { value: 1 }
  const depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking })
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.coverage = coverage
    shader.fragmentShader = 'uniform float coverage;\n' + shader.fragmentShader.replace(
      '#include <alphatest_fragment>',
      'if (coverage < fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584))))) discard;',
    )
  }
  person.mesh.traverse((obj) => {
    if (obj.castShadow) obj.customDepthMaterial = depth
  })
  const rig = skeleton()
  const group = new T.Group()
  const shadows = [0, 1].map(() => {
    const shadow = new T.Mesh(
      new T.PlaneGeometry(0.29, 0.51),
      new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
    )
    group.add(shadow)
    return shadow
  })
  const seatShadow = w.p.age ? new T.Mesh(
    new T.PlaneGeometry(.66 * w.p.scale, .57 * w.p.scale).rotateX(-pi / 2),
    new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  ) : null
  if (seatShadow) group.add(seatShadow)
  group.add(person.mesh, rig.group)
  const aid = w.p.rollator ? rollatorModel(depth, map) : null
  if (aid) group.add(aid.group)
  const props = w.p.juggler ? jugglingBalls(depth) : null
  if (props) group.add(props.mesh)
  const smoke = w.p.smoker ? cigarette(w.p.scale, w.p.seed) : null
  if (smoke) group.add(smoke.group)
  let device: ReturnType<typeof handset> | undefined
  let a: Pose
  function update(show: boolean) {
    a = pose(w)
    person.update(a)
    smoke?.update(a)
    if (seatShadow) {
      seatShadow.position.set(a.pelvis.x, .003, a.pelvis.z)
      seatShadow.rotation.y = a.yaw
      seatShadow.material.opacity = clamp(1.5 - a.pelvis.y / w.p.scale * 6)
    }
    aid?.update(a.pos, a.yaw)
    if (a.balls) props?.update(a.balls)
    if (a.phone) {
      if (!device) {
        device = handset(w.p.seed)
        group.add(device.mesh)
      }
      device.mesh.visible = true
      device.update(a.phone.clip, a.phone.swipe?.offset ?? 0)
      device.mesh.position.copy(a.phone.position)
      device.mesh.quaternion.copy(a.phone.rotation)
      device.mesh.scale.setScalar(a.phone.scale)
    } else if (device) device.mesh.visible = false
    rig.group.visible = show
    if (show) rig.update(a)
    a.limbs.forEach(({ foot }, i) => {
      const shadow = shadows[i]
      shadow.position.copy(foot.ankle).add(v(0, -sole * w.p.foot, 0.055).applyQuaternion(foot.q))
      shadow.position.y = 0.003
      shadow.rotation.set(-pi / 2, foot.yaw, 0, 'YXZ')
      shadow.material.opacity = 0.92 * clamp(1 - (foot.ankle.y - sole * w.p.foot) * 4)
    })
  }
  return {
    group,
    hair: person.hair!,
    face: person.face,
    update,
    get head() {
      return a.head
    },
    get phone() {
      return a.phone
    },
    hit(ray: T.Ray) {
      if (!a || !group.visible || person.mesh.material.opacity < 0.5) return Infinity
      const intersects = (p: T.Vector3, q: T.Vector3, r: number) => ray.distanceSqToSegment(p, q) < r * r
      const found =
        a.balls?.some(b => ray.distanceSqToPoint(b) < ballRadius ** 2) ||
        (aid && intersects(v(0, .21, grip.z).applyAxisAngle(v(0, 1, 0), a.yaw).add(a.pos),
          v(0, .62, grip.z).applyAxisAngle(v(0, 1, 0), a.yaw).add(a.pos), .35)) ||
        intersects(a.pelvis, a.chest, 0.225) ||
        intersects(a.chest, a.head, 0.144) ||
        a.limbs.some(
          (l) =>
            intersects(l.hip, l.knee, 0.121) ||
            intersects(l.knee, l.foot.ankle, 0.106) ||
            intersects(l.foot.ankle, l.foot.joint, 0.103) ||
            intersects(l.shoulder, l.elbow, 0.09) ||
            intersects(l.elbow, l.wrist, 0.086),
        )
      return found ? a.pelvis.distanceTo(ray.origin) : Infinity
    },
    setView(visibility: number, pixelsPerMeter: number, edge: number) {
      const opacity = visibility * edge
      group.visible = edge > 0
      coverage.value = edge
      const fade = (mat: T.Material) => {
        mat.opacity = opacity
        if (mat.transparent !== opacity < 1) {
          mat.transparent = opacity < 1
          mat.needsUpdate = true
        }
      }
      person.materials.forEach(fade)
      if (seatShadow) seatShadow.material.opacity *= opacity
      if (aid) {
        fade(aid.material)
        aid.shade.opacity = .92 * opacity
      }
      if (props) fade(props.material)
      smoke?.fade(opacity)
      if (device?.mesh.visible) device.materials.forEach(fade)
      if (rig.group.visible) rig.fade(opacity)
      person.setDetail(pixelsPerMeter)
      shadows.forEach((m) => (m.material.opacity *= opacity))
    },
    dispose() {
      seatShadow?.geometry.dispose()
      seatShadow?.material.dispose()
      props?.dispose()
      smoke?.dispose()
      aid?.dispose()
      depth.dispose()
      device?.dispose()
      person.dispose()
      rig.dispose()
      shadows.forEach((m) => {
        m.geometry.dispose()
        m.material.dispose()
      })
    },
  }
}
