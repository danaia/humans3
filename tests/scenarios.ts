import { Vector3 as V } from 'three'
import { cast } from '../src/identity'
import { Walker, closePass } from '../src/crowd'
import { pose } from '../src/walk'

const dt = 1 / 120
const makeCrowd = (seed: number) => cast(seed).map((p, i) => new Walker(p, i))
const first = makeCrowd(1)
if (first.length < 18 || new Set(first.map((w) => w.p.build)).size < 5) throw Error('Missing body variety')
if (new Set(first.map((w) => w.p.temperament)).size < 4) throw Error('Missing temperaments')

let grips = 0,
  error = 0,
  planted = 0,
  wristSpeed = 0
// Start at different phases and headings. Verify the object stays put
// until contact and that arms and legs can reach on different bodies.
for (const w of first) {
  w.automatic = false
  const build = w.p.build
  w.setGait((w.original + 2) % 6)
  if (w.target.build !== build || w.target.legs !== w.p.legs) throw Error('Gait edit changed identity')
  for (const action of ['pickup', 'watch', 'look'] as const) {
    w.request(action)
    let previous = pose(w)
    let ground: V | undefined
    let raised = false,
      seen = false
    for (let n = 0; n < 8 / dt && w.action; n++) {
      w.tick(dt, [])
      const frame = pose(w)
      const hand = frame.limbs[0]
      const u = w.actionTime / w.duration
      if (frame.wallet && u < 0.48) {
        ground ??= frame.wallet.position.clone()
        if (ground.distanceTo(frame.wallet.position) > 1e-6) throw Error('Moving ground target')
      }
      if (u >= 0) {
        seen = true
        if (w.speed !== 0) throw Error('Moving stance during gesture')
        wristSpeed = Math.max(wristSpeed, hand.wrist.distanceTo(previous.limbs[0].wrist) / dt)
        for (const [i, l] of frame.limbs.entries()) {
          planted = Math.max(planted, previous.limbs[i].foot.ankle.distanceTo(l.foot.ankle))
          if (
            Math.abs(l.shoulder.distanceTo(l.elbow) - w.p.arm) > 1e-6 ||
            Math.abs(l.elbow.distanceTo(l.wrist) - w.p.forearm) > 1e-6
          )
            throw Error('Arm stretched')
        }
        if (action === 'pickup' && u >= 0.47 && u <= 0.505) {
          if (!ground || !frame.wallet) throw Error('Missing wallet')
          const fingers = new V(0.022, -0.132, 0)
            .multiplyScalar(w.p.scale)
            .applyQuaternion(hand.handQ)
            .add(hand.wrist)
          error = Math.max(error, ground.distanceTo(fingers))
          grips++
        }
        if (action === 'pickup' && frame.wallet && frame.wallet.position.y > 0.56) raised = true
        if (action === 'watch' && u > 0.35 && u < 0.68 && hand.wrist.y < frame.chest.y - 0.26)
          throw Error('Watch did not reach eye line')
      }
      previous = frame
    }
    if (!seen || w.action || (action === 'pickup' && !raised)) throw Error('Incomplete gesture')
    if (previous.wallet) throw Error('Wallet still visible after stowing')
    for (let n = 0; n < 1.5 / dt; n++) w.tick(dt, [])
    if (w.speed < 0.3) throw Error('Did not resume walking')
  }
}
console.log({ grips, error, planted, wristSpeed })
if (grips < first.length || !(error < 0.001) || !(planted < 0.001) || !(wristSpeed < 3.8))
  throw Error('Grip, contact or arm continuity regression')

let closest = Infinity,
  shoeGap = Infinity,
  longestWait = 0,
  passes = 0,
  glanced = 0
for (const seed of [1, 4, 7, 12, 18]) {
  const crowd = makeCrowd(seed)
  const waits = crowd.map(() => 0)
  let subject: Walker | undefined,
    neighbor: Walker | null = null
  let separation = Infinity,
    gaze = 0
  for (let k = 0; k < 66 / dt; k++) {
    if (k % (11 / dt) === 0) {
      subject = closePass(crowd, -1)
      if (!subject?.peer) throw Error('Missing oncoming pair')
      neighbor = subject.peer
      separation = Infinity
      gaze = 0
    }
    for (const w of crowd) {
      w.tick(dt, crowd)
      waits[w.id] = w.action || w.speed > 0.15 ? 0 : waits[w.id] + dt
      longestWait = Math.max(longestWait, waits[w.id])
    }
    if (k % 6 !== 0) continue
    const frames = crowd.map(pose)
    if (subject && neighbor) {
      separation = Math.min(separation, frames[subject.id].pos.distanceTo(frames[neighbor.id].pos))
      gaze = Math.max(gaze, Math.abs(subject.gaze), Math.abs(neighbor.gaze))
      if (!subject.peer) {
        if (separation < 1.4) passes++
        if (gaze > 0.27) glanced++
        neighbor = null
      }
    }
    for (let i = 0; i < frames.length; i++)
      for (let j = 0; j < i; j++) {
        const a = frames[i],
          b = frames[j]
        const space = a.pos.distanceTo(b.pos)
        if (space > 1.7) continue
        closest = Math.min(closest, space)
        if (a.chest.distanceTo(b.chest) < 0.55 || a.head.distanceTo(b.head) < 0.44)
          throw Error('Bodies overlapped')
        for (const l of a.limbs)
          for (const r of b.limbs) {
            shoeGap = Math.min(
              shoeGap,
              l.foot.joint.distanceTo(r.foot.joint),
              l.foot.ankle.distanceTo(r.foot.ankle),
              l.foot.ankle.distanceTo(r.foot.joint),
              l.foot.joint.distanceTo(r.foot.ankle),
            )
          }
      }
  }
}
console.log({ closest, shoeGap, longestWait, passes, glanced })
if (closest < 0.74 || shoeGap < 0.14 || longestWait > 9 || passes < 25 || glanced < 25)
  throw Error('Crowd spacing, yielding or awareness regression')
