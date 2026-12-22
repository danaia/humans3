import * as T from 'three'
import type { Atlas } from './head'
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
    chain(a.pelvis, a.spine, a.chest, a.head)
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
    dispose() {
      g.dispose()
      joints.material.dispose()
      line.material.dispose()
    },
  }
}

export function actor(w: Walker, atlas: Atlas, map: T.Texture) {
  const person = makePerson(w.p, atlas)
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
  const wallet = new T.Group()
  const leather = new T.Mesh(
    new T.BoxGeometry(0.089, 0.027, 0.135),
    new T.MeshStandardMaterial({ color: 0xbf4b21 }),
  )
  const clasp = new T.Mesh(
    new T.BoxGeometry(0.045, 0.008, 0.024),
    new T.MeshStandardMaterial({ color: 0xffc467 }),
  )
  clasp.position.set(0.022, 0.014, 0)
  wallet.add(leather, clasp)
  group.add(person.mesh, rig.group, wallet)
  let device: ReturnType<typeof handset> | undefined
  let a: Pose
  function update(show: boolean) {
    a = pose(w)
    person.update(a)
    if (a.phone) {
      if (!device) {
        device = handset()
        group.add(device.mesh)
      }
      device.mesh.visible = true
      device.mesh.position.copy(a.phone.position)
      device.mesh.quaternion.copy(a.phone.rotation)
      device.mesh.scale.setScalar(a.phone.scale)
    } else if (device) device.mesh.visible = false
    wallet.visible = !!a.wallet
    if (a.wallet) {
      wallet.position.copy(a.wallet.position)
      wallet.quaternion.copy(a.wallet.rotation)
      wallet.scale.setScalar(a.wallet.scale)
    }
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
    update,
    hit(ray: T.Ray) {
      if (!a || person.mesh.material.opacity < 0.5) return Infinity
      const intersects = (p: T.Vector3, q: T.Vector3, r: number) => ray.distanceSqToSegment(p, q) < r * r
      const found =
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
    fade(opacity: number) {
      const mat = person.mesh.material
      mat.opacity = opacity
      if (mat.transparent !== opacity < 1) {
        mat.transparent = opacity < 1
        mat.needsUpdate = true
      }
      if (opacity < 0.5) {
        rig.group.visible = wallet.visible = false
        if (device) device.mesh.visible = false
      }
      shadows.forEach((m) => (m.material.opacity *= opacity))
    },
    dispose() {
      device?.dispose()
      person.dispose()
      rig.dispose()
      for (const m of [leather, clasp]) {
        m.geometry.dispose()
        m.material.dispose()
      }
      shadows.forEach((m) => {
        m.geometry.dispose()
        m.material.dispose()
      })
    },
  }
}
