import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { seededRandom, noise, clamp } from './identity'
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
  scene.fog = new T.FogExp2(0xffe6cf, 0.021)
  const light = new T.DirectionalLight(0xffe2c0, 2.78)
  light.position.set(3.2, 8, 3.9)
  light.castShadow = true
  Object.assign(light.shadow.camera, { left: -9, right: 9, bottom: -8, top: 8, near: 0.1, far: 28 })
  light.shadow.mapSize.set(2048, 2048)
  light.shadow.normalBias = 0.009
  light.shadow.bias = -0.00018
  light.shadow.radius = 2
  scene.add(light, new T.HemisphereLight(0xfff6ee, 0xb8adab, 1.48))
  const fill = new T.DirectionalLight(0xd1e3ff, 0.68)
  fill.position.set(-4, 4, -3)
  scene.add(fill)
  const rng = seededRandom(306)
  const staticParts: T.BufferGeometry[] = []
  const props: T.BufferGeometry[] = []
  function add(geo: T.BufferGeometry, x: number, y: number, z: number, c: string, angle = 0) {
    const color = new T.Color(c)
    const rgb = new Float32Array(geo.getAttribute('position').count * 3)
    for (let i = 0; i < rgb.length; i += 3) color.toArray(rgb, i)
    geo.setAttribute('color', new T.BufferAttribute(rgb, 3))
    geo.rotateY(angle).translate(x, y, z)
    ;(y > 0.13 ? props : staticParts).push(geo)
  }
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, c: string, angle = 0) =>
    add(new T.BoxGeometry(w, h, d), x, y, z, c, angle)
  function ground(z: number, h: number, crossing: boolean) {
    const map = pavement(crossing)
    const mesh = new T.Mesh(new T.PlaneGeometry(7, h), new T.MeshStandardMaterial({ map, roughness: 0.95 }))
    mesh.rotation.x = -pi / 2
    mesh.position.z = z
    mesh.receiveShadow = true
    scene.add(mesh)
  }
  ground(0, 6.2, true)
  // Shopfront ledge, just below the seated reader's pelvis.
  box(-4.88, 0.192, -7.76, 1.57, 0.384, 0.64, '#695949')
  box(-4.88, 0.404, -7.73, 1.65, 0.042, 0.69, '#baac9a')
  const facade = new T.TextureLoader().load('/cafe.jpg')
  facade.colorSpace = T.SRGBColorSpace
  facade.anisotropy = 4
  const wall = new T.MeshLambertMaterial({ map: facade, color: 0xc0c9db })
  for (const sign of [-1, 1]) {
    ground(sign * 11.1, 16, false)
    box(0, 0.002, sign * 3.68, 6.88, 0.002, 0.13, '#ded4bf')
    for (let i = 0; i < 36; i++) {
      for (let k = 0; k < 6; k++) {
        const z = i - 17.5
        const shade = ['#b5ac9e', '#b7afa4', '#c0b7aa'][Math.floor(rng() * 3)]
        box(sign * (4 + k), -0.065, z, 0.998, 0.129, 0.996, shade)
      }
      box(sign * 3.56, Math.abs(i - 17.5) < 3.1 ? -0.026 : 0.022, i - 17.5, 0.12, 0.05, 0.992, '#d1c5b2')
    }
    for (const side of [-1, 1]) {
      const a = side === 1 ? 0 : pi
      const z = -side * 8.15
      const x = sign * 8.12
      // Shops around the corner
      for (const [px, pz, angle] of [
        [sign * 6.05, z, a],
        [x, side * 2.1, (-sign * pi) / 2],
        [sign * 6.05, z * 2.1, a],
      ]) {
        const shop = new T.Mesh(new T.PlaneGeometry(12.1, 11.2), wall)
        shop.rotation.y = angle
        shop.position.set(px, 5.6, pz)
        shop.receiveShadow = true
        scene.add(shop)
        const awning = new T.BoxGeometry(9.8, 0.095, 1.43).rotateX(0.41)
        const c = sign === 1 ? '#435149' : '#344342'
        add(awning, px + Math.sin(angle) * 0.58, 3.45, pz + Math.cos(angle) * 0.58, c, angle)
        box(px + Math.sin(angle) * 1.24, 3.08, pz + Math.cos(angle) * 1.24, 9.81, 0.24, 0.054, c, angle)
      }
      const metal = '#28282a'
      const post = (x: number, z: number, y: number, h: number, r: number, b = r, c = metal) =>
        add(new T.CylinderGeometry(r, b, h, 12), x, y, z, c)
      const lx = sign * 3.92,
        lz = side * 3.43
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
      for (let i = 0; i < 5; i++) post(lx, lz + side * (1.1 + i * 1.45), 0.37, 0.74, 0.039, 0.054)
      // Short branching street trees. Clustered leaf geometry casts broken shadows.
      for (const [tx, tz] of [
        [sign * 4.92, side * 4.22],
        [sign * 2.58, side * 7.18],
        [sign * 4.8, side * 9.28],
      ]) {
        const bark = '#594432'
        post(tx, tz, 1.65, 3.3, 0.1, 0.161, bark)
        for (let j = 0; j < 6; j++) {
          const a = (j * pi) / 3 + 0.4 * rng()
          const branch = new T.CylinderGeometry(0.045, 0.098, 2.4, 8).rotateZ(-0.73)
          add(branch, tx + 0.79 * Math.cos(a), 3.41, tz - 0.79 * Math.sin(a), bark, a)
        }
        for (let j = 0; j < 145; j++) {
          const a = 2 * pi * rng(),
            r = 2.1 * Math.sqrt(rng())
          const x = tx + r * Math.sin(a),
            z = tz + r * Math.cos(a),
            y = 4.85 + 1.53 * rng() - 0.53 * r
          const leaf = ['#78823e', '#556531', '#798641', '#394c2b', '#9e9b40'][Math.floor(rng() * 5)]
          const g = new T.SphereGeometry(0.22 + 0.28 * rng(), 6, 4)
          const pos = g.getAttribute('position')
          for (let k = 0; k < pos.count; k++) {
            const scale = 0.75 + 0.59 * rng()
            pos.setXYZ(k, pos.getX(k) * scale, pos.getY(k) * scale, pos.getZ(k) * scale)
          }
          g.computeVertexNormals()
          add(g, x, y, z, leaf)
        }
      }
    }
  }
  const clip = new T.Plane()
  for (const parts of [staticParts, props]) {
    const city = new T.Mesh(
      mergeGeometries(parts),
      new T.MeshLambertMaterial({
        vertexColors: true,
        clippingPlanes: parts === props ? [clip] : [],
      }),
    )
    city.receiveShadow = city.castShadow = true
    scene.add(city)
  }
  return clip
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
