import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { Person } from './identity'

export const phoneHeight = 0.157
export const phoneWidth = 0.079
export const rimRadius = 0.006

// The stitching and the insertion target share the same pelvis-local seam.
export function pocketSeam(p: Person, side: number) {
  const { scale: k, seat, depth: d } = p
  return [
    new T.Vector3(side * seat * 0.68, 0.089 * k, 0.085 * d),
    new T.Vector3(side * seat * 0.94, 0.014 * k, 0.051 * d),
    new T.Vector3(side * seat * 1.012, -0.039 * k, 0.022 * d),
  ]
}

// The artwork uses five pixels per millimetre. Only the thread's UV offset
// changes during playback. All readers share its pixel data and mipmaps.
export const glassZ = -0.0062
const px = 1 / 5000
const top = 102, bottom = 78, height = 740, windowHeight = height - top - bottom

function paint(height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = 360
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#111621'
  ctx.fillRect(0, 0, 360, height)
  ctx.textBaseline = 'middle'
  draw(ctx)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return map
}

function box(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number, r: number) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.fill()
}

let thread: T.CanvasTexture | undefined
function messages() {
  if (!thread) {
    const chats = [
      ['Monday', 'Coffee before work?', 'Yes! Where?', 'Meet me by the park', 'The usual place?',
        'Yep, by the fountain', 'I can grab the coffees', 'Oat latte please', 'You got it'],
      ['Tuesday', 'Want a bagel?', 'Sesame if they have it!', 'They do', 'Perfect, thanks',
        'Just got off the train', 'Which stop?', 'Union Square', 'Almost there then'],
      ['Wednesday', 'Are you free tonight?', 'After six', 'Jazz in the park?', 'I’m in',
        'Bring a blanket', 'Good call', 'I’ll bring snacks', 'See you there!'],
      ['Thursday', 'Lunch?', 'Can we do one?', 'Sure! Pizza?', 'That place on 12th?',
        'Exactly', 'I’ll meet you outside', 'Here by the window', 'I see you!'],
      ['Friday', 'Did you get the tickets?', 'Front row!', 'No way', 'We got lucky',
        'When do doors open?', 'At eight', 'Dinner first?', 'Definitely'],
    ]
    const row = 64
    thread = paint(chats.flat().length * row, (ctx) => {
      let y = 0
      chats.forEach(([day, ...lines]) => {
        ctx.fillStyle = '#aeb7c6'
        ctx.font = 'bold 16px sans-serif'
        ctx.fillText(day, 180 - ctx.measureText(day).width / 2, y + row / 2)
        y += row
        ctx.font = '21px sans-serif'
        lines.forEach((line, i) => {
          const width = Math.ceil(ctx.measureText(line).width) + 36
          const x = i % 2 ? 346 - width : 14
          box(ctx, i % 2 ? '#146fef' : '#303947', x, y + 5, width, row - 10, 24)
          ctx.fillStyle = '#fff'
          ctx.fillText(line, x + 18, y + row / 2 + 1)
          y += row
        })
      })
    })
    thread.wrapT = T.RepeatWrapping
    thread.repeat.y = windowHeight / thread.image.height
  }
  return thread.clone()
}

function bars(seed: number) {
  return paint(top + bottom, (ctx) => {
    const name = ['Alex', 'Maya', 'Jess', 'Sam', 'Theo'][seed % 5]
    ctx.fillStyle = 'white'
    ctx.font = 'bold 15px sans-serif'
    ctx.fillText('9:41', 25, 21)
    for (let i = 0; i < 4; i++) ctx.fillRect(280 + i * 5, 26, 3, -4 - i * 3)
    box(ctx, '#fff', 308, 15, 23, 11, 3)
    box(ctx, '#080a10', 133, 9, 94, 23, 12)
    box(ctx, ['#b65965', '#29817c', '#546ec4'][seed % 3], 51, 46, 42, 42, 21)
    ctx.fillStyle = 'white'
    ctx.font = 'bold 20px sans-serif'
    ctx.fillText(name[0], 72 - ctx.measureText(name[0]).width / 2, 68)
    ctx.fillText(name, 106, 68)
    ctx.fillStyle = '#69afff'
    ctx.font = '36px sans-serif'
    ctx.fillText('‹', 19, 64)
    ctx.fillText('+', 16, top + 30)
    ctx.font = 'bold 22px sans-serif'
    ctx.fillText('•••', 309, 67)
    box(ctx, '#263041', 51, top + 9, 294, 43, 22)
    ctx.fillStyle = '#aeb7c6'
    ctx.font = '19px sans-serif'
    ctx.fillText('Message', 68, top + 32)
    box(ctx, 'white', 118, top + bottom - 12, 124, 5, 3)
  })
}

function screen(seed: number) {
  const frame = new T.PlaneGeometry(360 * px, height * px, 1, 3)
  // Two strips sharing one material, with an opening for the messages.
  frame.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5])
  for (let i = 2; i < 6; i++) {
    frame.attributes.position.setY(i, (i < 4 ? height / 2 - top : bottom - height / 2) * px)
    frame.attributes.uv.setY(i, bottom / (top + bottom))
  }
  const panel = (geometry: T.PlaneGeometry, map: T.CanvasTexture) => {
    const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({ map, toneMapped: false }))
    mesh.rotation.y = Math.PI
    mesh.position.z = glassZ
    return mesh
  }
  const fixed = panel(frame, bars(seed))
  const map = messages()
  const feed = panel(new T.PlaneGeometry(360 * px, windowHeight * px), map)
  feed.position.y = (bottom - top) * px / 2
  return {
    fixed, feed,
    scroll(offset: number) {
      // Three flips canvas Y. A positive drag moves the content up the phone.
      map.offset.y = 1 - map.repeat.y - (offset / (px * map.image.height)) % 1
    },
  }
}

// The screen faces the reader (-Z). Build it only when a phone first appears.
export function handset(seed: number) {
  const shell = new T.Mesh(
    new RoundedBoxGeometry(phoneWidth, phoneHeight, 2 * rimRadius, 3, rimRadius),
    new T.MeshStandardMaterial({ color: 0x242936, roughness: 0.42 }),
  )
  const camera = new T.Mesh(
    new RoundedBoxGeometry(0.025, 0.035, 0.005, 2, 0.003),
    new T.MeshStandardMaterial({ color: 0x0c0e13 }),
  )
  camera.position.set(0.022, 0.053, 0.007)
  const display = screen(seed)
  const parts = [shell, camera, display.fixed, display.feed]
  shell.add(camera, display.fixed, display.feed)
  const plane = new T.Plane()
  const clips = [plane]
  return {
    mesh: shell,
    materials: parts.map((part) => part.material),
    update(clip: T.Plane | null, offset: number) {
      display.scroll(offset)
      if (clip) plane.copy(clip)
      for (const part of parts) part.material.clippingPlanes = clip ? clips : null
    },
    dispose() {
      display.fixed.material.map?.dispose()
      display.feed.material.map?.dispose()
      for (const item of parts) {
        item.material.dispose()
        item.geometry.dispose()
      }
    },
  }
}
