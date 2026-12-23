import { Quaternion, Vector3 } from 'three'
import type { Pose } from './walk'

// One damped response per head. Sample a point behind the ears so a glance
// accelerates the hair even when the head stays in the same place.
export function hairMotion() {
  const anchor = new Vector3(), previous = new Vector3()
  const velocity = new Vector3(), lastVelocity = new Vector3(), impulse = new Vector3()
  const inverse = new Quaternion(), target = new Vector3()
  const bend = new Vector3(), speed = new Vector3()
  const sway = new Vector3(), lag = new Vector3()
  let time = -Infinity, moving = false

  function reset() {
    time = -Infinity
    moving = false
    bend.setScalar(0)
    speed.setScalar(0)
    sway.setScalar(0)
    lag.setScalar(0)
  }

  function update(a: Pick<Pose, 'head' | 'headQ' | 'time'>, amplitude: number, breeze = 0) {
    const dt = a.time - time
    if (!dt) return
    anchor.set(0, -.055, -.125).applyQuaternion(a.headQ).add(a.head)
    if (dt < 0 || dt > .2 || anchor.distanceToSquared(previous) > .36) {
      // The walker re-entered at the other end of the street.
      reset()
    } else {
      inverse.copy(a.headQ).invert()
      velocity.subVectors(anchor, previous).multiplyScalar(1 / dt)
      // Express the world-space velocity change in the current scalp frame.
      // A steady walk produces drag, a sudden stop produces overshoot.
      if (moving) {
        impulse.subVectors(lastVelocity, velocity).applyQuaternion(inverse).clampLength(0, 1.8)
        impulse.y *= .53
        speed.addScaledVector(impulse, 52)
      }
      moving = true
      lastVelocity.copy(velocity)
      target.set(breeze, -2.3, .45 * breeze).addScaledVector(velocity, -.26).applyQuaternion(inverse)
      target.y = (target.y + 2.3) * .25
      target.clampLength(0, 1.25)
      const omega = amplitude > .02 ? 10 : amplitude > .008 ? 13 : 19
      const steps = Math.ceil(dt * 120), h = dt / steps
      for (let i = 0; i < steps; i++) {
        speed.multiplyScalar(1 - 1.15 * omega * h)
        speed.addScaledVector(target, omega * omega * h).addScaledVector(bend, -omega * omega * h)
        bend.addScaledVector(speed, h).clampLength(0, 1.5)
      }
      sway.copy(bend).multiplyScalar(amplitude)
      lag.copy(speed).clampLength(0, 16).multiplyScalar(.038 * amplitude)
    }
    previous.copy(anchor)
    time = a.time
  }
  return { sway, lag, update, reset }
}
