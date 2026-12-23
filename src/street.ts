import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { seededRandom, noise, clamp } from './identity'
import { canopy, pavementDetail } from './streetDetail'
import { pi } from './walk'

// One repeat of worn paint, with grain at three scales.
function pavement(crossing: boolean) {
  const canvas = document.createElement('canvas')
  const w = (canvas.width = 256),
    h = (canvas.height = 1024)
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(w, h),
    pixels = image.data
  const rng = seededRandom(487)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const grit = (rng() + rng() + rng() - 1.5) * 33
      const patch = noise(x * 0.08, Math.floor(y / 6)) * 0.44 + noise(y * 0.11, Math.floor(x / 5)) * 0.56
      const edge = Math.abs(x - w / 2) < w * 0.275 + patch * 6 + rng() * 2 && Math.min(y, h - y) > rng() * 4
      const paint = crossing && edge ? clamp(0.97 + patch * 0.3 + grit * 0.016 - rng() ** 9 * 0.38) : 0
      const c = 83 + grit * 0.86 + 8 * patch + paint * 125
      pixels[i] = c + paint * 14
      pixels[i + 1] = c + paint * 10
      pixels[i + 2] = c + 5
      pixels[i + 3] = 255
    }
  ctx.putImageData(image, 0, 0)
  const map = new T.CanvasTexture(canvas)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  map.repeat.set(9, crossing ? 1 : 3)
  return map
}

export function street(scene: T.Scene) {
  scene.background = new T.Color(0xffefd9)
  const fog = new T.FogExp2(0xffe6cf, 0.021)
  scene.fog = fog
  const light = new T.DirectionalLight(0xffe2c0, 2.78)
  light.position.set(5.6, 14, 6.825)
  light.castShadow = true
  Object.assign(light.shadow.camera, { left: -12, right: 12, bottom: -11, top: 11, near: 0.1, far: 35 })
  light.shadow.mapSize.set(2048, 2048)
  light.shadow.normalBias = 0.009
  light.shadow.bias = -0.00018
  light.shadow.radius = 2
  const sky = new T.HemisphereLight(0xfff6ee, 0xb8adab, 1.48)
  scene.add(light, sky)
  const fill = new T.DirectionalLight(0xd1e3ff, 0.68)
  fill.position.set(-4, 4, -3)
  scene.add(fill)
  const rng = seededRandom(306)
  const staticParts: T.BufferGeometry[] = []
  const props: T.BufferGeometry[] = []
  const crowns: T.BufferGeometry[] = []
  const centers: T.Vector4[] = []
  const paving = pavementDetail()
  function add(geo: T.BufferGeometry, x: number, y: number, z: number, c: string, angle = 0, parts = y > 0.13 ? props : staticParts) {
    const color = new T.Color(c)
    const rgb = new Float32Array(geo.getAttribute('position').count * 3)
    for (let i = 0; i < rgb.length; i += 3) color.toArray(rgb, i)
    geo.setAttribute('color', new T.BufferAttribute(rgb, 3))
    geo.rotateY(angle).translate(x, y, z)
    parts.push(geo)
  }
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, c: string, angle = 0) =>
    add(new T.BoxGeometry(w, h, d), x, y, z, c, angle)
  const asphalt = pavement(false)
  const paint = pavement(true)
  function ground(z: number, h: number, crossing: boolean) {
    const map = crossing ? paint : asphalt
    const mesh = new T.Mesh(new T.PlaneGeometry(7, h), new T.MeshStandardMaterial({ map, roughness: 0.95 }))
    paving.apply(mesh.material)
    mesh.rotation.x = -pi / 2
    mesh.position.z = z
    mesh.receiveShadow = true
    scene.add(mesh)
  }
  ground(0, 6.2, true)
  // Widen the corner plazas and continue the street between the shops.
  // Each bay owns a disjoint interval of wall, including its awning.
  box(-8.2, 0.192, -8.61, 1.57, 0.384, 0.64, '#695949')
  box(-8.2, 0.404, -8.58, 1.65, 0.042, 0.69, '#baac9a')
  const facade = new T.TextureLoader().load('/cafe.jpg')
  facade.colorSpace = T.SRGBColorSpace
  facade.anisotropy = 8
  const wall = new T.MeshLambertMaterial({ map: facade, color: 0xc0c9db })
  function bay(x: number, z: number, angle: number, width: number, color: string) {
    // Extend below the paving and its backing. A subpixel gap at the
    // wall foot otherwise exposes the sky to jittered portrait samples.
    const overlap = 0.025
    const panel = new T.PlaneGeometry(width, 11.2 + overlap)
    const uv = panel.attributes.uv
    for (let i = 0; i < uv.count; i++) {
      uv.setX(i, 0.5 + (uv.getX(i) - 0.5) * width / 11.2)
      if (uv.getY(i) === 0) uv.setY(i, -overlap / 11.2)
    }
    const shop = new T.Mesh(panel, wall)
    shop.rotation.y = angle
    shop.position.set(x, 5.6 - overlap / 2, z)
    shop.receiveShadow = true
    scene.add(shop)
    const dx = Math.sin(angle), dz = Math.cos(angle)
    const span = width - 0.84
    const awning = new T.BoxGeometry(span, 0.095, 1.43).rotateX(0.41)
    add(awning, x + dx * 0.58, 3.45, z + dz * 0.58, color, angle)
    box(x + dx * 1.24, 3.08, z + dz * 1.24, span, 0.24, 0.054, color, angle)
    box(x + dx * 1.27, 3, z + dz * 1.27, span, 0.021, 0.012, '#ccbb9a', angle)
    for (const side of [-1, 1]) {
      const end = side * (width / 2 - 0.112)
      box(x + end * dz, 5.6, z - end * dx, 0.22, 11.2, 0.28, '#a59580', angle)
    }
  }
  for (const sign of [-1, 1]) {
    ground(sign * 3.65, 1.1, false)
    ground(sign * 5.3, 2.2, true)
    ground(sign * 21.2, 29.6, false)
    box(0, 0.002, sign * 6.98, 6.88, 0.002, 0.13, '#ded4bf')
    for (let i = 0; i < 72; i++) {
      const z = i - 35.5
      for (let k = 0; k < (Math.abs(z) < 9 ? 8 : 4); k++) {
        const shade = ['#b5ac9e', '#b7afa4', '#c0b7aa'][Math.floor(rng() * 3)]
        box(sign * (4 + k), -0.065, z, 0.998, 0.129, 0.996, shade)
      }
      if (Math.abs(z) > 7)
        box(sign * 3.56, 0.022, z, 0.12, 0.05, 0.992, '#d1c5b2')
    }
    const along = (-sign * pi) / 2
    // Carry the sightline to the opposite side of the next intersection.
    for (const i of [-1, 0, 1]) {
      bay(i * 11, sign * 36, sign === 1 ? pi : 0, 11, i ? '#45444c' : '#734332')
      const h = i === 0 ? 22 : 16
      box(i * 11, h / 2, sign * 39.1, 10.95, h, 6, '#967567')
      for (let y = 12.6; y < h; y += 2.8) {
        for (let j = -2; j <= 2; j++)
          box(i * 11 + j * 2, y, sign * 36.04, 1.05, 1.68, 0.16, '#46454a')
      }
    }
    for (let i = 0; i < 6; i++)
      box(0, 0.002, sign * (9.5 + i * 4.5), 0.093, 0.002, 2.1, '#ead6a4')
    for (const side of [-1, 1]) {
      const green = sign === 1 ? '#435149' : '#344342'
      bay(sign * 11.5, side * 4.5, along, 9, side === sign ? green : '#774037')
      // Leave a continuous walking lane behind the trees, including
      // shoulder room on a pass at the corner columns.
      bay(sign * 9.5, side * 9, side === 1 ? pi : 0, 4, '#4c5867')
      for (const [j, color] of [green, '#79583b', '#423b3c'].entries()) {
        bay(sign * 7.5, side * (13.5 + 9 * j), along, 9, color)
      }
      const metal = '#28282a'
      const post = (x: number, z: number, y: number, h: number, r: number, b = r, c = metal) =>
        add(new T.CylinderGeometry(r, b, h, 12), x, y, z, c)
      const lx = sign * 3.92,
        lz = side * 3.72
      post(lx, lz, 1.89, 3.78, 0.045, 0.069)
      post(lx, lz, 0.26, 0.52, 0.091, 0.119)
      post(lx, lz, 0.54, 0.08, 0.107)
      post(lx, lz, 3.8, 0.09, 0.174)
      post(lx, lz, 4.015, 0.37, 0.206, 0.143, '#ffe4b2')
      post(lx, lz, 4.31, 0.22, 0.04, 0.266)
      post(lx, lz, 4.47, 0.13, 0.024, 0.055)
      box(lx - sign * 0.15, 2.65, lz, 0.24, 0.52, 0.26, metal)
      for (const n of [0, 1]) {
        add(new T.SphereGeometry(0.073, 12, 8), lx - sign * 0.26, 2.76 - 0.22 * n, lz, n ? '#49df9b' : '#421e17')
      }
      for (let i = 0; i < 5; i++) post(lx, side * (7.5 + i * 1.45), 0.37, 0.74, 0.039, 0.054)
      // Short branching street trees. Clustered leaf geometry casts broken shadows.
      for (const [tx, tz] of [
        [sign * 4.75, side * 7.32],
        [sign * 10.25, side * 3.45],
        [sign * 4.6, side * 12.8],
        [sign * 4.6, side * 20.8],
        [sign * 4.6, side * 29.4],
      ]) {
        const bark = '#594432'
        post(tx, tz, 1.65, 3.3, 0.1, 0.161, bark)
        for (let j = 0; j < 6; j++) {
          const a = (j * pi) / 3 + 0.4 * rng()
          const branch = new T.CylinderGeometry(0.045, 0.098, 2.4, 8).rotateZ(-0.73)
          add(branch, tx + 0.79 * Math.cos(a), 3.41, tz - 0.79 * Math.sin(a), bark, a)
        }
        for (let j = 0; j < (Math.abs(tz) > 10 ? 68 : 145); j++) {
          const a = 2 * pi * rng(),
            r = 2.1 * Math.sqrt(rng())
          const x = tx + r * Math.sin(a),
            z = tz + r * Math.cos(a),
            y = 4.85 + 1.53 * rng() - 0.53 * r
          const leaf = ['#78823e', '#556531', '#798641', '#394c2b', '#9e9b40'][Math.floor(rng() * 5)]
          const radius = 0.22 + 0.28 * rng()
          const g = new T.SphereGeometry(radius, 6, 4)
          const pos = g.getAttribute('position')
          for (let k = 0; k < pos.count; k++) {
            const scale = 0.75 + 0.59 * rng()
            pos.setXYZ(k, pos.getX(k) * scale, pos.getY(k) * scale, pos.getZ(k) * scale)
          }
          g.computeVertexNormals()
          add(g, x, y, z, leaf, 0, crowns)
          centers.push(new T.Vector4(x, y, z, radius))
        }
      }
    }
  }
  // Close subpixel gaps between the slabs. Otherwise a jittered ray can
  // sample the sky through the sidewalk and scatter it into the lens blur.
  const bedding = new T.Mesh(new T.PlaneGeometry(23, 18), new T.MeshBasicMaterial({ color: 0x6c6559 }))
  bedding.rotation.x = -pi / 2
  bedding.position.y = -.012
  scene.add(bedding)
  const clip = new T.Plane()
  const leaves = canopy(centers, clip)
  scene.add(leaves)
  const crownGeometry = mergeGeometries(crowns)
  const core = crownGeometry.attributes.position.clone()
  let vertex = 0
  crowns.forEach((g, i) => {
    const p = centers[i]
    for (let j = 0; j < g.attributes.position.count; j++) core.setXYZ(vertex++, p.x, p.y, p.z)
  })
  crownGeometry.morphAttributes.position = [core]
  const crown = new T.Mesh(crownGeometry, new T.MeshLambertMaterial({ vertexColors: true, clippingPlanes: [clip] }))
  crown.receiveShadow = crown.castShadow = true
  scene.add(crown)
  for (const parts of [staticParts, props]) {
    const city = new T.Mesh(
      mergeGeometries(parts),
      new T.MeshLambertMaterial({
        vertexColors: true,
        clippingPlanes: parts === props ? [clip] : [],
      }),
    )
    if (parts === staticParts) paving.apply(city.material)
    city.receiveShadow = city.castShadow = true
    scene.add(city)
  }
  // Blend the lighting before rendering so the grade retains skin tones
  // and highlights. Street units are metres, including the fog falloff.
  function daylight(amount: number) {
    paving.weathering.value = amount
    crown.morphTargetInfluences![0] = amount
    crown.visible = amount < 1
    bedding.visible = leaves.visible = amount > 0
    const plane = leaves.geometry.attributes.position
    const uv = leaves.geometry.attributes.uv
    for (let i = 0; i < plane.count; i++) {
      plane.setXY(i, (uv.getX(i) - .5) * amount, (uv.getY(i) - .5) * amount)
    }
    plane.needsUpdate = true
    light.color.setHex(0xffe2c0).lerp(new T.Color(0xffeed6), amount)
    light.intensity = 2.78 + .49 * amount
    sky.color.setHex(0xfff6ee).lerp(new T.Color(0xc1ddff), amount)
    sky.groundColor.setHex(0xb8adab).lerp(new T.Color(0xdcc6b4), amount)
    fill.color.setHex(0xd1e3ff).lerp(new T.Color(0xa4caff), amount)
    fog.color.setHex(0xffe6cf).lerp(new T.Color(0xc7daf2), amount)
    fog.density = .021 - .011 * amount
  }
  return { propClip: clip, daylight, shadowLight: light.position }
}

// Soft contact immediately under the shoe even in the shade.
export function contactMap() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(15,9,12,0.93)')
  g.addColorStop(0.48, 'rgba(15,9,12,0.5)')
  g.addColorStop(1, 'rgba(15,9,12,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  return new T.CanvasTexture(canvas)
}
