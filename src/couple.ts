import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { twoLink } from './actions'
import { smooth, type Person } from './identity'
import type { Pose } from './walk'

const { sin, cos } = Math
const direction = 1.73
const center = new Vector3(-8.86, 0, -7.39)
const rotation = (yaw: number, pitch = 0, roll = 0) =>
  new Quaternion().setFromEuler(new Euler(pitch, yaw, roll, 'YXZ'))

export function partnerPlace(p: Person) {
  const yaw = direction + (p.feminine ? 0 : Math.PI)
  return { x: center.x - .244 * sin(yaw), z: center.z - .244 * cos(yaw), yaw, seated: false }
}

// Both actors sample the same clock, even if one was culled in the last frame.
export function embrace(time: number) {
  const t = time % 12
  const hold = (a: number, b: number, c: number, d: number) => smooth(a, b, t) * smooth(d, c, t)
  // Release the kiss before resting brow to brow. Their eyes stay
  // closed until they ease out of the shared hold.
  const kiss = hold(.94, 1.9, 3.15, 4.17)
  const eyes = hold(1.38, 1.81, 9.93, 10.51)
  const lean = hold(.35, 1.78, 3.24, 4.61)
  const cuddle = hold(3.83, 5.72, 9.44, 11.42)
  const reach = hold(3.4, 5.58, 9.26, 11.53)
  return { lean, kiss, eyes, cuddle, reach, squeeze: lean + .92 * cuddle }
}

const down = new Vector3(0, -1, 0)
function aim(q: Quaternion, start: Vector3, end: Vector3) {
  const axis = down.clone().applyQuaternion(q)
  q.premultiply(new Quaternion().setFromUnitVectors(axis, end.clone().sub(start).normalize()))
}

export function poseCouple(a: Pose, p: Person, partner: Person) {
  const { time: t, yaw } = a
  const { lean, kiss, cuddle, reach, squeeze } = embrace(t)
  const facing = rotation(yaw)
  const sway = .015 * sin(1.23 * t) + .009 * sin(2.06 * t)
  const shift = p.feminine ? sway : -sway
  const point = (x: number, y: number, z: number) => new Vector3(x + shift, y, z).applyQuaternion(facing).add(center)
  const hipDepth = .197 - .036 * squeeze
  const chestDepth = .164 - .033 * squeeze
  const hipY = (body: Person) => body.legs + .079 * body.foot
    - (body.feminine ? .017 - .004 * squeeze : .025 + .018 * lean + .007 * cuddle)
    + .002 * sin(2 * t + body.phase)
  const chestY = (body: Person) => hipY(body) + body.trunk + .003 * sin(1.7 * t + body.phase)
  a.pelvis.copy(point(-.35 * shift, hipY(p), -hipDepth))
  a.pelvisQ.copy(rotation(yaw, .04, .015 * sin(1.4 * t)))
  a.hemQ.copy(a.pelvisQ)
  a.chest.copy(point(0, chestY(p), -chestDepth))
  a.chestQ.copy(rotation(yaw, .046 + .048 * squeeze, -.03 * sin(1.23 * t)))
  a.spine.lerpVectors(a.pelvis, a.chest, .34).addScaledVector(new Vector3(0, 0, 1).applyQuaternion(facing), .012)
  a.neck.set(0, p.neckRise, p.neckSet).applyQuaternion(a.chestQ).add(a.chest)

  // In their opposing frames the same roll puts the noses on opposite sides.
  // The two fitted mouth offsets meet at a shared point as they lean in.
  const pitch = p.feminine ? -.175 - .116 * lean : .198 - .09 * lean
  a.headQ.copy(rotation(yaw + .022 * sin(t * 1.6) + .078 * lean,
    pitch + .026 * cos(2.85 * t) * (1 - lean), .035 * sin(t * 1.74) + .44 * lean))
  const mouth = p.feminine ? new Vector3(0, -.053, .103) : new Vector3(0, -.056, .108)
  const contact = point(0, 1.503 + .004 * sin(2 * t), .0025).sub(mouth.applyQuaternion(a.headQ))
  a.head.copy(point(0, a.chest.y + p.earRise, -chestDepth + .023)).lerp(contact, kiss)
  // She turns her face out as he dips his head. Both rest poses rotate
  // about the same center so the brows stay together as they sway.
  const turn = .034 * sin(1.2 * t)
  const rise = .003 * sin(1.7 * t)
  const rest = point(.034 * cos(turn) - .088 * sin(turn), (p.feminine ? 1.527 : 1.594) + rise,
    -.088 * cos(turn) - .034 * sin(turn))
  const restingQ = p.feminine ? rotation(yaw + turn - .62, .17, -.13) : rotation(yaw + turn + .22, .41, .14)
  a.head.lerp(rest, cuddle)
  a.headQ.slerp(restingQ, cuddle)
  a.neckQ.copy(a.chestQ).slerp(a.headQ, .48)
  a.eyeYaw = -.025 * sin(1.6 * t)
  a.eyePitch = p.feminine ? .094 : -.085
  a.face.smile = (.54 + .15 * sin(2.2 * t + p.phase) - .14 * cuddle) * (1 - lean)
  a.face.lift = .13 * (1 - lean)
  a.face.knit = a.face.jaw = a.face.press = 0

  a.limbs.forEach((l, i) => {
    const side = i === 0 ? -1 : 1
    l.hip.set(side * p.hip, 0, 0).applyQuaternion(a.pelvisQ).add(a.pelvis)
    l.kneeYaw = yaw + side * .4
    l.knee.copy(twoLink(l.hip, l.foot.ankle, new Vector3(sin(l.kneeYaw), 0, cos(l.kneeYaw)), p.thigh, p.shin))

    // The two sides interleave. His right elbow clears her low left arm,
    // and her right forearm passes outside his left shoulder.
    const high = p.feminine && side < 0
    const over = !p.feminine && side < 0
    const settle = embrace(t - (high ? .21 : over ? .35 : .26)).squeeze
    const breath = sin(1.7 * t + side + p.phase)
    l.clavicleQ.copy(a.chestQ).multiply(rotation(-side * .29, 0, side * (high ? .34 - .26 * reach : over ? .12 : .025)))
    l.shoulder.set(side * p.socket, -.014, p.shoulderSet).applyQuaternion(l.clavicleQ).add(a.chest)
    const slide = .006 * breath + .013 * settle
    const height = chestY(partner) + slide
    const pole = new Vector3(side * .6, -1, -.24)
    if (high) {
      l.wrist.copy(point(-.237 + .005 * settle, height - .028 - .004 * breath, chestDepth - .117 + .007 * settle))
      pole.set(-1.38, -1, .46)
      // Orient the palm flush to the sloping shoulder, fingers up the collar.
      const y = new Vector3(-.46, -.64, -.7).normalize()
      const z = new Vector3(.53, -.75, .4).cross(y).normalize()
      l.handQ.setFromRotationMatrix(new Matrix4().makeBasis(y.clone().cross(z), y, z)).premultiply(facing)
      l.handQ.multiply(rotation(.014 * breath, -.034 * settle, .01 + .072 * settle))
      // Sweep around the outside of his sleeve before settling on his back.
      const arc = 4 * reach * (1 - reach)
      l.wrist.lerp(point(-.151, height - .185, chestDepth + .119), reach)
        .addScaledVector(new Vector3(-1, .32, .11).applyQuaternion(facing), .118 * arc)
      pole.lerp(new Vector3(-1, -.48, -.6), reach)
      l.handQ.slerp(rotation(yaw + 1.006, -1.51 + .02 * breath, .08).multiply(rotation(-.202)), reach)
    } else {
      const wrap = .01 * settle + .004 * sin(1.22 * t + side)
      // Her palm lifts along his waist a little after he leans in.
      // Let the wrist lead the fingertips on the return stroke.
      const stroke = p.feminine ? embrace(t - .64).squeeze : 0
      if (p.feminine) {
        l.wrist.copy(point(.166 - wrap, hipY(partner) + .176 + slide + .024 * stroke, hipDepth + .05 + wrap))
        pole.set(.57, -1, -.1)
      } else if (over) {
        l.wrist.copy(point(-.124 + wrap, height - .144, chestDepth + .13 + wrap))
        pole.set(1.15 * side, -.28, -.36)
      } else {
        l.wrist.copy(point(.135 - wrap, height - .29, chestDepth + .104 + wrap - .005 * settle))
      }
      const turn = (p.feminine ? .575 : over ? .27 : .36) - (over ? .044 : .012) * settle
      l.handQ.copy(rotation(yaw - side * (Math.PI / 2 - turn), -1.44 - .02 * breath - .05 * settle + .092 * (stroke - settle)))
      l.handQ.multiply(rotation(side * (over ? .09 : -.16)))
    }
    pole.applyQuaternion(facing)
    l.elbow.copy(twoLink(l.shoulder, l.wrist, pole, p.arm, p.forearm))
    l.upperQ.copy(facing)
    l.foreQ.copy(facing)
    aim(l.upperQ, l.shoulder, l.elbow)
    aim(l.foreQ, l.elbow, l.wrist)
    l.curl = .065 + .084 * settle + .018 * breath
  })
}
