import * as T from 'three'
import { chin, clamp, crown, drift, mix, noise, seededRandom, smooth, type Person } from './identity'
import { embrace } from './couple'
import { groom } from './hair'
import { indexLevels, installLevels } from './lod'
import type { Pose } from './walk'

const phi = (1 + Math.sqrt(5)) / 2

// In the same order as the fitted heads and the texture sheets.
const features: [iris: string, beard: number, hood: number][] = [
  ['#663717', 0, .095],
  ['#562b18', .86, .122],
  ['#778268', .57, .168],
  ['#3d291c', 0, .085],
  ['#60402b', 0, .068],
  ['#547888', .39, .174],
  ['#452a19', .19, .11],
  ['#6c8893', 0, .072],
  ['#452718', 0, .14],
  ['#567993', .75, .18],
  ['#382215', .53, .128],
  ['#778652', 0, .09],
  ['#392012', .095, .09],
  ['#596369', .08, .18],
  ['#4c2918', 0, .108],
  ['#59311c', 0, .103],
]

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
// delta fields shared across all fits. See tools/bake_heads.mjs.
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
  const faces = Array.from({ length: features.length }, () => {
    const shape = read(vertices * 5),
      scalp = read(roots * 3)
    const [jaw, breadth] = read(2)
    let top = 0
    for (let i = 1; i < shape.length; i += 5) top = Math.max(top, shape[i])
    return { shape, scalp, jaw, breadth, top }
  })
  const guides = Array.from({ length: 5 }, () => read(roots * steps * 3))
  offset += offset % 4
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
  // For close lip contact use the studio's blended funnel and pucker.
  const pucker = new Int8Array(buffer, offset, 3 * vertices)
  offset += pucker.byteLength
  if (offset !== buffer.byteLength) throw Error('Unexpected portrait data')
  const expressions = muscles(template, triangles, fields)
  return { triangles, levels, template, skinCount, vertices, faces, roots, steps, guides, expressions, pucker }
}
export type Models = ReturnType<typeof unpack>

// Keep each sheet at its native resolution. Each material samples just one.
async function sheet(src: string, columns: number, rows = 2) {
  const image = new Image()
  image.src = src
  await image.decode()
  const canvas = document.createElement('canvas')
  const w = (canvas.width = image.width),
    h = (canvas.height = image.height)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0)
  const rgb = ctx.getImageData(0, 0, w, h).data
  // The single headshot includes the whole head with a grey backdrop.
  // Sample the cheeks and forehead well inside its silhouette.
  const samples = rows === 1
    ? [[.35, .55], [.65, .55], [.5, .32], [.34, .61], [.66, .61]]
    : [[.18, .52], [.82, .52], [.23, .63], [.72, .6], [.5, .055]]
  const tones = Array.from({ length: columns * rows }, (_, i) => {
    const c = new T.Color(0)
    for (const [x, y] of samples) {
      const col = Math.floor((((i % columns) + x) * w) / columns)
      const row = Math.floor(((Math.floor(i / columns) + y) * h) / rows)
      const j = 4 * (col + w * row)
      c.add(new T.Color(rgb[j] / 255, rgb[j + 1] / 255, rgb[j + 2] / 255).convertSRGBToLinear())
    }
    return c.multiplyScalar(0.2)
  })
  const map = new T.Texture(image)
  map.flipY = false
  map.colorSpace = T.SRGBColorSpace
  map.needsUpdate = true
  return { map, tones, columns, rows }
}

export async function portraits() {
  const [response, ...sheets] = await Promise.all([
    fetch('/heads.bin'), sheet('/faces.jpg', 4), sheet('/faces2.jpg', 2), sheet('/kai.jpg', 1, 1), sheet('/arthur.jpg', 1, 1),
    sheet('/audience.jpg', 2, 1),
  ])
  if (!response.ok) throw Error('Unable to load the portrait model')
  const data = unpack(await response.arrayBuffer())
  return { data, sheets, tones: sheets.flatMap(s => s.tones) }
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
uniform vec4 tile;
uniform vec3 aim;
uniform float beard;
float grain(vec3 p){
 vec3 a=fract(p*.1031);
 a+=dot(a,a.yzx+33.33);
 return fract((a.x+a.y)*a.z);
}
float bell(vec2 p){return exp(-dot(p,p));}

varying vec4 field, guide;
// Keep the hairline anchored to template space. Break up the fitted
// scalp mask with fine, combed tufts and fade the detail at a distance.
float hairline(){
 float proximity=1.-smoothstep(.045,.22,length(fwidth(guide.xyz)));
 float tuft=sin(guide.x*27.+guide.y*8.+guide.z*13.);
 float fuzz=grain(floor(guide.xyz*vec3(12.,4.,12.)))-.5;
 float margin=field.z*(1.-field.z);
 return field.z+margin*proximity*(.43*tuft+1.38*fuzz);
}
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
// The scans stop just below the lips. Borrow fine detail from this
// person's own cheek or stubble, avoiding the lips and the adjacent tile.
// Work in neutral head coordinates so the patch follows facial expressions.
vec3 skinDetail(vec2 coord, float stubble, float level) {
 vec2 cheek = vec2(.072,.442) + coord * vec2(.18,.18);
 if(tile.w==1.)cheek=vec2(.305,.513)+coord*vec2(.105,.094);
 vec2 jaw = vec2(.08,.75) + coord * vec2(.182,.21);
 vec2 uv = tile.xy + tile.zw * mix(cheek, jaw, stubble);
 vec3 fine = textureLod(map,uv,level).rgb;
 vec3 broad = textureLod(map,uv,3.4).rgb;
 return clamp((fine+.015)/(broad+.015),.38,1.95);
}
vec3 wrappedDetail(float stubble, float level){
 // Measure distance around the jaw rather than flattening the sides.
 // Stagger the two samples so neither mirrored edge forms a visible seam.
 float arc=9.7*atan(guide.x,guide.z-1.);
 vec2 p=vec2(arc,-guide.y + .48*(10.-guide.z));
 p+=.09*sin(p.yx*2.4)+.035*sin(p*5.13);
 vec2 a=abs(fract(p*vec2(.211,.175)+.13)*2.-1.);
 vec2 b=abs(fract(p*vec2(.211,.175)+.38)*2.-1.);
 vec2 edge=abs(a-.5);
 float t=smoothstep(.21,.49,max(edge.x,edge.y));
 return mix(skinDetail(a,stubble,level),skinDetail(b,stubble,level),.22+.56*t);
}
vec3 complexion(){
 if(field.w<-.5)return eyes(vMapUv);
 vec3 pigment=texture2D(map,vMapUv).rgb;

 // Keep pores, freckles and stubble locked to the moving surface.
 float x=abs(guide.x),y=guide.y,z=guide.z;
 float footprint=length(fwidth(guide.xyz));
 float close=1.-smoothstep(.07,.15,footprint);
 // Cancel broad photographic shadows along the cheeks before applying
 // scene lighting. Keep the contrast of individual freckles and pores.
 float side=smoothstep(2.7,4.1,x)*smoothstep(-5.8,-2.9,y)*(1.-smoothstep(1.4,2.9,y));
 float jaw=smoothstep(3.48,5.25,-y+.36*max(x-2.,0.));
 vec3 fill=skinTone;
 if(close>0. && (side+jaw)>0. && z>3.){
   float stubble=step(.3,beard)*step(y,-1.5);
   float coverage=max(side,jaw)*smoothstep(3.,6.5,z)*close;
   float level=clamp(log2(footprint*28.),0.,3.4);
   vec3 detail=wrappedDetail(stubble,level);
   // Taper to zero where the two source regions meet.
   float strength=mix(.72,.56,step(.3,beard))+.46*stubble*jaw;
   strength*=mix(1.,smoothstep(0.,1.35,abs(y+1.5)),step(.3,beard));
   fill*=mix(vec3(1.),detail,coverage*strength);
   vec3 broad=textureLod(map,vMapUv,4.).rgb;
   vec3 lift=clamp((skinTone+.02)/(broad+.02),1.,1.85);
   pigment*=mix(vec3(1.),lift,.92*side*close);
 }
 vec3 tone=mix(fill,pigment,field.x);
 float pore=(grain(floor(guide.xyz*21.))-.5)*close;
 float speck=grain(floor(guide.xyz*6.2));
 float front=smoothstep(5.,8.,z);
 float lid=bell(vec2((x-3.17)*.68,(y-4.04)*4.4));
 float crease=bell(vec2((x-3.23)*.79,(y-4.46-.135*sin(2.34*x))*8.8));
 float cheek=bell(vec2((x-4.48)*.46,(y-.74)*.56));
 float flush=.22*cheek*front+.48*smoothstep(7.05,8.4,x);
 tone*=vec3(1.+.095*flush,1.-.19*flush,1.-.165*flush);
 tone*=1.-front*(.4*lid+.24*crease+.13*bell(vec2((x-3.1)*.74,(y-2.8)*4.)));
 tone*=1.+.12*pore+.09*close*(speck-.5)-step(.988,speck)*.21*cheek*close;
 float stub=max(guide.w,.78*jaw*smoothstep(6.,9.,z))*beard*(1.-.47*field.x);
 tone=mix(tone,hairTone*.75,stub*(.44+.31*pore+.16*speck));
 tone=mix(tone,hairTone,.42*field.w);
 float arc=4.045-.27*(x-3.17)*(x-3.17);
 float edge=bell(vec2((x-3.14)*.65,(y-arc)*8.7))*smoothstep(8.,9.,z);
 tone*=field.y*(1.-.75*edge);
 return mix(tone,hairTone*(.37+.18*pore),smoothstep(.06,.98,hairline()));
}
`
// Add relative targets alongside the blink, keeping the standard expression
// shader within the WebGL vertex attribute budget. Recalculate the lighting
// of the lips and cheeks once on this fitted head.
function lipTargets(geo: T.BufferGeometry, data: Models, fit: ReturnType<typeof dimensions>, closed: boolean) {
  const { sx, sy, sz } = fit
  const rest = geo.getAttribute('position')
  const normal = geo.getAttribute('normal')
  const lips = new Float32Array(rest.array.length)
  const cheeks = new Float32Array(lips.length)
  for (let i = 0; i < data.skinCount; i++) {
    const j = 3 * i
    lips[j] = data.pucker[j] * 10 * sx
    lips[j + 1] = closed ? 0 : data.pucker[j + 1] * 10 * sy
    lips[j + 2] = data.pucker[j + 2] * 10 * sz
    // Draw in the soft area below each cheekbone, clear of the jaw and lips.
    const x = rest.getX(i), y = rest.getY(i), z = rest.getZ(i)
    const hollow = Math.exp(-(((Math.abs(x) - .054) / .018) ** 2 +
      ((y + .042) / .023) ** 2 + ((z - .063) / .027) ** 2))
    cheeks[j] = -.0032 * Math.sign(x) * hollow
    cheeks[j + 2] = -.0016 * hollow
    // Close the sides of the funnel on the pull, leaving room for the
    // filter at the centre. The exhale uses the unmodified pucker.
    const seal = smooth(.081, .095, z) * smooth(.022, .006, Math.abs(y + .057)) *
      smooth(.029, .012, Math.abs(x))
    cheeks[j + 1] = -lips[j + 1] * seal * mix(.28, .9, smooth(.004, .012, Math.abs(x)))
  }
  geo.morphAttributes.normal = [new T.BufferAttribute(new Float32Array(lips.length), 3)]
  for (const delta of [lips, cheeks]) {
    const displaced = Float32Array.from(delta, (v, i) => rest.array[i] + v)
    geo.setAttribute('position', new T.BufferAttribute(displaced, 3))
    geo.deleteAttribute('normal')
    geo.computeVertexNormals()
    const bent = geo.getAttribute('normal')
    const change = Float32Array.from(bent.array, (v, i) => v - normal.array[i])
    geo.morphAttributes.position.push(new T.BufferAttribute(delta, 3))
    geo.morphAttributes.normal.push(new T.BufferAttribute(change, 3))
  }
  geo.setAttribute('position', rest)
  geo.setAttribute('normal', normal)
}

export function portrait(p: Person, atlas: Atlas) {
  const { data, sheets, tones } = atlas
  let cell = p.face, index = 0
  while (cell >= sheets[index].columns * sheets[index].rows) {
    cell -= sheets[index].columns * sheets[index].rows
    index++
  }
  const { map, columns, rows } = sheets[index]
  const col = cell % columns, row = Math.floor(cell / columns)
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
  const youth = p.age === 4 ? 1 : p.age ? .66 : 0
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
    // A shorter lower face and fuller cheeks leave more room above
    // the eyes. Move the eyeballs with their lids and ease into the scalp.
    const midface = youth * smooth(2, 7, z) * smooth(-6.6, .2, y) * smooth(9, 4, y)
    positions[i * 3] = shape[b] * sx * (1 + jawWidth * jaw - 0.36 * taper + .047 * midface)
    positions[i * 3 + 1] = shape[b + 1] * sy + cy + (.005 + .017 * youth) * taper - .009 * midface
      + .003 * youth * smooth(-3, -6, y)
    positions[i * 3 + 2] =
      (shape[b + 2] * sz + cz) * (1 - 0.59 * taper) -
      (.017 + .009 * youth) * taper +
      (nose - .006 * youth) * ridge +
      (cheek + .003 * youth) * cheekbone -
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
    // Fade the full portrait before the photographed hairline. The
    // cropped sheets already have skin extending to the tile boundary.
    const skin = p.age ? smooth(8.3, 5.7, y + .105 * u * u) * smooth(-6.6, -4.3, y) : rows === 1 ? smooth(8.3, 5.7, y + .105 * u * u) * smooth(-7.8, -5.6, y) : 1
    const atlasWeight = fade * smooth(0.8, 1.21, lid) * 0.9 * skin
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
    const shadow = 1 - 0.19 * smooth(-5, -7.7, y) * smooth(9.5, 5, z)
    chart.set([x, y, z, template[a + 6] / 1000], 4 * i)
    const scalp = (template[a + 4] / 1000) * smooth(-5.2, -3.7, y)
    const brow = template[a + 5] / 1000
    field.set([atlasWeight, cavity * shadow, scalp, brow * (1 - 0.18 * fade)], 4 * i)
    uv.set(
      [(col + clamp(h, 0.005, 0.995)) / columns, (row + clamp(v, 0.005, 0.995)) / rows],
      2 * i,
    )
  }
  if (rows === 1) {
    // Unmapped vertices have zero weight, but their UVs still interpolate
    // across the last triangle. Extend adjacent skin instead of sampling
    // the corner of the backdrop on the way to zero.
    for (let i = 0; i < triangles.length; i += 3) {
      for (let j = 0; j < 3; j++) {
        const a = triangles[i + j], b = triangles[i + (j + 1) % 3]
        if (a < skinCount && b < skinCount && shape[5 * a + 3] < 0 && shape[5 * b + 3] >= 0) {
          uv[2 * a] = uv[2 * b]
          uv[2 * a + 1] = uv[2 * b + 1]
        }
      }
    }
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
  if (p.smoker || p.couple) lipTargets(geo, data, fit, p.couple)
  const aim = new T.Vector3()
  const expression = new T.Vector4(0, 0, 0, 0)
  const jawBias = new T.Vector2()
  const [iris, beard, hood] = features[p.face]
  const mat = new T.MeshStandardMaterial({ map, roughness: 0.68 })
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      beard: { value: beard },
      tile: { value: new T.Vector4(col / columns, row / rows, 1 / columns, 1 / rows) },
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
        `float coverage = smoothstep(.18, .96, hairline());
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
    if (p.couple) {
      const { kiss, eyes } = embrace(t)
      mesh.morphTargetInfluences![0] = Math.max(mesh.morphTargetInfluences![0], eyes)
      mesh.morphTargetInfluences![1] = smooth(.16, .87, kiss)
    } else if (p.smoker) {
      mesh.morphTargetInfluences![1] = a.smoke?.pucker ?? 0
      mesh.morphTargetInfluences![2] = a.smoke?.inhale ?? 0
    }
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
