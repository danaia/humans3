import * as T from 'three'
import { seededRandom } from './identity'

// The same mip-filtered grain is sampled at different world scales. The
// pattern stays fixed on the ground through camera cuts and resolution changes.
export function pavementDetail() {
  const rng = seededRandom(572)
  const data = Uint8Array.from({ length: 256 * 256 }, () => rng() * 256)
  const grain = new T.DataTexture(data, 256, 256, T.RedFormat)
  grain.wrapS = grain.wrapT = T.RepeatWrapping
  grain.minFilter = T.LinearMipmapLinearFilter
  grain.magFilter = T.LinearFilter
  grain.generateMipmaps = grain.needsUpdate = true
  const weathering = { value: 0 }
  function apply(material: T.Material) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.grain = { value: grain }
      shader.uniforms.weathering = weathering
      const varying = 'varying vec3 streetPoint;\n'
      shader.vertexShader = varying + shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nstreetPoint = (modelMatrix * vec4(position, 1.)).xyz;',
      )
      shader.fragmentShader = varying + 'uniform sampler2D grain; uniform float weathering;\n' +
        shader.fragmentShader.replace('#include <color_fragment>', `
          #include <color_fragment>
          vec2 p = streetPoint.xz;
          float dust = texture2D(grain, p * .005).r - .5;
          float pits = texture2D(grain, p * .069).r - .5;
          float grit = texture2D(grain, p * .48).r - .5;
          float finish = .90 + .32 * dust + .34 * pits + .49 * grit;
          if (abs(p.x) > 3.5) {
            vec2 joint = abs(fract(p + vec2(0., .5)) - .5);
            float seam = min(joint.x, joint.y) + pits * .007;
            finish *= .94 - .34 * (1. - smoothstep(0., .017, seam))
                          - .10 * (1. - smoothstep(0., .065, seam));
          } else {
            float track = abs(abs(p.x) - 1.74) - .73 + dust * .09;
            finish -= .12 * exp(-track * track * 18.);
          }
          diffuseColor.rgb *= mix(1., finish, weathering);
        `)
    }
  }
  return { apply, weathering }
}

// One seeded spray, instanced at varied angles. Its cutout is also used by
// the sun's shadow map so the gaps between leaves reach the sidewalk.
export function canopy(points: T.Vector4[], clip: T.Plane) {
  const rng = seededRandom(473)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')!
  for (let i = 0; i < 18; i++) {
    const a = 2.4 * i
    const reach = 35 + 67 * rng()
    const x = 128 + Math.cos(a) * reach, y = 128 + Math.sin(a) * reach
    ctx.strokeStyle = '#514731'
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.moveTo(128, 128)
    ctx.lineTo(x, y)
    ctx.stroke()
    for (let j = 0; j < 12; j++) {
      const t = .32 + .68 * rng()
      const px = 128 + (x - 128) * t, py = 128 + (y - 128) * t
      const angle = a + (rng() - .5) * 3.1
      ctx.fillStyle = ['#687a33', '#465a26', '#879837', '#a9ac48', '#566d2e'][Math.floor(5 * rng())]
      ctx.beginPath()
      ctx.ellipse(px + 10 * Math.cos(angle), py + 10 * Math.sin(angle), 9 + 6 * rng(), 4 + 3 * rng(), angle, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  const material = new T.MeshLambertMaterial({
    map, side: T.DoubleSide, alphaTest: .38, clippingPlanes: [clip],
    emissive: 0x121909,
  })
  const leaves = new T.InstancedMesh(new T.PlaneGeometry(), material, points.length * 3)
  const transform = new T.Object3D()
  let index = 0
  for (const p of points) {
    transform.position.set(p.x, p.y, p.z)
    transform.scale.setScalar(p.w * 3.1)
    transform.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI)
    for (let i = 0; i < 3; i++) {
      transform.updateMatrix()
      leaves.setMatrixAt(index++, transform.matrix)
      transform.rotateY(Math.PI / 3)
    }
  }
  leaves.castShadow = leaves.receiveShadow = true
  return leaves
}
