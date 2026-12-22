import * as T from 'three'
import { seededRandom, smooth, type Person } from './identity'
import { indexLevels } from './lod'
import type { Models, dimensions } from './portrait'
import type { Pose } from './walk'

// Reuse the fitted Humans 2 curves at every distance. The first instance
// fills each lock. Fine fibers are drawn over it when the head is near.
const vertexShader = `
attribute vec3 tangent, strand;
uniform float width, detail;
uniform vec2 sway;
varying vec3 along, radial, viewDir;
varying vec4 lock;
void main(){
 float t=strand.y;
 float id=float(gl_InstanceID);
 float r=fract(strand.z+.618034*id);
 float a=163.*r+t*(1.6+3.*r);
 vec3 p=position;
 vec3 jitter=vec3(sin(a),cos(1.13*a),sin(2.1*a));
 float loose=step(.968,r);
 float child=step(.5,id);
 p+=smoothstep(0.,.15,t)*child*detail*jitter*width*(.96+t*(.18+loose*1.25));
 viewDir=cameraPosition-(modelMatrix*vec4(p,1.)).xyz;
 p.xz+=sway*t*t*(.5+.5*r);
 vec3 axis=normalize(tangent+child*.07*jitter);
 along=mat3(modelMatrix)*axis;
 radial=mat3(modelMatrix)*normalize((p-vec3(0.,.026,-.009))*vec3(1.,.85,.78));
 vec4 q=modelViewMatrix*vec4(p,1.);
 vec3 v=mat3(modelViewMatrix)*axis;
 vec2 side=normalize(vec2(-v.y,v.x)+vec2(.00001));
 float w=mix(1.0-.55*detail,detail*.069,child);
 q.xy+=side*strand.x*width*(.74+.49*r)*w*(1.-.93*smoothstep(.56,1.,t))*(.26+.74*smoothstep(0.,.15,t));
 gl_Position=projectionMatrix*q;
 lock=vec4(strand.xy,r,child);
}
`
// Directional fiber highlights adapted from Humans 2's MIT hair shader
// (Sander Mørch-Jensen, see public/HAIR-SHADER-LICENSE.txt).
const fragmentShader = `
varying vec3 along,radial,viewDir;
varying vec4 lock;
uniform vec3 pigment;
uniform float silver,fade;
void main(){
 vec3 n=normalize(radial),l=normalize(vec3(3.2,8.,3.9));
 vec3 t=normalize(along);
 vec3 view=normalize(viewDir);
 float key=.28+.72*max(dot(n,l),0.);
 float shift=dot(t,normalize(l+view))+.08;
 float highlight=exp(-shift*shift*66.);
 float bounce=exp(-pow(abs(shift-.24),2.)*47.);
 float rim=pow(1.-abs(dot(n,view)),3.);
 float light=sqrt(max(0.,1.-pow(abs(dot(l,t)),2.)));
 float fiber=fract(sin(lock.z*147.7)*431.75);
 float gray=step(1.-silver,fiber);
 vec3 dye=mix(pigment,vec3(.285,.256,.24),gray);
 vec3 base=dye*mix(.42,1.,smoothstep(0.,.48,lock.y))*(.63+.7*lock.z);
 vec3 color=base*(.34+key*(light*1.13+.36*bounce));
 color+=mix(vec3(.043,.039,.035),base*.15,.32)*key*highlight;
 color+=vec3(.012,.015,.022)*rim;
 float edge=1.-smoothstep(.61,1.,abs(lock.x));
 if(edge<.14)discard;
 gl_FragColor=vec4(color,fade*edge);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}
`

// Roots were sampled in a seeded, area-weighted order. Any prefix covers
// the whole scalp. Preserve the first bend and the tip on the sparse curves.
const ribbons = new Map<string, ReturnType<typeof indexLevels>>()
function ribbonLevels(roots: number, nodes: number) {
  const key = roots + 'x' + nodes
  const cached = ribbons.get(key)
  if (cached) return cached
  const levels = indexLevels(
    [1, 2, 3, 4].map((step) => {
      const segments = 1 + Math.ceil((nodes - 2) / step)
      const indices = new Uint16Array(roots * segments * 6)
      let k = 0
      for (let i = 0; i < roots; i++) {
        const root = i * nodes * 2
        let a = root
        for (let j = 0; j < segments; j++) {
          const b = root + 2 * Math.min(1 + j * step, nodes - 1)
          indices.set([a, a + 1, b, a + 1, b + 1, b], k)
          k += 6
          a = b
        }
      }
      return indices
    }),
  )
  ribbons.set(key, levels)
  return levels
}

export function groom(p: Person, data: Models, fit: ReturnType<typeof dimensions>) {
  const { roots, steps, guides } = data
  const { sx, sy, sz, cy, cz, nape } = fit
  const { scalp } = data.faces[p.face]
  const { face, outfit, cap } = p
  const updo = !cap && ((outfit < 8 && (face === 0 || face === 7)) || outfit === 14 || outfit === 23)
  const style =
    outfit < 8 ? [0, 2, 1, 3, 4, 1, 0, 0][face] : [0, 3, 2, 0, 0, 1, 0, 0, 0, 3, 4, 2, 0, 3, 2, 0, 1][outfit - 8]
  const short = cap || outfit === 11 || outfit === 24
  const coils = style === 2
  const hanging = style === 3 || style === 4
  const guide = guides[style]
  const rnd = seededRandom(p.seed + 830)
  const length = coils ? (face === 1 ? 0.29 : 0.62) : hanging ? 1 : 0.8 + 0.14 * rnd()
  const width = (short ? 0.003 : coils ? 0.0051 : updo ? 0.0049 : 0.00485) * p.headScale
  const nodes = short ? 3 : steps
  const g = new T.InstancedBufferGeometry()
  const positions = new Float32Array(roots * nodes * 6)
  const tangents = new Float32Array(positions.length),
    tags = new Float32Array(positions.length)
  const { indices, ranges } = ribbonLevels(roots, nodes)
  const points = Array.from({ length: nodes }, () => new T.Vector3())
  const dir = new T.Vector3(),
    start = new T.Vector3()
  const scale = p.headScale
  const radii = new T.Vector3(0.081 * sx * 1e5, 0.106 * scale, 0.099 * scale)
  const center = new T.Vector3(0, 0.025, -0.009).multiplyScalar(scale)
  const tie = new T.Vector3(0, face === 7 ? 0.18 : 0.54, -0.9).normalize()
  const swept = new T.Vector3()
  for (let i = 0; i < roots; i++) {
    const r = rnd(),
      phase = 2 * Math.PI * r,
      spread = rnd()
    start.set(scalp[3 * i] * sx, scalp[3 * i + 1] * sy + cy, scalp[3 * i + 2] * sz + cz)
    start.z -= nape(scalp[3 * i + 1], scalp[3 * i + 2])
    swept.copy(start).sub(center).divide(radii)
    for (let j = 0; j < nodes; j++) {
      const t = j / (nodes - 1),
        k = (i * steps + j) * 3,
        v = points[j]
      if (j === 0) v.copy(start)
      else if (short) {
        v.copy(start).addScaledVector(swept, t * scale * (0.0015 + 0.0024 * r))
        v.y -= 0.004 * t
      } else if (updo) {
        // Sweep along the skull, then wrap the trailing sections into a knot.
        const u = Math.min(1, t * 1.58)
        v.copy(swept).lerp(tie, u)
        v.x += 0.22 * Math.sin(u * Math.PI) * Math.sign(swept.x)
        v.y += 0.36 * Math.sin(u * Math.PI) * smooth(0, 1, swept.z)
        v.normalize()
          .multiply(radii)
          .add(center)
          .lerp(start, 1 - smooth(0, 0.2, u))
        const wrap = Math.PI * Math.max(0, (t - 0.595) / 0.405)
        const ang = phase + t * 9,
          rad = (0.012 + 0.025 * Math.sqrt(spread)) * Math.sin(wrap) * scale
        v.x += rad * Math.sin(ang)
        v.y += rad * Math.cos(ang) + 0.004 * scale * Math.sin(wrap)
        v.z -= scale * (0.023 + 0.006 * r) * (1 - Math.cos(wrap))
      } else {
        v.set(guide[k] * sx, guide[k + 1] * sy, guide[k + 2] * sz)
          .multiplyScalar(length)
          .add(start)
        const part = smooth(0.05, 0.112, start.y)
        v.x += 0.003 * part * Math.sin(phase + 2 * t) * smooth(0, 0.2, t)
        // Lift the first bend over the crown before the lock falls to its side.
        const lift = smooth(0, 0.105, t) * smooth(0.42, 0.12, t)
        v.addScaledVector(swept, part * lift * (hanging ? 0.009 : 0.0035))
        if (!hanging) {
          // The short back follows the head above the collar.
          const trim = smooth(-0.056, -0.086, v.y) * smooth(-0.008, -0.05, v.z) * smooth(0, 0.3, t)
          v.y += 0.014 * trim
          v.z += 0.012 * trim
        }
        if (hanging) {
          // The coat and backpack occupy the space below the nape.
          const back = smooth(0.01, -0.065, v.z) * smooth(-0.042, -0.14, v.y)
          v.z -= back * 0.017 * scale
          v.y += back * 0.017 * scale
          if (style === 4) v.y += 0.02 * t * t * scale
          v.y += t * t * (r - 0.5) * 0.016 * scale
        }
      }
    }
    for (let j = 0; j < nodes; j++) {
      const n = (i * nodes + j) * 2
      dir.subVectors(points[Math.min(nodes - 1, j + 1)], points[Math.max(0, j - 1)]).normalize()
      for (let side = 0; side < 2; side++) {
        const a = (n + side) * 3
        points[j].toArray(positions, a)
        dir.toArray(tangents, a)
        tags.set([side * 2 - 1, j / (nodes - 1), r], a)
      }
    }
  }
  g.setAttribute('position', new T.BufferAttribute(positions, 3))
  g.setAttribute('tangent', new T.BufferAttribute(tangents, 3))
  g.setAttribute('strand', new T.BufferAttribute(tags, 3))
  g.setIndex(new T.BufferAttribute(indices, 1))
  g.setDrawRange(0, ranges[0].count)
  g.instanceCount = 1
  const sway = new T.Vector2()
  const uniforms = {
    fade: { value: 1 },
    width: { value: width },
    sway: { value: sway },
    detail: { value: 0 },
    pigment: { value: new T.Color(p.hair) },
    silver: { value: face === 5 ? 0.13 : 0 },
  }
  const mat = new T.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    side: T.DoubleSide,
    alphaToCoverage: true,
  })
  mat.forceSinglePass = true
  const mesh = new T.Mesh(g, mat)
  return {
    mesh,
    detail(level: number, pixels: number) {
      mesh.visible = mat.opacity > 0
      if (!mesh.visible) return
      // Vary density continuously between tiers. Wider locks compensate
      // for the removed strands without changing the underlying hairstyle.
      const density = 0.22 + 0.78 * smooth(0, 112, pixels)
      const range = ranges[level]
      g.setDrawRange(range.start, Math.round(roots * density) * (range.count / roots))
      uniforms.width.value = width * density ** -0.39
      uniforms.fade.value = mat.opacity
      const fine = (uniforms.detail.value = smooth(134, 240, pixels))
      g.instanceCount = 1 + Math.ceil(15 * fine)
    },
    update(a: Pose) {
      const weight = (short || updo ? 0.0005 : hanging ? 0.009 : 0.0025) * a.energy
      sway.set(weight * Math.sin(a.swing - 0.73), 0.52 * weight * Math.cos(a.swing * 2 - 0.54))
    },
    dispose() {
      g.dispose()
      mat.dispose()
    },
  }
}
