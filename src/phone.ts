import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

// The screen faces the reader (-Z). Build it only when a phone first appears.
export function handset() {
  const shell = new T.Mesh(
    new RoundedBoxGeometry(0.079, 0.157, 0.012, 3, 0.006),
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
  return {
    mesh: shell,
    dispose() {
      texture.dispose()
      for (const item of [shell, camera, display]) {
        item.material.dispose()
        item.geometry.dispose()
      }
    },
  }
}
