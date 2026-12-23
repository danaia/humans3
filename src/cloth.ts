import { Quaternion, Vector3 } from 'three'
import { clamp, mix, smooth, type Person } from './identity'
import { fabric } from './fabric'
import { startDrape } from './drape'
import { Skin, tint, v } from './skin'
import { pi, rot, sides, type Pose } from './walk'

const { cos, sin, abs } = Math

// State belongs to the rendered person, never the walker. Integrate in
// simulation time so pause, single step and playback speed work as usual.
export function hemMotion(s: Skin, p: Person) {
  const hem = s.joint()
  const fronts = p.topStyle === 'field' ? sides.map(() => s.joint()) : []
  const travel = new Vector3(),
    velocity = new Vector3()
  let last = -1
  function update(a: Pose) {
    const dt = a.time - last
    if (last < 0 || dt < 0 || dt > 0.25) {
      travel.setScalar(0)
      velocity.setScalar(0)
    } else if (dt > 0 && !p.tucked) {
      const wind = sin(1.7 * a.time + p.phase * 8) + 0.4 * cos(3.1 * a.time)
      const goal = v(
        0.012 * sin(a.swing) * a.energy + 0.003 * wind,
        0.003 * cos(2 * a.swing) * a.energy,
        -0.006 * a.energy,
      )
      const stiffness = p.padded || p.topStyle === 'suit' ? 175 : 99
      const steps = Math.ceil(dt * 120)
      const h = dt / steps
      for (let i = 0; i < steps; i++) {
        velocity
          .addScaledVector(goal, stiffness * h)
          .addScaledVector(travel, -stiffness * h)
          .multiplyScalar(Math.exp(-11 * h))
        travel.addScaledVector(velocity, h)
      }
    }
    last = a.time
    const center = travel.clone().multiplyScalar(p.scale).applyQuaternion(a.pelvisQ).add(a.pelvis)
    s.set(hem, center, a.hemQ)
    // Open overshirt fronts turn around the side seams. The centre of the
    // undershirt follows the waist, so the opening changes with each step.
    fronts.forEach((joint, i) => {
      const side = sides[i]
      const lift = clamp(0.03 - travel.z * 12 + side * travel.x * 6, 0, 0.21)
      const q = a.hemQ.clone().multiply(rot(side * lift))
      const pivot = v(side * p.seat * 1.061, 0, 0)
      const at = pivot.clone().applyQuaternion(a.hemQ).sub(pivot.applyQuaternion(q)).add(center)
      s.set(joint, at, q)
    })
  }
  return { hem, fronts, update }
}

export function skirt(s: Skin, p: Person, base: number) {
  const k = p.scale,
    length = 0.33 * k
  const count = 64
  const seat = s.joint()
  const rim = Array.from({ length: count }, () => s.joint())
  s.fabric = fabric.wool
  // Reverse winding for a darker inner facing. The far edge stays visible
  // when a stride lifts the near edge above the viewer's sight line.
  for (const lining of [false, true])
    s.surface(
      count,
      22,
      (a, row) => {
        const i = lining ? 22 - row : row
        const y = mix(-length, 0.14 * k, i / 22)
        const t = clamp(-y / length)
        const belt = smooth(0, 0.14 * k, y)
        const pleat = cos(16 * a + 0.15 * sin(3 * a + t))
        const fold = ((0.006 + 0.009 * t) * (1 - belt) * pleat - (lining ? 0.001 : 0)) * k
        const width = mix(p.seat + (0.021 + 0.046 * t) * k, p.waist * 1.08, belt)
        const depth = mix(0.178 + 0.021 * t, 0.121, belt) * p.depth
        return {
          x: (width + fold) * sin(a),
          y: y + t * 0.005 * cos(5 * a + p.phase),
          z: (depth + fold) * cos(a) - 0.009 * (1 - belt),
          c: tint(p.pants, lining ? 0.49 : (1 + 0.26 * pleat * (1 - belt)) * (i === 0 || i >= 21 ? 0.7 : 1)),
          bind:
            y > 0
              ? [seat, base, smooth(0, 0.106 * k, y)]
              : [seat, rim[Math.round((a * count) / (2 * pi))], t],
        }
      },
      { rows: lining ? [1, 2, 7, 21] : [1, 15, 20, 21] },
    )
  s.loft(
    base,
    [
      [0.105 * k, p.waist * 1.16, 0.131 * p.depth],
      [0.144 * k, p.waist * 1.1, 0.126 * p.depth],
      [0.146 * k, p.waist * 0.89, 0.102 * p.depth],
    ],
    tint(p.pants, 0.77),
  )
  s.fabric = fabric.none

  let gpu: Awaited<ReturnType<typeof startDrape>>
  let requested = false,
    disposed = false,
    busy = false,
    last = -1
  let reset = false
  const release = () => {
    gpu?.dispose()
    gpu = undefined
  }
  // Latch the asynchronous result on simulation ticks. An orbit while
  // paused must not advance the fabric, even if a GPU read just finished.
  const applied = rim.map(() => new Vector3())
  const zero = new Vector3()
  const down = v(0, -1, 0)
  return {
    update(a: Pose, near: boolean) {
      const dt = a.time - last
      const wind = 1.3 * sin(1.7 * a.time + 8 * p.phase) + 0.63 * cos(2.3 * a.time)
      if (near && !requested && typeof navigator !== 'undefined' && navigator.gpu) {
        requested = true
        startDrape(p)
          .then((result) => {
            if (disposed) result?.dispose()
            else gpu = result
          })
          .catch(release)
      }
      if (gpu && (!near || dt < 0 || dt > 0.25)) reset = true
      if (near && gpu && !busy) {
        if (reset) {
          gpu.reset()
          reset = false
        }
        if (dt > 0 && dt <= 0.25) {
          busy = true
          gpu
            .step(a, dt, wind)
            .catch(release)
            .finally(() => {
              busy = false
              if (disposed) release()
            })
        }
      }
      const response = 1 - Math.exp(-22 * clamp(dt, 0, 0.1))
      last = a.time

      // Rotate the hem into the mean thigh plane, then widen and skew it
      // towards each knee. This contour responds immediately even when the
      // GPU is a frame behind, absent, or the walker stoops to pick up a phone.
      const inv = a.pelvisQ.clone().invert()
      const [left, right] = a.limbs.map((l) => l.knee.clone().sub(l.hip).applyQuaternion(inv).normalize())
      const axis = left.clone().add(right).normalize()
      const swing = new Quaternion().setFromUnitVectors(down, axis)
      const spread = right
        .sub(left)
        .multiplyScalar(length * 0.5)
        .applyQuaternion(swing.clone().invert())
      const sway = 0.015 * sin(a.swing - 0.75) * a.energy + 0.005 * wind
      const q = a.pelvisQ.clone().multiply(swing)
      // Ease the skirt around the seat during a deep squat. Blending all
      // the way from waist to knee would pinch the fabric into the thighs.
      const bend = smooth(-0.8, 0.52, axis.y)
      s.set(seat, a.pelvis, a.pelvisQ.clone().slerp(q, 0.61 * bend))
      const motion = new Vector3(),
        delta = new Vector3()
      for (let j = 0; j < count; j++) {
        const angle = (j * 2 * pi) / count,
          x = sin(angle),
          z = cos(angle)
        delta.set(x * Math.max(0, spread.x) + sway * k, 0, x * spread.z + z * abs(spread.z) * 0.54)
        if (near && gpu) {
          const shifts = gpu.offsets
          const at = (j * shifts.length) / count,
            lo = Math.floor(at)
          motion.copy(shifts[lo]).lerp(shifts[(lo + 1) % shifts.length], at - lo)
          // Retain the contour on the leading leg. Allow free movement
          // along the cloth and outward, but limit inward displacement.
          const inward = Math.min(0, motion.x * x + motion.z * z + 0.009)
          motion.x -= inward * x
          motion.z -= inward * z
          applied[j].lerp(motion, response)
        } else applied[j].lerp(zero, response)
        delta.addScaledVector(applied[j], 0.46)
        s.set(rim[j], delta.applyQuaternion(q).add(a.pelvis), q)
      }
    },
    dispose() {
      disposed = true
      if (!busy) release()
    },
  }
}
