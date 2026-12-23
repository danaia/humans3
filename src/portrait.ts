import * as T from 'three'
import { chin, clamp, crown, drift, mix, noise, seededRandom, smooth, type Person } from './identity'
import { groom } from './hair'
import { indexLevels, installLevels } from './lod'
import type { Pose } from './walk'

const phi = (1 + Math.sqrt(5)) / 2

// The five fields follow tools/bake_heads.mjs. All identities share these
// signed byte buffers, including the change in lighting over a raised cheek.
const actions = ['smile', 'press', 'lift', 'knit', 'jaw'] as const
function muscles(template: Int16Array, triangles: Uint16Array, fields: Int8Array[]) {
  const rest = Float32Array.from(
    { length: fields[0].length },
    (_, i) => template[10 * Math.floor(i / 3) + (i % 3)],
  )
  const geo = new T.BufferGeometry()
  geo.setIndex(new T.BufferAttribute(triangles, 1))
  const xyz = new T.BufferAttribute(rest.slice(), 3)
  geo.setAttribute('position', xyz)
  geo.computeVertexNormals()
  const normal = geo.getAttribute('normal').array
  const original = normal.slice()
  const attributes: Record<string, T.BufferAttribute> = {}
  actions.forEach((name, i) => {
    const delta = fields[i]
    // Linearize at half strength. A packed unit is ten template units.
    for (let j = 0; j < rest.length; j++) xyz.array[j] = rest[j] + 5 * delta[j]
    geo.computeVertexNormals()
    const change = Int8Array.from(normal, (n, j) => Math.round(127 * clamp(n - original[j], -1, 1)))
    attributes[name] = new T.BufferAttribute(delta, 3)
    attributes[name + 'Normal'] = new T.BufferAttribute(change, 3, true)
  })
  geo.dispose()
  return attributes
}

// Humans 2 stores positions in centimetres. Keep the common topology and
// delta fields shared across all eight fits. See tools/bake_heads.mjs.
export function unpack(buffer: ArrayBuffer) {
  const [vertices, indices, skinCount, roots, steps] = new Uint32Array(buffer, 0, 5)
  const triangles = new Uint16Array(buffer, 20, indices)
  let offset = 20 + indices * 2
  const read = (length: number) => {
    const field = new Int16Array(buffer, offset, length)
    offset += length * 2
    return field
  }
  const template = read(vertices * 10)
  const faces = Array.from({ length: 8 }, () => {
    const shape = read(vertices * 5),
      scalp = read(roots * 3)
    const [jaw, breadth] = read(2)
    let top = 0
    for (let i = 1; i < shape.length; i += 5) top = Math.max(top, shape[i])
    return { shape, scalp, jaw, breadth, top }
  })
  const guides = Array.from({ length: 5 }, () => read(roots * steps * 3))
  const sizes = new Uint32Array(buffer, offset, 3)
  offset += sizes.byteLength
  const levels = indexLevels([
    triangles,
    ...Array.from(sizes, (count) => {
      const indices = new Uint16Array(buffer, offset, count)
      offset += indices.byteLength
      return indices
    }),
  ])
  const fields = actions.map(() => {
    const delta = new Int8Array(buffer, offset, 3 * vertices)
    offset += delta.byteLength
    return delta
  })
  if (offset !== buffer.byteLength) throw Error('Unexpected portrait data')
  const expressions = muscles(template, triangles, fields)
  return { triangles, levels, template, skinCount, vertices, faces, roots, steps, guides, expressions }
}
export type Models = ReturnType<typeof unpack>

export async function portraits() {
  const image = new Image()
  image.src = '/faces.jpg'
  const [response] = await Promise.all([fetch('/heads.bin'), image.decode()])
  if (!response.ok) throw Error('Unable to load the portrait model')
  const buffer = await response.arrayBuffer()
  const canvas = document.createElement('canvas')
  const w = (canvas.width = image.width),
    h = (canvas.height = image.height)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0)
  const rgb = ctx.getImageData(0, 0, w, h).data
  const tones = Array.from({ length: 8 }, (_, i) => {
    const c = new T.Color(0)
    for (const [x, y] of [
      [0.18, 0.52],
      [0.82, 0.52],
      [0.23, 0.63],
      [0.72, 0.6],
      [0.5, 0.055],
    ]) {
      const j = 4 * (Math.floor((((i % 4) + x) * w) / 4) + w * Math.floor(((Math.floor(i / 4) + y) * h) / 2))
      c.add(new T.Color(rgb[j] / 255, rgb[j + 1] / 255, rgb[j + 2] / 255).convertSRGBToLinear())
    }
    return c.multiplyScalar(0.2)
  })
  const map = new T.Texture(image)
  map.flipY = false
  map.colorSpace = T.SRGBColorSpace
  map.needsUpdate = true
  return { data: unpack(buffer), map, tones }
}
export type Atlas = Awaited<ReturnType<typeof portraits>>

export function dimensions(p: Person, data: Models) {
  const { top, jaw, breadth } = data.faces[p.face]
  const height = (crown - chin) * p.headScale
  // A soft golden-section guide for chin-to-crown height vs cheek width.
  // Preserve most of the fitted width, including differences between people.
  const measured = breadth * 0.00001 * Math.sqrt(p.headScale) * (1 + 0.038 * p.mass)
  const width = mix(measured, height / phi, 0.28)
  const sx = width / breadth,
    sy = height / (top - jaw),
    sz = 0.00000955 * p.headScale
  const cy = crown * p.headScale - top * sy
  // Round the back of the skull above the neck. Follicles share this offset.
  const nape = (y: number, z: number) =>
    0.004 * p.headScale * smooth(-1400, -5100, z) * smooth(500, -3500, y) * smooth(-7600, -4500, y)
  return { sx, sy, sz, cy, cz: -1650 * sz, nape }
}

// Only the weights change each frame. Neither the shadow pass nor the CPU
// needs to deform the full face to animate the expression.
const muscleInputs = `
attribute vec3 smile, press, lift, knit, jaw;
attribute vec3 smileNormal, pressNormal, liftNormal, knitNormal, jawNormal;
uniform vec4 expression;
uniform vec3 muscleUnit;
uniform vec2 jawBias;
`
const activate = `
float side = jawBias.y * clamp(chart.x * .45, -1., 1.);
vec4 w = expression * vec4(1.+side, 1.-side, 1.-side, 1.+side);
vec3 offset = w.x*smile + w.y*press + w.z*lift + w.w*knit + jawBias.x*jaw;
objectNormal += 2.*(w.x*smileNormal + w.y*pressNormal + w.z*liftNormal +
  w.w*knitNormal + jawBias.x*jawNormal);
`

// Retain the street's lights, fog and cast shadows. The packed coordinates
// describe the skin projection and the local chart of each moving iris.
const surface = `
uniform vec3 skinTone, hairTone, irisTone;
uniform vec3 aim;
uniform float beard;
float grain(vec3 p){
 vec3 a=fract(p*.1031);
 a+=dot(a,a.yzx+33.33);
 return fract((a.x+a.y)*a.z);
}
float bell(vec2 p){return exp(-dot(p,p));}

varying vec4 field, guide;
vec3 eyes(vec2 xy){
 vec2 d=xy-aim.xy+vec2(sign(guide.x)*aim.z,0.);
 float r=length(d);
 float grain=fract(sin(floor(atan(d.y,d.x)*98.0))*1738.7);
 float ring=1.0-smoothstep(.76,1.,r);
 vec3 iris=irisTone*(.36+.83*grain)*(.21+.79*ring);
 iris=mix(vec3(.005,.003,.002),iris,smoothstep(.46,.53,r));
 vec3 white=vec3(.35,.305,.28);
 float shade= .65-.44*smoothstep(-.28,.64,xy.y)-.27*smoothstep(1.,2.2,abs(xy.x));
 vec2 glint=d-vec2(-.29,.21);
 return mix(iris,white,smoothstep(.88,1.08,r))*max(.1,shade)
    +vec3(.69,.8,1.)*(1.18*exp(-90.*dot(glint,glint))+.08*exp(-6.*dot(glint,glint)));
}
vec3 complexion(){
 if(field.w<-.5)return eyes(vMapUv);
 vec3 pigment=texture2D(map,vMapUv).rgb;
 vec3 tone=mix(skinTone,pigment,field.x);
 // Keep pores, freckles and stubble locked to the moving surface.
 float x=abs(guide.x),y=guide.y,z=guide.z;
 float close=1.-smoothstep(.07,.15,length(fwidth(guide.xyz)));
 float pore=(grain(floor(guide.xyz*21.))-.5)*close;
 float speck=grain(floor(guide.xyz*6.2));
 float front=smoothstep(5.,8.,z);
 float lid=bell(vec2((x-3.17)*.68,(y-4.04)*4.4));
 float crease=bell(vec2((x-3.23)*.79,(y-4.46-.135*sin(2.34*x))*8.8));
 float cheek=bell(vec2((x-4.48)*.46,(y-.74)*.56));
 float flush=.5*cheek*front+.63*smoothstep(7.05,8.4,x);
 tone*=vec3(1.+.095*flush,1.-.19*flush,1.-.165*flush);
 tone*=1.-front*(.4*lid+.24*crease+.13*bell(vec2((x-3.1)*.74,(y-2.8)*4.)));
 tone*=1.+.12*pore+.09*close*(speck-.5)-step(.988,speck)*.21*cheek*close;
 float stub=guide.w*beard*(1.-.47*field.x);
 tone=mix(tone,hairTone*.75,stub*(.44+.31*pore+.16*speck));
 tone=mix(tone,hairTone,.42*field.w);
 float arc=4.045-.27*(x-3.17)*(x-3.17);
 float edge=bell(vec2((x-3.14)*.65,(y-arc)*8.7))*smoothstep(8.,9.,z);
 tone*=field.y*(1.-.75*edge);
 return mix(tone,hairTone*(.37+.18*pore),smoothstep(.05,.95,field.z));
}
`
export function portrait(p: Person, atlas: Atlas) {
  const { data, map, tones } = atlas
  const { vertices, skinCount, triangles, template } = data
  const { shape } = data.faces[p.face]
  const fit = dimensions(p, data)
  const { sx, sy, sz, cy, cz, nape } = fit
  const positions = new Float32Array(3 * vertices)
  const uv = new Float32Array(2 * vertices)
  const chart = new Float32Array(4 * vertices)
  const field = new Float32Array(4 * vertices)
  const delta = new Float32Array(3 * vertices)
  const seed = seededRandom(p.seed + 2031)
  const jawWidth = 0.035 * p.mass + 0.065 * (seed() - 0.5) - 0.025
  const nose = (seed() - 0.5) * 0.006
  const cheek = (seed() - 0.5) * 0.004
  for (let i = 0; i < vertices; i++) {
    const a = i * 10,
      b = i * 5
    const x = template[a] / 1000,
      y = template[a + 1] / 1000,
      z = template[a + 2] / 1000
    const u = Math.abs(x)
    // Taper the studio bust into the independently moving neck.
    const taper = smooth(mix(-1.5, -3.1, smooth(0, -4, z)), -9.3, y) * smooth(9, 3, z)
    const jaw = smooth(-1, -5, y) * smooth(2, 7, z)
    const ridge = smooth(10, 12.5, z) * smooth(2, 0, u) * smooth(-2, 0, y)
    const cheekbone = smooth(1, 4, u) * smooth(6, 9, z) * smooth(3, 0, Math.abs(y - 0.3))
    positions[i * 3] = shape[b] * sx * (1 + jawWidth * jaw - 0.36 * taper)
    positions[i * 3 + 1] = shape[b + 1] * sy + cy + 0.005 * taper
    positions[i * 3 + 2] =
      (shape[b + 2] * sz + cz) * (1 - 0.59 * taper) -
      0.017 * taper +
      nose * ridge +
      cheek * cheekbone -
      nape(shape[b + 1], shape[b + 2])
    if (i >= skinCount) {
      chart[4 * i] = x
      uv.set([(x - 3.16 * Math.sign(x)) / 0.61, (y - 3.515) / 0.61], 2 * i)
      field[4 * i + 3] = -1
      continue
    }
    delta.set([template[a + 7] * sx * 0.96, template[a + 8] * sy * 0.96, template[a + 9] * sz * 0.96], 3 * i)
    const h = shape[b + 3] / 10000,
      v = shape[b + 4] / 10000
    const fade = smooth(0.003, 0.14, Math.min(h, 1 - h, v, 1 - v)) * smooth(5.8, 8.6, z)
    // The atlas contains eyes. Fade its whites and pupils out at the lid
    // margins so only the separate 3D eyes can look around and blink.
    const lid = Math.hypot((u - 3.17) / 1.46, (y - 3.47) / 0.54)
    const atlasWeight = fade * smooth(0.8, 1.21, lid) * 0.9
    const ao = template[a + 3] / 1000
    const lashes =
      smooth(3.45, 3.89, y) *
      smooth(4.28, 3.95, y) *
      smooth(1.64, 1.15, Math.abs(u - 3.21)) *
      smooth(8.4, 9, z) *
      smooth(0.86, 0.42, ao)
    const lower =
      smooth(0.26, 0.05, Math.abs(y - 3.025 - 0.21 * (u - 3.22) ** 2)) *
      smooth(1.58, 0.96, Math.abs(u - 3.2)) *
      smooth(8, 9.3, z)
    const cavity = (0.12 + 0.88 * ao ** 0.56) * (1 - lashes * (p.feminine ? 0.9 : 0.75)) * (1 - 0.48 * lower)
    const shadow = 1 - 0.27 * smooth(-4, -7, y) * smooth(11, 6, z)
    chart.set([x, y, z, template[a + 6] / 1000], 4 * i)
    const scalp = (template[a + 4] / 1000) * smooth(-5.2, -3.7, y)
    const brow = template[a + 5] / 1000
    field.set([atlasWeight, cavity * shadow, scalp, brow * (1 - 0.18 * fade)], 4 * i)
    uv.set(
      [((p.face % 4) + clamp(h, 0.005, 0.995)) / 4, (Math.floor(p.face / 4) + clamp(v, 0.005, 0.995)) / 2],
      2 * i,
    )
  }
  const geo = new T.BufferGeometry()
  geo.setIndex(new T.BufferAttribute(triangles, 1))
  geo.setAttribute('position', new T.BufferAttribute(positions, 3))
  geo.setAttribute('uv', new T.BufferAttribute(uv, 2))
  geo.setAttribute('chart', new T.BufferAttribute(chart, 4))
  geo.setAttribute('features', new T.BufferAttribute(field, 4))
  for (const [name, attribute] of Object.entries(data.expressions)) geo.setAttribute(name, attribute)
  geo.morphAttributes.position = [new T.BufferAttribute(delta, 3)]
  geo.morphTargetsRelative = true
  geo.computeVertexNormals()
  const aim = new T.Vector3()
  const expression = new T.Vector4(0, 0, 0, 0)
  const jawBias = new T.Vector2()
  const iris = ['#663717', '#562b18', '#778268', '#3d291c', '#60402b', '#547888', '#452a19', '#6c8893'][
    p.face
  ]
  const mat = new T.MeshStandardMaterial({ map, roughness: 0.68 })
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      beard: { value: [0, 0.86, 0.57, 0, 0, 0.39, 0.19, 0][p.face] },
      skinTone: { value: tones[p.face] },
      hairTone: { value: new T.Color(p.hair) },
      irisTone: { value: new T.Color(iris) },
      aim: { value: aim },
      expression: { value: expression },
      jawBias: { value: jawBias },
      muscleUnit: { value: new T.Vector3(sx, sy, sz).multiplyScalar(10) },
    })
    s.vertexShader =
      muscleInputs +
      'attribute vec4 features,chart; varying vec4 field, guide;\n' +
      s.vertexShader
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nfield=features; guide=chart;')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + activate)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += offset * muscleUnit;')
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', surface + '\nvoid main() {')
      .replace('#include <map_fragment>', 'diffuseColor.rgb=complexion();')
      // The roots form a matte underlayer. Keep the skin BRDF from
      // producing a second, bright highlight through a dark hair part.
      .replace(
        '#include <opaque_fragment>',
        `float coverage = smoothstep(.12, .83, field.z);
         float fleck = grain(floor(guide.xyz * 12.));
         vec3 roots = hairTone * (.46 + .32 * fleck);
         outgoingLight = mix(outgoingLight, roots, coverage);
         #include <opaque_fragment>`,
      )
  }
  const mesh = new T.Mesh(geo, mat)
  mesh.castShadow = mesh.receiveShadow = true
  const faceLevel = installLevels(mesh, data.levels)
  const hair = groom(p, data, fit)
  mesh.add(hair.mesh)
  const direction = new T.Vector3(),
    inverse = new T.Quaternion()
  const interval = 3.2 + seed() * 2.35
  const hood = [0.095, 0.122, 0.168, 0.085, 0.068, 0.174, 0.11, 0.072][p.face]
  function update(a: Pose) {
    mesh.position.copy(a.head)
    mesh.quaternion.copy(a.headQ)
    const t = a.time
    const cycle = t / interval + p.phase
    const blinkTime = (cycle % 1) * interval - 0.42 - 0.63 * (1 + drift(Math.floor(cycle), p.seed + 414))
    const blink = smooth(0, 0.068, blinkTime) * smooth(0.206, 0.084, blinkTime)
    const f = a.face
    expression.set(f.smile, f.press, f.lift, f.knit)
    jawBias.set(f.jaw, f.bias)
    aim.set(
      1.92 * Math.sin(a.eyeYaw) + 0.036 * drift(t * 4.3, p.seed),
      -0.054 + 1.86 * Math.sin(a.eyePitch) + 0.03 * drift(t * 3.1, p.seed + 109),
      0,
    )
    if (a.phone && a.handsetFocus > 0) {
      // Read small patches of the screen. Each fixation is held in phone
      // space while the hand moves and the eyes converge at close range.
      const beat = t * (2.1 + p.phase) + p.phase
      const line = Math.floor(beat)
      const across = mix(
        noise(line, p.seed + 564),
        noise(line + 1, p.seed + 564),
        smooth(0.8, 1, beat - line),
      )
      direction
        .set(0.022 * across, 0.034 * drift(t * 1.2, p.seed + 565), 0)
        .multiplyScalar(a.reading)
        .applyQuaternion(a.phone.rotation)
        .add(a.phone.position)
        .sub(a.head)
        .applyQuaternion(inverse.copy(a.headQ).invert())
      const d = Math.max(0.17, direction.z - 0.078)
      aim.x = mix(aim.x, clamp((direction.x / d) * 2.1, -0.85, 0.85), a.handsetFocus)
      aim.y = mix(aim.y, clamp(((direction.y - 0.013) / d) * 2.1, -0.61, 0.5), a.handsetFocus)
      aim.z = Math.min(0.15, 0.058 / d) * a.handsetFocus
    }
    aim.x = clamp(aim.x, -0.88, 0.88)
    aim.y = clamp(aim.y, -0.61, 0.5)
    const lid = clamp(hood - 0.19 * aim.y + 0.045 * a.reading, 0, 0.4)
    mesh.morphTargetInfluences![0] = mix(lid, 1, blink)
    hair.update(a)
  }
  return {
    mesh,
    hair: hair.settings,
    update,
    detail(level: number, pixels: number) {
      faceLevel(level)
      hair.detail(level, pixels)
    },
    materials: [mat, hair.mesh.material],
    dispose() {
      geo.dispose()
      mat.dispose()
      hair.dispose()
    },
  }
}
