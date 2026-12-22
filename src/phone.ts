import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

import type { Person } from './identity'

export const phoneHeight = 0.157

// The stitching and the insertion target share the same pelvis-local seam.
export function pocketSeam(p: Person, side: number) {
  const k = p.scale
  const seat = (p.hip + 0.095 * k) * (0.69 + 0.31 * p.size)
  const d = k * (0.66 + 0.34 * p.size)
  return [
    new T.Vector3(side * seat * 0.68, 0.089 * k, 0.085 * d),
    new T.Vector3(side * seat * 0.94, 0.014 * k, 0.051 * d),
    new T.Vector3(side * seat * 1.012, -0.039 * k, 0.022 * d),
  ]
}

// The screen faces the reader (-Z). Build it only when a phone first appears.
export function handset() {
  const shell = new T.Mesh(
    new RoundedBoxGeometry(0.079, phoneHeight, 0.012, 3, 0.006),
    new T.MeshStandardMaterial({ color: 0x242936, roughness: 0.42 }),
  )
  const camera = new T.Mesh(
    new RoundedBoxGeometry(0.025, 0.035, 0.005, 2, 0.003),
    new T.MeshStandardMaterial({ color: 0x0c0e13 }),
  )
  camera.position.set(0.022, 0.053, 0.007)
  const screen = document.createElement('canvas')
  screen.width = 128
  screen.height = 256
  const ctx = screen.getContext('2d')!
  ctx.fillStyle = '#162336'
  ctx.fillRect(0, 0, 128, 256)
  ctx.fillStyle = '#a8b9cc'
  ctx.fillRect(9, 9, 23, 3)
  ctx.fillRect(104, 9, 15, 3)
  for (let i = 0; i < 6; i++) {
    const x = i % 2 ? 35 : 7,
      y = 24 + 34 * i
    ctx.fillStyle = i % 2 ? '#388ce6' : '#41556e'
    ctx.beginPath()
    ctx.roundRect(x, y, 86, 27, 8)
    ctx.fill()
    ctx.fillStyle = '#d2e9f9'
    ctx.fillRect(x + 7, y + 7, 66, 3)
    ctx.fillRect(x + 7, y + 14, 38 + i * 4, 3)
  }
  ctx.fillRect(44, 246, 40, 3)
  const texture = new T.CanvasTexture(screen)
  texture.colorSpace = T.SRGBColorSpace
  const display = new T.Mesh(new T.PlaneGeometry(0.072, 0.148), new T.MeshBasicMaterial({ map: texture }))
  display.rotation.y = Math.PI
  display.position.z = -0.0062
  shell.add(camera, display)
  const plane = new T.Plane()
  const clips = [plane]
  return {
    mesh: shell,
    setPocket(clip: T.Plane | null) {
      if (clip) plane.copy(clip)
      for (const part of [shell, camera, display]) part.material.clippingPlanes = clip ? clips : null
    },
    dispose() {
      texture.dispose()
      for (const item of [shell, camera, display]) {
        item.material.dispose()
        item.geometry.dispose()
      }
    },
  }
}
