// Run with Node 22 and the existing Humans 2 studio installed next door.
// Only the fitted surface, expression deltas and guide paths ship with the crowd.
import { createServer } from 'vite'
import { mkdtemp, rm, writeFile, copyFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(process.argv[2] || join(homedir(), 'dev/humans2'))
const out = fileURLToPath(new URL('../public/', import.meta.url))
const { chromium } = await import(pathToFileURL(join(root, 'node_modules/playwright/index.mjs')))
const { default: simplify } = await import(
  pathToFileURL(join(root, 'node_modules/meshoptimizer/meshopt_simplifier.js'))
)
const cacheDir = await mkdtemp(join(tmpdir(), 'stride-studio-'))
const server = await createServer({
  root,
  configFile: false,
  logLevel: 'error',
  cacheDir,
  server: { host: '127.0.0.1', hmr: false, port: 5184 },
})
const browser = await chromium.launch({ channel: 'chromium' })
try {
  await server.listen()
  const page = await browser.newPage()
  await page.route('**/fit', (r) => r.fulfill({ contentType: 'text/html', body: '<html></html>' }))
  await page.route('**/sheet.jpg', (r) => r.fulfill({ path: join(out, 'faces.jpg') }))
  await page.route('**/sheet2.jpg', (r) => r.fulfill({ path: join(out, 'faces2.jpg') }))
  await page.route('**/kai.jpg', (r) => r.fulfill({ path: join(out, 'kai.jpg') }))
  await page.route('**/arthur.jpg', (r) => r.fulfill({ path: join(out, 'arthur.jpg') }))
  await page.route('**/audience.jpg', (r) => r.fulfill({ path: join(out, 'audience.jpg') }))
  await page.goto(server.resolvedUrls.local[0] + 'fit')
  await page.addScriptTag({ path: join(root, 'node_modules/delaunator/delaunator.min.js') })
  const encoded = await page.evaluate(bake)
  const base = Buffer.from(encoded.heads, 'base64')
  // Simplify the common topology once. Each fit can still use its own
  // positions, normal field, UVs and eyelid morph at every distance.
  await simplify.ready
  const [vertices, count] = new Uint32Array(base.buffer, base.byteOffset, 2)
  const indices = Uint32Array.from(new Uint16Array(base.buffer, base.byteOffset + 20, count))
  const template = new Int16Array(base.buffer, base.byteOffset + 20 + count * 2, vertices * 10)
  const xyz = Float32Array.from(
    { length: 3 * vertices },
    (_, i) => template[Math.floor(i / 3) * 10 + (i % 3)],
  )
  const levels = [5800, 2200, 800].map((target) => {
    const [result] = simplify.simplify(indices, xyz, 3, target * 3, 0.02)
    return Buffer.from(Uint16Array.from(result).buffer)
  })
  const sizes = Uint32Array.from(levels, (level) => level.length / 2)
  const bytes = Buffer.concat([
    base,
    Buffer.alloc(base.length % 4), // align the Uint32 level counts after 16-bit fits
    Buffer.from(sizes.buffer),
    ...levels,
    Buffer.from(encoded.muscles, 'base64'),
  ])
  await writeFile(join(out, 'heads.bin'), bytes)
  for (const notice of ['ICT-LICENSE.txt', 'HAIR-SHADER-LICENSE.txt'])
    await copyFile(join(root, 'public', notice), join(out, notice))
  console.log(
    'heads.bin',
    bytes.length,
    'bytes',
    Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, 5)),
  )
} finally {
  await browser.close()
  await server.close()
  await rm(cacheDir, { recursive: true, force: true })
}

async function bake() {
  const [
    { loadBasis, sample, edit },
    { detect },
    { fitPhoto },
    { makeGroom },
    { follicles, shapeGuides, count, segments },
    { haircut },
  ] = await Promise.all(
    ['surface', 'detect', 'photoFit', 'groom', 'hair/guides', 'hair/presets'].map(
      (n) => import('/src/' + n + '.ts'),
    ),
  )
  const b = await loadBasis()
  const { skin, ao, left, right } = b.arrays
  const template = b.subdivide(b.base)
  const { fields } = makeGroom(template, skin)
  const xyz = (v, i) => Array.from(v.subarray(3 * i, 3 * i + 3))
  const fixed = (x) => Math.round(x * 1000)

  // Undo the one level of subdivision for crowd rendering. Each group of
  // eight triangles starts with the four original corners on alternating rows.
  const tris = []
  for (let j = 0; j < skin.length; j += 24) {
    const q = [skin[j], skin[j + 6], skin[j + 12], skin[j + 18]]
    if (skin[j + 2] !== skin[j + 22]) throw Error('Unexpected ICT topology')
    if (q.every((i) => template[i * 3 + 1] < -8.6 || ao[i] < 0.015)) continue
    tris.push(q[0], q[1], q[2], q[2], q[3], q[0])
  }
  const ids = [...new Set(tris)]
  const skinCount = ids.length
  ids.push(...new Set([...left, ...right]))
  const index = new Map(ids.map((id, i) => [id, i]))
  const triangles = new Uint16Array([...tris, ...left, ...right].map((i) => index.get(i)))
  const steps = segments / 2 + 1
  const blocks = [new Uint32Array([ids.length, triangles.length, skinCount, count, steps]), triangles]
  const both = (name, w) => ({ [name + '_L']: w, [name + '_R']: w })
  const delta = new Float32Array(b.base.length)
  b.pose(delta, both('eyeBlink', 1), delta)
  const blink = b.subdivide(delta)
  const common = []
  for (const [k, i] of ids.entries()) {
    if (k >= skinCount) common.push(...xyz(b.base, i), 1, 0, 0, 0, 0, 0, 0)
    else
      common.push(
        ...xyz(template, i),
        ao[i],
        fields[i * 3],
        fields[i * 3 + 1],
        fields[i * 3 + 2],
        ...xyz(blink, i),
      )
  }
  blocks.push(Int16Array.from(common, fixed))

  const roots = follicles(template, skin, fields, 71435)
  const image = new Image()
  image.src = '/sheet.jpg'
  await image.decode()
  const c = document.createElement('canvas')
  c.width = c.height = 720
  const ctx = c.getContext('2d', { willReadFrequently: true })
  const kai = await (await fetch('/heads/kai.json')).json()
  for (let f = 0; f < 16; f++) {
    const runner = f === 12
    const single = f === 12 || f === 13
    if (f === 14) {
      image.src = '/audience.jpg'
      await image.decode()
    }
    if (single) {
      image.src = runner ? '/kai.jpg' : '/arthur.jpg'
      await image.decode()
    }
    if (f === 8) {
      image.src = '/sheet2.jpg'
      await image.decode()
    }
    const columns = single ? 1 : f < 8 ? 4 : 2
    const w = image.width / columns, h = image.height / (f >= 12 ? 1 : 2)
    const cell = f >= 14 ? f - 14 : single ? 0 : f % 8
    // The original atlas crops each face very closely. Padding gives the
    // detector room for the forehead and jaw. Store UVs in the unpadded cell.
    ctx.fillStyle = '#94807a'
    ctx.fillRect(0, 0, 720, 720)
    ctx.drawImage(image, (cell % columns) * w, Math.floor(cell / columns) * h, w, h, 140, 140, 440, 440)
    const pts = await detect(c)
    const { coeff, values, template: control, observed } = fitPhoto(b, pts)
    // The tightly cropped atlas has no jaw outline. Apply the studio's
    // shape controls to the parts that the landmarks cannot constrain.
    const controls = [
      [44, 47, 57, 62, 44, 47, 30],
      [65, 51, 64, 62, 53, 45, 35],
      [66, 59, 50, 46, 59, 53, 37],
      [37, 41, 62, 60, 43, 42, 26],
      [56, 42, 62, 62, 45, 47, 32],
      [61, 48, 47, 44, 62, 58, 62],
      [54, 52, 59, 47, 48, 45, 29],
      [41, 54, 55, 53, 43, 53, 30],
      [51, 48, 66, 65, 54, 43, 58],
      [72, 57, 48, 42, 60, 57, 65],
      [58, 55, 51, 51, 56, 64, 31],
      [39, 46, 57, 51, 44, 49, 36],
      null, // Kai uses his saved studio recipe.
      [62, 56, 42, 41, 64, 62, 82],
      [37, 32, 70, 52, 32, 33, 9],
      [44, 27, 78, 49, 28, 28, 4],
    ][f]
    // Reuse Kai's actual studio fit. Detection here supplies the UVs only.
    const shape = runner ? kai.values : { ...values, ...Object.fromEntries(
      ['jaw', 'chin', 'cheeks', 'lips', 'nose', 'bridge', 'age'].map((name, i) => [name, controls[i]]),
    ) }
    const rest = edit(b.base, sample(b.base, b.modes, runner ? kai.coeff : coeff), shape)
    const open = rest.slice()
    b.pose(
      rest,
      {
        ...both('mouthSmile', [0.13, 0.07, 0.02, 0.09, 0.16, 0.035, 0.06, 0.1, 0.12, 0.04, 0.065, 0.11, 0.035, 0.07, 0.12, 0.08][f]),
        ...both('eyeSquint', 0.15),
        ...both('eyeBlink', 0.11 + (shape.hood - 45) * 0.003),
      },
      open,
    )
    const face = b.subdivide(open)
    for (let i = 17; i <= 26; i++) control[i][1] -= 0.56
    for (const [i, x, y] of [
      [103, -5.6, 8.25],
      [67, -3, 9.55],
      [10, 0, 10.1],
      [297, 3, 9.55],
      [332, 5.6, 8.25],
      [54, -6.7, 6.3],
      [284, 6.7, 6.3],
    ]) {
      control.push([x, y])
      observed.push(pts[i])
    }
    const tri = Delaunator.from(control).triangles
    function uv(x, y) {
      for (let j = 0; j < tri.length; j += 3) {
        const a = tri[j],
          d = tri[j + 1],
          e = tri[j + 2]
        const [x0, y0] = control[a],
          [x1, y1] = control[d],
          [x2, y2] = control[e]
        const det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        const u = ((x - x0) * (y2 - y0) - (x2 - x0) * (y - y0)) / det
        const v = ((x1 - x0) * (y - y0) - (x - x0) * (y1 - y0)) / det
        if (u >= -1e-5 && v >= -1e-5 && u + v <= 1.00001)
          return [0, 1].map((k) =>
            Math.round(
              (10000 * ((1 - u - v) * observed[a][k] + u * observed[d][k] + v * observed[e][k] - 140)) / 440,
            ),
          )
      }
      return [-10000, -10000]
    }
    const fit = []
    for (const [k, i] of ids.entries()) {
      const chart =
        k < skinCount && template[3 * i + 2] > 4 ? uv(template[i * 3], template[i * 3 + 1]) : [-10000, -10000]
      fit.push(...xyz(k < skinCount ? face : rest, i).map(fixed), ...chart)
    }
    // Save the fitted roots, so every style attaches to this person's scalp.
    for (const r of roots) for (let j = 0; j < 3; j++) fit.push(fixed(r.read(face, j)))
    const lm = b.meta.landmarks
    fit.push(fixed(face[lm[8] * 3 + 1]), fixed(face[lm[14] * 3] - face[lm[2] * 3]))
    blocks.push(new Int16Array(fit))
  }
  // Sweep, waves, coils, bob and long all use the same follicle addresses.
  for (const name of ['Sweep', 'Waves', 'Coils', 'Bob', 'Long']) {
    const curves = new Float32Array((segments + 1) * count * 4)
    const h = haircut(name)
    if (name === 'Long') h.length = 28
    shapeGuides(roots, template, { haircut: h }, curves)
    const tracks = []
    for (let i = 0; i < count; i++)
      for (let j = 0; j <= segments; j += 2) {
        const offset = (j * count + i) * 4
        tracks.push(...curves.subarray(offset, offset + 3))
      }
    blocks.push(Int16Array.from(tracks, fixed))
  }
  // Group the paired actions used in Humans 2's faceRig into independent
  // regions. Sample the same vertices as the fitted skin, never the eyeballs.
  function muscle(pairs, center = {}, refine) {
    const actions = { ...center }
    for (const [key, value] of Object.entries(pairs)) Object.assign(actions, both(key, value))
    for (const key of Object.keys(actions)) if (!b.arrays[key]) throw Error('Unknown action ' + key)
    delta.fill(0)
    b.pose(delta, actions, delta)
    const movement = b.subdivide(delta)
    // Template units are cm. Store signed offsets in tenths of a millimeter.
    const packed = new Int8Array(ids.length * 3)
    for (let k = 0; k < skinCount; k++) {
      const i = 3 * ids[k]
      if (refine && template[i + 2] > 0) refine(movement, i, template[i], template[i + 1], template[i + 2])
      for (let axis = 0; axis < 3; axis++) {
        const value = Math.round(100 * movement[i + axis])
        if (Math.abs(value) > 127) throw Error('Expression outside packed range ' + value)
        packed[3 * k + axis] = value
      }
    }
    return packed
  }
  // The studio frown compresses the whole lip and lowers the entire
  // eyebrow. Localize the extra pull at the corners and the inner brows.
  // Coordinates are in cm on the common neutral surface.
  const falloff = (x, y, z) => Math.exp(-(x * x + y * y + z * z))
  function corners(delta, i, x, y, z) {
    delta[i + 1] -= 0.4 * falloff((Math.abs(x) - 2.62) / 1.28, (y + 3.31) / 1.56, (z - 10.4) / 2)
  }
  function furrow(delta, i, x, y, z) {
    const inner = falloff((Math.abs(x) - 1.62) / 1.5, (y - 5.34) / 1.05, (z - 10.55) / 2)
    delta[i] -= 0.1 * Math.tanh(x) * inner
    delta[i + 1] -= 0.38 * inner
  }
  const muscles = [
    muscle({ mouthSmile: 0.95, cheekSquint: 0.44, mouthDimple: 0.23, eyeSquint: 0.16 }),
    muscle({ mouthPress: 0.56, mouthFrown: 0.94 }, { mouthRollLower: 0.09 }, corners),
    muscle({ browInnerUp: 0.64, browOuterUp: 0.86, eyeWide: 0.32 }),
    muscle({ browDown: 0.85, eyeSquint: 0.56, cheekSquint: 0.12 }, {}, furrow),
    muscle({}, { jawOpen: 0.32, mouthClose: 0.18, mouthFunnel: 0.16 }),
    // Full Pucker slider in Humans 2 (src/faceRig.ts).
    muscle({}, { mouthFunnel: 0.47, mouthPucker: 0.65 }),
  ]
  function encode(fields) {
    let raw = ''
    for (const block of fields) {
      const bytes = new Uint8Array(block.buffer)
      for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
    }
    return btoa(raw)
  }
  return { heads: encode(blocks), muscles: encode(muscles) }
}
