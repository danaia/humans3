import * as T from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { occlusion, resolve, lens } from './realismShaders'

export const budgets = { Fast: 1_200_000, Balanced: 2_400_000, High: 4_200_000 }
export type Quality = keyof typeof budgets

export const defaults = {
  quality: 'Balanced' as Quality,
  strength: 100,
  exposure: 0,
  shadows: 70,
  focus: 65,
  glow: 30,
}

// Cap intermediate surface memory on Retina displays. Keep the canvas at
// display resolution so switching to the original never changes the framing.
export function renderSize(width: number, height: number, quality: Quality) {
  const scale = Math.min(1, Math.sqrt(budgets[quality] / (width * height)))
  return [Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale))]
}

// Eight subpixel positions with zero mean over a cycle.
const samples = [
  [1, -3], [-1, 3], [5, 1], [-3, -5], [-5, 5], [-7, -1], [3, 7], [7, -7],
]

function historyBuffer() {
  return new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType, depthBuffer: false,
    generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter,
  })
}

function shader(fragmentShader: string, uniforms: Record<string, T.IUniform>) {
  return new T.ShaderMaterial({
    uniforms, fragmentShader, depthTest: false, depthWrite: false, blending: T.NoBlending,
    vertexShader: `
      varying vec2 coord;
      void main() {
        coord = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }`,
  })
}

export class RealismRenderer {
  readonly supported: boolean
  readonly settings = { ...defaults }
  private readonly sceneColor = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType, depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  })
  private readonly ambient = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType, format: T.RGFormat, depthBuffer: false,
    minFilter: T.NearestFilter, magFilter: T.NearestFilter,
  })
  private previous = historyBuffer()
  private next = historyBuffer()
  private readonly projection = new T.Matrix4()
  private readonly previousVP = new T.Matrix4()
  private readonly previousHeadVP = new T.Matrix4()
  private lastHead?: T.Object3D
  private readonly size = new T.Vector2()
  private frame = 0
  private readonly common = {
    depthMap: { value: this.sceneColor.depthTexture },
    pixel: { value: new T.Vector2() },
    clipRange: { value: new T.Vector2() },
    rayScale: { value: new T.Vector2() },
    phase: { value: 0 },
    fast: { value: false },
  }
  private readonly ao = shader(occlusion, this.common)
  private readonly temporal = shader(resolve, {
    ...this.common,
    colorMap: { value: this.sceneColor.texture },
    ambientMap: { value: this.ambient.texture },
    historyMap: { value: this.previous.texture },
    reprojection: { value: new T.Matrix4() },
    headReprojection: { value: new T.Matrix4() },
    headCenter: { value: new T.Vector3() },
    trackHead: { value: false },
    feedback: { value: 0 },
    still: { value: false },
    shading: { value: 0 },
  })
  private readonly finish = shader(lens, {
    ...this.common,
    image: { value: this.next.texture },
    focusDistance: { value: 1 },
    reconstruction: { value: 0 },
    aperture: { value: 0 },
    exposure: { value: 1 },
    glow: { value: 0 },
    amount: { value: 1 },
  })
  private readonly quad = new FullScreenQuad(this.ao)

  constructor(private readonly renderer: T.WebGLRenderer) {
    this.supported = renderer.extensions.has('EXT_color_buffer_float')
  }

  reset() {
    this.frame = 0
    this.lastHead = undefined
  }

  private pass(material: T.ShaderMaterial, target: T.WebGLRenderTarget | null) {
    this.renderer.setRenderTarget(target)
    this.quad.material = material
    this.quad.render(this.renderer)
  }

  // Returns true until a paused image has enough subpixel samples.
  render(
    scene: T.Scene, camera: T.PerspectiveCamera, focusDistance: number,
    keepSharp = false, still = false, head?: T.Object3D,
  ) {
    const { renderer, settings, common } = this
    const amount = T.MathUtils.clamp(settings.strength / 100, 0, 1)
    if (!this.supported || !amount) {
      this.reset()
      renderer.render(scene, camera)
      return false
    }
    renderer.getDrawingBufferSize(this.size)
    const [w, h] = renderSize(this.size.x, this.size.y, settings.quality)
    if (this.sceneColor.width !== w || this.sceneColor.height !== h) {
      this.sceneColor.setSize(w, h)
      this.ambient.setSize(Math.ceil(w / 2), Math.ceil(h / 2))
      this.previous.setSize(w, h)
      this.next.setSize(w, h)
      this.reset()
    }
    const p = camera.projectionMatrix
    common.pixel.value.set(1 / w, 1 / h)
    common.rayScale.value.set(2 / p.elements[0], 2 / p.elements[5])
    common.clipRange.value.set(camera.near, camera.far)
    common.phase.value = this.frame % samples.length
    common.fast.value = settings.quality === 'Fast'
    const [jx, jy] = samples[common.phase.value]
    this.projection.copy(p)
    // Only the camera jitter changes between samples of a paused frame.
    const autoUpdate = renderer.shadowMap.autoUpdate
    try {
      if (still && this.frame > 0) renderer.shadowMap.autoUpdate = false
      p.elements[8] += jx / (8 * w)
      p.elements[9] += jy / (8 * h)
      camera.projectionMatrixInverse.copy(p).invert()
      renderer.setRenderTarget(this.sceneColor)
      renderer.render(scene, camera)
    } finally {
      // Picking and camera controls must never see the jittered projection.
      renderer.shadowMap.autoUpdate = autoUpdate
      p.copy(this.projection)
      camera.projectionMatrixInverse.copy(p).invert()
      renderer.setRenderTarget(null)
    }
    const u = this.temporal.uniforms
    u.shading.value = amount * settings.shadows / 100
    if (u.shading.value) this.pass(this.ao, this.ambient)
    u.reprojection.value.multiplyMatrices(this.previousVP, camera.matrixWorld)
    // Map view space through the head's local coordinates into the previous
    // frame. The matrix is current after the scene draw, even without shadows.
    u.trackHead.value = !!head && head === this.lastHead && !still
    if (head && u.trackHead.value) {
      u.headCenter.value.setFromMatrixPosition(head.matrixWorld).applyMatrix4(camera.matrixWorldInverse)
      u.headReprojection.value.copy(head.matrixWorld).invert().multiply(camera.matrixWorld)
        .premultiply(this.previousHeadVP)
    }
    u.still.value = still
    u.feedback.value = Math.min(still ? 1 : .86, this.frame / (this.frame + 1))
    u.historyMap.value = this.previous.texture
    this.pass(this.temporal, this.next)
    this.previousVP.multiplyMatrices(p, camera.matrixWorldInverse)

    this.lastHead = head
    if (head) this.previousHeadVP.multiplyMatrices(this.previousVP, head.matrixWorld)

    const f = this.finish.uniforms
    f.reconstruction.value = Math.min(.68, 1.8 * (1 - w / this.size.x))
    f.image.value = this.next.texture
    f.focusDistance.value = Math.max(camera.near, focusDistance)
    f.aperture.value = keepSharp ? 0 : settings.focus / 100
    f.glow.value = settings.glow / 100
    f.exposure.value = 2 ** settings.exposure
    f.amount.value = amount
    this.pass(this.finish, null)
    const old = this.previous
    this.previous = this.next
    this.next = old
    return ++this.frame < samples.length
  }

  dispose() {
    for (const resource of [
      this.sceneColor, this.ambient, this.previous, this.next, this.ao, this.temporal, this.finish, this.quad,
    ]) resource.dispose()
  }
}
