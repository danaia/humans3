import * as T from 'three'
import cards from './cards.json'
import { smooth, type Person } from './identity'
import { hairMotion } from './hairMotion'
import { indexLevels } from './lod'
import type { Models, dimensions } from './portrait'
import type { Pose } from './walk'
import { haircut, shapeGroom, type Cut } from './hairStyles'

// The base ribbon provides continuous coverage. The next two instances
// split out narrower locks, and the rest carry fine silhouette hairs.
const extraLayers = 7
const vertexShader = `
attribute vec3 tangent, across;
attribute vec4 profile;
attribute vec4 strand;
uniform float width, detail;
attribute float flex;
uniform vec3 sway, lag;
varying vec3 along, radial, viewDir;
varying vec4 lock;
void main(){
 float t=strand.y;
 float id=float(gl_InstanceID);
 float r=fract(strand.z+.618034*id);
 float child=step(.5,id);
 float fine=step(2.5,id);
 float fade=child*smoothstep(id-1.,id,detail*${extraLayers}.);
 // Sample a flattened elliptical cross-section in the transported frame.
 vec3 depth=cross(tangent,across);
 float freeEnd=smoothstep(.0,.13,t);
 float a=6.283185*r+t*(.32+.65*strand.w);
 float w=profile.x, h=profile.y;
 vec3 offset=across*cos(a)*(.44+.66*w)+depth*sin(a)*(.28+.95*h);
 float loose=smoothstep(.94,.998,r)*fine;
 float spread=fade*(.68+.54*fine+loose*t*1.65);
 // Short flyaways lift from the combed surface along the temples.
 float temple=smoothstep(.012,.054,position.z)*(1.-smoothstep(.095,.125,position.y));
 float lift=temple*fine*fade*(1.-smoothstep(.08,.29,t));
 offset+=lift*vec3(.41*cos(a),-.57-.63*r,.72+.51*sin(a));
 vec3 bow=mat2x3(across,depth)*(profile.zw-.5);
 vec3 p=position+width*abs(strand.x)*freeEnd*(offset*spread+bow*(.96+fine));
 // As in Humans 2, the tip trails the bend. Neighbouring locks share
 // most of the response, with a small timing difference between bundles.
 float delay=flex*(.52+.75*strand.w+.23*strand.z);
 vec3 bend=(sway-delay*lag)*(.64+.48*strand.w+.24*strand.z);
 // Reduce inward travel near the cheek and neck, retaining tangential motion.
 vec2 outDir=p.xz*inversesqrt(dot(p.xz,p.xz)+.00001);
 float protect=1.-smoothstep(.074,.125,length(p.xz));
 bend.xz-=outDir*min(0.,dot(outDir,bend.xz))*.94*protect;
 p+=bend*flex*flex;
 vec3 axis=normalize(tangent+flex*8.*bend+fade*(.023+.021*fine)*offset);
 along=mat3(modelMatrix)*axis;
 radial=mat3(modelMatrix)*normalize((p-vec3(0.,.026,-.009))*vec3(1.,.82,.86));
 viewDir=cameraPosition-(modelMatrix*vec4(p,1.)).xyz;
 vec4 q=modelViewMatrix*vec4(p,1.);
 vec3 v=mat3(modelViewMatrix)*axis;
 vec2 side=normalize(vec2(-v.y,v.x)+vec2(.00001));
 float size=mix(1.-.46*detail,fade*mix(.154,.036,fine),child);
 float taper=mix(.36+.74*w,.68+.32*w,fine)*(1.-.91*smoothstep(.68+.16*r,1.,t));
 // Keep coverage at grazing angles. Close cards use the projected width
 // axis, while individual fibres and distant silhouettes face the camera.
 vec2 projected=(mat3(modelViewMatrix)*across).xy;
 projected*=smoothstep(-.24,.24,dot(projected,side))*2.-1.;
 vec2 span=mix(side,projected,detail*(1.-fine)*.42);
 q.xy+=span*strand.x*width*size*taper*(.055+.945*freeEnd);
 gl_Position=projectionMatrix*q;
 lock=vec4(sign(strand.x),t,r,strand.w);
}
`

// Directional fiber highlights adapted from Humans 2's MIT hair shader
// (Sander Mørch-Jensen, see public/HAIR-SHADER-LICENSE.txt).
const fragmentShader = `
varying vec3 along,radial,viewDir;
varying vec4 lock;
uniform vec3 pigment;
uniform float silver,fade,detail;
void main(){
 vec3 n=normalize(radial), l=normalize(vec3(3.2,8.,3.9));
 vec3 t=normalize(along), view=normalize(viewDir);
 float key=.26+.74*max(dot(n,l),0.);
 float root=smoothstep(0.,.37,lock.y);
 // Filter fine lines in screen space. Their phase stays attached to the
 // ribbon through turns, changes in resolution and head motion.
 float u=lock.x*(2.8+1.36*lock.z)+lock.z*73.+lock.y*.31;
 float clarity=detail*(1.-smoothstep(.23,.77,fwidth(u)));
 float grain=sin(6.283185*u+.55*sin(2.4*u+lock.y*3.));
 float threads=clarity*(.62*grain+.38*sin(11.7*u+lock.y));
 float edge=abs(lock.x)+threads*.13;
 if(edge>.98) discard;
 float shift=dot(t,normalize(l+view))+.065+.038*lock.x+.09*(lock.w-.5)+.041*threads;
 float glint=exp(-shift*shift*mix(78.,132.,lock.z));
 float back=shift-.27;
 float bounce=exp(-back*back*29.);
 float rim=1.-abs(dot(n,view));
 float light=sqrt(max(0.,1.-pow(abs(dot(l,t)),2.)));
 float dye=.58+.79*lock.w+.43*(lock.z-.5);
 float grey=smoothstep(1.-silver,1.05,lock.z);
 vec3 base=mix(pigment,vec3(.29,.27,.24),grey*.23)*dye;
 float body=(.48+.52*root)*(.78+.22*(1.-lock.x*lock.x));
 vec3 c=base*(.34+key*(1.06*light+.55*bounce));
 c+=vec3(.106,.099,.093)*glint*key*(.41+.92*lock.w);
 c+=vec3(.024,.028,.034)*rim*rim*rim*(.43+.57*key);
 // Faint cool transmission through the outer fibres.
 float halo=pow(max(0.,dot(n,normalize(vec3(-.55,.65,-.52)))),3.);
 c+=vec3(.038,.044,.054)*halo*light*(.38+.62*rim)*root;
 c*=body*(1.+.66*threads);
 gl_FragColor=vec4(c,fade*(1.-smoothstep(.72,.98,edge)));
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

function buildHair(p: Person, data: Models, fit: ReturnType<typeof dimensions>, cut: Cut) {
  const { roots } = data
  const { nodes, width, points, lock, motion } = shapeGroom(p, data, fit, cut)
  const g = new T.InstancedBufferGeometry()
  const positions = new Float32Array(roots * nodes * 6)
  // Only positions require full precision. Normalized attributes save
  // bandwidth when the same ribbons are instanced for portrait detail.
  const tangents = new T.BufferAttribute(new Int16Array(positions.length), 3, true)
  const across = new T.BufferAttribute(new Int8Array(positions.length), 3, true)
  const profile = new T.BufferAttribute(new Uint8Array(roots * nodes * 8), 4, true)
  const flex = new T.BufferAttribute(new Uint8Array(positions.length / 3), 1, true)
  const tags = new T.BufferAttribute(new Int16Array(roots * nodes * 8), 4, true)
  const { indices, ranges } = ribbonLevels(roots, nodes)
  const dir = new T.Vector3(), prev = new T.Vector3(), axis = new T.Vector3()
  const rotation = new T.Quaternion()
  for (let i = 0; i < roots; i++) {
    const { r, value, widthScale, tiePoint, mobility } = lock(i)
    const card = cards[Math.floor(r * cards.length)]
    for (let j = 0; j < nodes; j++) {
      const n = (i * nodes + j) * 2
      dir.subVectors(points[Math.min(nodes - 1, j + 1)], points[Math.max(0, j - 1)]).normalize()
      // Parallel transport (HairDeck Bishop frame). Re-seed a degenerate
      // frame when a short guide doubles back or has coincident points.
      if (!dir.lengthSq()) {
        if (j) dir.copy(prev)
        else dir.set(0, 1, 0)
      }
      if (!j) {
        axis.copy(points[0]).setY(points[0].y - .026).cross(dir)
        if (axis.lengthSq() < 1e-10) axis.set(1, 0, 0).cross(dir)
        if (axis.lengthSq() < 1e-10) axis.set(0, 1, 0).cross(dir)
        axis.normalize().applyAxisAngle(dir, (r - .5) * .8)
      } else {
        axis.applyQuaternion(rotation.setFromUnitVectors(prev, dir))
      }
      prev.copy(dir)
      const sample = 4 * Math.round(j * (card.length / 4 - 1) / (nodes - 1))
      for (let side = 0; side < 2; side++) {
        points[j].toArray(positions, 3 * (n + side))
        flex.setX(n + side, mobility * Math.max(0, (j / (nodes - 1) - tiePoint) / (1 - tiePoint)))
        across.setXYZ(n + side, axis.x, axis.y, axis.z)
        for (let c = 0; c < 4; c++) profile.array[4 * (n + side) + c] = card[sample + c]
        tangents.setXYZ(n + side, dir.x, dir.y, dir.z)
        tags.setXYZW(n + side, (side * 2 - 1) * widthScale / 1.14, j / (nodes - 1), r, value)
      }
    }
  }
  g.setAttribute('position', new T.BufferAttribute(positions, 3))
  g.setAttribute('tangent', tangents)
  g.setAttribute('across', across)
  g.setAttribute('profile', profile)
  g.setAttribute('strand', tags)
  g.setAttribute('flex', flex)
  g.setIndex(new T.BufferAttribute(indices, 1))
  g.setDrawRange(0, ranges[0].count)
  g.instanceCount = 1
  return { geometry: g, width, motion, ranges }
}

export function groom(p: Person, data: Models, fit: ReturnType<typeof dimensions>) {
  const original = haircut(p)
  let current = buildHair(p, data, fit, original)
  const motion = hairMotion()
  const uniforms = {
    fade: { value: 1 },
    width: { value: current.width },
    sway: { value: motion.sway },
    lag: { value: motion.lag },
    detail: { value: 0 },
    pigment: { value: new T.Color(p.hair) },
    silver: { value: p.rollator ? .92 : p.face === 9 ? 0.68 : p.face === 8 ? 0.1 : p.face === 5 ? 0.18 : 0 },
  }
  const mat = new T.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    side: T.DoubleSide,
    alphaToCoverage: true,
  })
  mat.forceSinglePass = true
  const mesh = new T.Mesh(current.geometry, mat)
  let style = original
  const settings = {
    get style() { return style },
    density: 100,
    setStyle(next: Cut) {
      if (p.cap || style === next) return
      const previous = current.geometry
      current = buildHair(p, data, fit, next)
      mesh.geometry = current.geometry
      previous.dispose()
      motion.reset()
      style = next
    },
    reset() {
      settings.density = 100
      settings.setStyle(original)
    },
  }
  return {
    mesh,
    settings,
    detail(level: number, pixels: number) {
      mesh.visible = mat.opacity > 0
      if (!mesh.visible) return
      // Vary density continuously between tiers. Wider locks compensate
      // for the removed strands without changing the underlying hairstyle.
      const { geometry: g, ranges, width } = current
      const fullness = settings.density / 100
      const density = (0.22 + 0.78 * smooth(0, 112, pixels)) * Math.min(1, fullness)
      const range = ranges[level]
      g.setDrawRange(range.start, Math.round(data.roots * density) * (range.count / data.roots))
      uniforms.width.value = width * density ** -0.39 * fullness ** .8
      uniforms.fade.value = mat.opacity
      const fine = (uniforms.detail.value = smooth(134, 240, pixels))
      g.instanceCount = 1 + Math.ceil(extraLayers * fine)
    },
    update(a: Pose) {
      const gust = 1.8 * a.time + p.phase
      const breeze = .16 * Math.sin(gust) + .09 * Math.sin(2.7 * gust + a.head.x)
      motion.update(a, current.motion, breeze)
    },
    dispose() {
      current.geometry.dispose()
      mat.dispose()
    },
  }
}
