import * as T from 'three'
import { mix, noise, seededRandom, smooth } from './identity'
import type { Pose } from './walk'

// Local to the right wrist. The filter extends through the gap between
// the index and middle fingers, with the ember on the back of the hand.
export const cigaretteGrip = new T.Vector3(.043, -.145, .019)
// Follow the lip margins as they move forward about 9 mm at full pucker.
export function lipContact(pucker: number, out = new T.Vector3()) {
  return out.set(-.002, -.0555 - .001 * pucker, .091 + .009 * pucker)
}

export const smokerStation = { x: 4.083, z: -4.076, yaw: Math.PI / 2, seated: false }
export const finish = { rise: 27.72, release: 29.86, stamp: 31.02, untwist: 31.71, walk: 32.64 }
// All offsets are relative to the original stance, facing down the sidewalk.
export const stamp = { side: -.154, ahead: .435, angle: -.06 }
export const support = { side: .105, ahead: .21, angle: -.11 }
export const departure = { side: -.027, ahead: .166 }
export const releaseWrist = new T.Vector3(smokerStation.x + .203, .957, smokerStation.z + .24)
export const releaseHand = new T.Quaternion().setFromEuler(
  new T.Euler(-.72, smokerStation.yaw + .24, .18, 'YXZ'),
)

// Shared centre of the falling cigarette for both the prop and gaze.
export function droppedCentre(out: T.Vector3, scale: number, age: number, crush = 0) {
  const floor = .004 * scale
  out.copy(cigaretteGrip)
  out.x -= .039
  out.multiplyScalar(scale).applyQuaternion(releaseHand).add(releaseWrist)
  const fall = Math.sqrt(2 * (out.y - floor) / 9.81)
  const u = Math.min(1, age / fall)
  const bounce = Math.max(0, Math.min(.1, age - fall))
  out.x = mix(out.x, smokerStation.x + stamp.ahead, .93 * u + .7 * bounce)
  out.z = mix(out.z, smokerStation.z - stamp.side, .93 * u + .7 * bounce)
  out.y += -4.905 * (fall * u) ** 2 + 4.905 * bounce * (.1 - bounce) - .002 * crush
  return u
}

export function smokerPose(t: number) {
  const open = smooth(5.15, 6.7, t) * smooth(18.65, 16.65, t)
  const up = smooth(finish.rise, 28.96, t)
  const tucked = smooth(16.9, 19.05, t) * (1 - up)
  const stepOut = smooth(5.23, 6.12, t)
  const stepBack = smooth(17.76, 18.38, t)
  const left = smooth(16.86, 17.42, t) * smooth(28.88, 28.32, t)
  const heelUp = smooth(28.24, 27.64, t)
  const smoke = smoking(t)
  const press = smooth(30.38, finish.stamp, t)
  const load = smooth(30.78, 31.3, t)
  const grind = smooth(31.04, 31.29, t) * smooth(finish.untwist, 31.36, t)
  // Eyes lead the chin to the lowering hand. Stay on the ember through
  // the last twist, then find the path before committing to the stride.
  const track = smooth(28.92, 29.15, t) * smooth(finish.untwist + .22, finish.untwist, t)
  const eyesUp = smooth(finish.untwist, finish.untwist + .22, t) * smooth(finish.walk - .1, finish.walk - .57, t)
  const fall = smooth(finish.release - .1, finish.release + .52, t)
  const lookDown = smooth(29.04, 29.80, t) * smooth(finish.walk - .15, finish.untwist + .12, t)
  const balance = smooth(30.12, 30.59, t) * (1 - load)
  return {
    ...smoke, left, wide: stepOut - stepBack, back: stepBack, heelUp,
    up, press, grind, lookDown, track, eyesUp, fall, lower: smooth(28.93, finish.release, t),
    rightArm: smooth(30.64, 29.97, t), leftArm: smooth(31.82, 31.06, t),
    turn: -.37 * open + .17 * tucked,
    shift: mix(.008, departure.side, load) - .045 * open + .039 * tucked + .06 * balance,
    surge: .038 * tucked + mix(.024 * up, departure.ahead, load),
    sink: .019 + .015 * left + .028 * left * (1 - left) + .017 * grind,
    tilt: .157 * (1 - up) - .21 * open - .084 * tucked + .043 * balance,
    hipTurn: .14 * (1 - up) - .23 * open - .09 * tucked + .075 * grind,
    kneeOut: .49 - .19 * open + .12 * tucked - .31 * up,
    sway: (.227 + .012 * smoke.draw - .023 * smoke.settle) * (1 - up) - .114 * open + .112 * tucked - .056 * balance,
    pitch: -.094 - .084 * tucked + .003 * smoke.breath - .003 * smoke.draw + .01 * smoke.settle + .112 * up + (.105 + .046 * fall) * lookDown,
    roll: .072 * (1 - up) - .073 * open + .04 * tucked - .018 * smoke.draw,
  }
}

export function smoking(time: number) {
  // Unequal pauses between drags. Keep the hand up for a moment after
  // the pull, then clear the lips before releasing the breath.
  const phase = time < 10 ? time : time < 22.5 ? time - 10 : time - 22.5
  const draw = smooth(.78, 1.88, phase) * smooth(4.09, 3.11, phase)
  const inhale = smooth(1.83, 2.25, phase) * smooth(3.18, 2.8, phase)
  const exhale = smooth(3.76, 4.19, phase) * smooth(5.53, 4.49, phase)
  const held = smooth(1.9, 3.44, phase) * smooth(5.6, 3.9, phase)
  const breath = mix(.52 * Math.sin(1.51 * time), held - .48 * exhale, smooth(1, 2, phase) * smooth(6.3, 5, phase))
  const settle = smooth(4.8, 7.1, phase) * smooth(9.45, 8.42, phase)
  const seal = smooth(1.35, 1.89, phase) * smooth(3.56, 3.08, phase)
  const pucker = .68 * seal + .26 * inhale + .63 * exhale
  return { draw, inhale, exhale, breath, settle, pucker }
}

function mist() {
  const size = 96
  const pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size * 2 - 1, v = y / size * 2 - 1
      const warp = .18 * Math.sin(7 * v) + .07 * Math.sin(13 * v + 8 * u)
      const radius = Math.hypot(u + warp, v)
      const fade = smooth(.99, .13, radius)
      const curl = .5 + .3 * Math.sin(11 * radius - 6 * v + 2 * Math.sin(7 * u))
      const grain = .83 + .11 * noise(x * .12 + v * 8, Math.floor(y / 6)) + .05 * noise(x, y)
      const at = 4 * (y * size + x)
      pixels.fill(255, at, at + 3)
      pixels[at + 3] = Math.round(255 * fade * curl * grain)
    }
  }
  const texture = new T.DataTexture(pixels, size, size)
  texture.magFilter = texture.minFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}

export function cigarette(scale: number, seed: number) {
  const group = new T.Group()
  const prop = new T.Group()
  group.add(prop)
  function piece(length: number, at: number, color: number, glow = false) {
    const geometry = new T.CylinderGeometry(.0038, .0038, length, 10).rotateZ(-Math.PI / 2)
    const material = new T.MeshStandardMaterial({ color, roughness: .94, emissive: glow ? 0xe3470d : 0, emissiveIntensity: .55 })
    const mesh = new T.Mesh(geometry, material)
    mesh.position.x = at
    prop.add(mesh)
    return mesh
  }
  piece(.024, .012, 0xb18859)
  piece(.046, .047, 0xe1dfd5)
  const ember = piece(.0035, .071, 0x5b2412, true)
  piece(.006, .0755, 0x706c64)
  // Solve the flight from the release pose so it also works when the
  // hand was off camera. Rotate about the centre rather than the filter.
  const startQ = releaseHand.clone().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI))
  const half = .039 * scale
  const restQ = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), 1.04)
  const offset = new T.Vector3()
  function drop(age: number, crush: number) {
    const u = droppedCentre(prop.position, scale, age, crush)
    prop.quaternion.copy(startQ).slerp(restQ, u)
    prop.rotateZ(Math.PI * 2 * u)
    prop.position.add(offset.set(-half, 0, 0).applyQuaternion(prop.quaternion))
  }

  // A single instanced draw for the fine thread of smoke and the wider
  // exhale. Each particle is a soft, camera-facing patch in world space.
  const count = 192
  const texture = mist()
  const geometry = new T.InstancedBufferGeometry()
  const quad = new T.PlaneGeometry()
  geometry.setIndex(quad.index)
  geometry.setAttribute('position', quad.attributes.position)
  geometry.setAttribute('uv', quad.attributes.uv)
  const centers = new T.InstancedBufferAttribute(new Float32Array(count * 3), 3)
  const shapes = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4)
  geometry.setAttribute('center', centers)
  geometry.setAttribute('shape', shapes)
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { mist: { value: texture }, fade: { value: 1 } },
    vertexShader: `
      attribute vec3 center;
      attribute vec4 shape;
      varying vec2 coord;
      varying float density;
      void main() {
        vec4 p = modelViewMatrix * vec4(center, 1.);
        float c = cos(shape.z), s = sin(shape.z);
        p.xy += mat2(c,s,-s,c) * (position.xy * shape.xy);
        coord = uv;
        density = shape.w;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform sampler2D mist;
      uniform float fade;
      varying vec2 coord;
      varying float density;
      void main() {
        gl_FragColor = vec4(.68, .74, .81, texture2D(mist, coord).a * fade * density);
        #include <colorspace_fragment>
      }`,
  })
  const plume = new T.Mesh(geometry, material)
  plume.frustumCulled = false
  group.add(plume)
  const random = seededRandom(seed)
  const particles = Array.from({ length: count }, () => ({
    born: -Infinity, life: 1, seed: 0, strength: 0, breath: false,
    origin: new T.Vector3(), flow: new T.Vector3(),
  }))
  const tip = new T.Vector3(), mouth = new T.Vector3(), direction = new T.Vector3()
  const oldTip = new T.Vector3(), oldMouth = new T.Vector3(), center = new T.Vector3()
  let index = 0, last = -Infinity, next = 0
  function emit(born: number, fraction: number, strength: number, breath: boolean) {
    const p = particles[index++ % count]
    p.origin.lerpVectors(breath ? oldMouth : oldTip, breath ? mouth : tip, fraction)
    p.born = born
    p.life = mix(1.7, 2.75, random())
    p.seed = random()
    p.breath = breath
    p.strength = strength
    if (breath) p.flow.copy(direction).multiplyScalar(.86 + .36 * strength + .08 * p.seed)
    else p.flow.set(.02, .22 + .025 * p.seed, 0)
  }
  function update(pose: Pose) {
    const time = pose.smokerTime
    const inhale = pose.smoke?.inhale ?? 0
    const pucker = pose.smoke?.pucker ?? 0
    const crush = smooth(finish.stamp - .04, finish.stamp + .07, time)
    prop.scale.set(scale, scale * (1 - .69 * crush), scale)
    if (time < finish.release) {
      const { wrist, handQ } = pose.limbs[0]
      prop.quaternion.copy(handQ)
      prop.rotateY(Math.PI)
      prop.position.copy(cigaretteGrip).multiplyScalar(scale).applyQuaternion(handQ).add(wrist)
    } else drop(time - finish.release, crush)
    tip.set(.074 * scale, 0, 0).applyQuaternion(prop.quaternion).add(prop.position)
    lipContact(pucker, mouth).multiplyScalar(scale).applyQuaternion(pose.headQ).add(pose.head)
    direction.set(.08, 0, 1).applyQuaternion(pose.headQ)
    ember.material.emissiveIntensity = (1 - crush) * (.38 + 3.2 * inhale + .09 * noise(time * 8, seed))
    if (time - last > .3 || time < last) {
      for (const p of particles) p.born = -Infinity
      next = time
    }
    // Interpolate between consecutive poses at a fixed rate so the
    // travelling cigarette leaves an unbroken trail at any playback speed.
    while (next <= time && next < finish.stamp) {
      const f = next === time ? 1 : (next - last) / (time - last)
      const { exhale, inhale } = smoking(next)
      emit(next, f, .125 - .079 * inhale, false)
      if (exhale > .01) emit(next, f, exhale, true)
      next += 1 / 40
    }
    oldTip.copy(tip)
    oldMouth.copy(mouth)
    last = time
    let visible = 0
    for (const p of particles) {
      const age = time - p.born
      const u = age / p.life
      if (u >= 1) continue
      // Nearby parcels roll together at first. As the jet loses momentum
      // it opens out and the breeze carries both streams down the street.
      const coast = .59 * (1 - Math.exp(-age / .59))
      const wind = age - .31 * (1 - Math.exp(-age / .31))
      const phase = 7.6 * p.born + 3.7 * age
      const curl = Math.sin(phase) + .48 * Math.sin(phase * 2.3)
      const spread = (p.breath ? .046 : .026) * age
      const eddy = 6.28 * p.seed + 2.6 * age
      center.copy(p.origin).addScaledVector(p.flow, p.breath ? coast : age)
      center.x += .046 * wind + spread * Math.cos(eddy)
      center.y += .125 * wind + spread * (.71 * Math.cos(phase) + Math.sin(eddy))
      center.z += -(p.breath ? .18 : .122) * wind + spread * (curl + Math.sin(eddy) * u)
      const size = p.breath ? .036 + .225 * age : .017 + age * (.039 + .062 * u)
      const alpha = p.strength * smooth(1, .05, u) * smooth(0, .052, age) *
        (p.breath ? .46 / (1 + 2.7 * age) : .98 / (1 + 1.1 * age))
      centers.setXYZ(visible, center.x, center.y, center.z)
      shapes.setXYZW(visible++, size, size * (p.breath ? .84 : 1.72), .35 * curl + p.seed * u * 4, alpha)
    }
    geometry.instanceCount = visible
    centers.needsUpdate = shapes.needsUpdate = true
  }
  return {
    group, update,
    fade(opacity: number) {
      for (const part of prop.children as T.Mesh<T.BufferGeometry, T.Material>[]) {
        part.material.opacity = opacity
        part.material.transparent = opacity < 1
      }
      material.uniforms.fade.value = opacity
    },
    dispose() {
      texture.dispose()
      geometry.dispose()
      material.dispose()
      for (const mesh of prop.children as T.Mesh<T.BufferGeometry, T.Material>[]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
    },
  }
}
