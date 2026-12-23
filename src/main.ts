import * as T from 'three'
import { departure, finish } from './smoke'
import '@fontsource-variable/inter/index.css'
import './styles.css'
import {
  createElement,
  Camera,
  Aperture,
  CircleQuestionMark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Maximize,
  Minimize,
  MousePointer2,
  Pause,
  Play,
  Shuffle,
  Scissors,
  Check,
  SlidersHorizontal,
  UsersRound,
  Volume2,
  VolumeX,
  MessagesSquare,
  ArrowUpFromLine,
  Smartphone,
  PhoneCall,
  Route,
  Eye,
  Footprints,
  X,
} from 'lucide'
import { clamp, mix, smooth, styles } from './identity'
import { Walker, pi } from './walk'
import { actions, closePass, population, handStyles, walkAround } from './crowd'
import { cuts, type Cut } from './hairStyles'
import { portraits } from './portrait'
import { contactMap, street } from './street'
import { actor } from './actor'
import { pathOverlay } from './pathOverlay'
import { streetAmbience } from './ambience'
import { forecastTraffic } from './traffic'
import { budgets, RealismRenderer } from './realism'
import { realismControls } from './realismControls'
import { crowdBounds, focalPixels, PlaybackResolution } from './lod'

const el = (id: string) => document.getElementById(id)!
const canvas = el('view') as HTMLCanvasElement
const dialog = document.querySelector('dialog')!
const hint = el('hint')
const defaultSpeed = 0.875
const speedLabel = el('speed').querySelector('span')!
speedLabel.textContent = defaultSpeed + '×'
const icon = (node: Parameters<typeof createElement>[0]) => createElement(node, { 'aria-hidden': 'true' })
el('realism').prepend(icon(Aperture))
el('scenario').prepend(icon(Footprints))
el('scenario').append(icon(ChevronDown))
el('sound').append(icon(VolumeX))
el('help').append(icon(CircleQuestionMark))
el('expand').append(icon(Maximize))
el('close').append(icon(X))
el('speed').append(icon(ChevronDown))
el('camera').prepend(icon(Camera))
el('camera').append(icon(ChevronUp))
el('regenerate').prepend(icon(Shuffle))
el('paths').prepend(icon(Route))
el('exit').append(icon(X))
el('hair').prepend(icon(Scissors))
el('closeHair').append(icon(X))
el('prev').append(icon(ChevronLeft))
el('next').append(icon(ChevronRight))
hint.append(icon(MousePointer2), 'Click a person to follow')

async function start() {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  const scene = new T.Scene()
  renderer.localClippingEnabled = true
  const { propClip, daylight, shadowLight } = street(scene)
  const realism = new RealismRenderer(renderer)
  const camera = new T.PerspectiveCamera(32, 1, 0.04, 144)
  const atlas = await portraits()
  const contact = contactMap()
  let seed = 1,
    follow = -1,
    followedTrip = 0,
    cutAt = -Infinity,
    playing = true,
    skeleton = false,
    automatic = true,
    encounterAt = 8,
    speed = defaultSpeed
  let walkers: Walker[] = [],
    actors: ReturnType<typeof actor>[] = []
  const look = new T.Vector3()
  const predicted = new T.Vector3()
  const frustum = new T.Frustum()
  const projection = new T.Matrix4()
  const bounds = new T.Box3()
  const resolution = new PlaybackResolution()
  let angle = 0,
    pitch = 0,
    distance = 0,
    heading = 0,
    mode = 'Street view',
    snap = true
  let rate = 0,
    dirty = true
  let accumulating = false
  let lastShadow = -Infinity
  function resizeBuffer() {
    const native = Math.min(devicePixelRatio, 1.65)
    const limit = Math.sqrt(budgets[realism.settings.quality] / (innerWidth * innerHeight))
    const ratio = playing ? Math.min(native, limit) * resolution.scale : native
    renderer.setDrawingBufferSize(innerWidth, innerHeight, ratio)
    realism.reset()
    dirty = true
  }
  function refreshEffects() {
    daylight(realism.supported ? realism.settings.strength / 100 : 0)
    renderer.shadowMap.needsUpdate = true
    resolution.reset()
    resizeBuffer()
  }
  const toggleRealism = realismControls(realism, refreshEffects)
  function resize() {
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    resolution.reset()
    resizeBuffer()
  }
  window.addEventListener('resize', resize)
  resize()
  let paths: ReturnType<typeof pathOverlay> | undefined
  function regenerate() {
    actors.forEach((a) => {
      scene.remove(a.group)
      a.dispose()
    })
    walkers = population(seed++)
    forecastTraffic(walkers, 0)
    for (const w of walkers) w.automatic = automatic
    encounterAt = 8
    actors = walkers.map((w) => actor(w, atlas, contact))
    actors.forEach((a) => scene.add(a.group))
    rate = 0
    snap = dirty = true
    followedTrip = 0
    cutAt = -Infinity
    displayPerson()
  }
  const cadence = el('cadence') as HTMLInputElement
  const stepLength = el('step') as HTMLInputElement
  const density = el('density') as HTMLInputElement
  function showHair(open: boolean) {
    if (open) {
      closeMenus()
      showGait(false)
    }
    el('hairPanel').hidden = !open
    el('hair').setAttribute('aria-expanded', String(open))
  }
  function syncHair() {
    const person = actors[follow]
    el('hair').hidden = !person || walkers[follow].p.cap
    if (el('hair').hidden) return showHair(false)
    const { hair } = person
    density.value = String(hair.density)
    el('densityValue').textContent = hair.density + '%'
    for (const button of el('cuts').querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.value === hair.style))
    }
  }
  function hairChanged() {
    syncHair()
    realism.reset()
    dirty = true
  }
  for (const cut of Object.keys(cuts) as Cut[]) {
    const button = document.createElement('button')
    button.value = cut
    button.textContent = cuts[cut]
    button.onclick = () => {
      actors[follow].hair.setStyle(cut)
      hairChanged()
    }
    el('cuts').append(button)
  }
  density.oninput = () => {
    actors[follow].hair.density = density.valueAsNumber
    hairChanged()
  }
  el('resetHair').onclick = () => {
    actors[follow].hair.reset()
    hairChanged()
  }
  el('hair').onclick = () => showHair(el('hairPanel').hidden)
  el('closeHair').onclick = () => showHair(false)
  function showGait(open: boolean) {
    if (open) showHair(false)
    el('gait').hidden = !open
    el('walker').setAttribute('aria-expanded', String(open))
  }
  el('dismiss').append(icon(X))
  el('dismiss').onclick = () => showGait(false)
  el('walker').onclick = () => showGait(el('gait').hidden)
  styles.forEach((style, index) => {
    const button = document.createElement('button')
    button.textContent = style
    button.onclick = () => {
      walkers[follow].setGait(index)
      displayPerson()
    }
    el('styles').append(button)
  })
  for (const style of handStyles) {
    const button = document.createElement('button')
    button.textContent = style
    button.onclick = () => {
      walkers[follow].setHands(style, !playing)
      displayPerson()
      dirty = true
    }
    el('hands').append(button)
  }
  el('reset').onclick = () => {
    walkers[follow].setGait(walkers[follow].original)
    displayPerson()
  }
  cadence.oninput = () => {
    walkers[follow].adjust('cadence', cadence.valueAsNumber)
    displayPerson()
  }
  stepLength.oninput = () => {
    walkers[follow].adjust('step', stepLength.valueAsNumber / 100)
    displayPerson()
  }
  function displayPerson() {
    syncHair()
    el('tracking').hidden = follow === -1
    hint.hidden = follow !== -1 || !!paths?.group.visible
    if (follow >= 0) {
      const walker = walkers[follow]
      const p = walker.target
      const reader = walker.reader
      const role = walker.partner ? 'Couple' : p.age === 9 ? 'Mia, 9' : p.age === 4 ? 'Leo, 4' : p.juggler ? 'Nico' : p.rollator ? 'Arthur' : p.kai ? 'Kai' : p.smoker ? 'Smoker' : reader ? 'On phone' : walker.callSide ? 'Phone call' : walker.companion ? 'Walk & talk' : ''
      if (role) showGait(false)
      const label = el('walker') as HTMLButtonElement
      label.disabled = !!role
      label.title = reader ? 'Sidewalk reader' : role || 'Adjust gait and hands'
      Array.from(el('hands').children).forEach((b, i) =>
        b.setAttribute('aria-pressed', String(handStyles[i] === walker.handStyle)),
      )
      el('traits').textContent = [p.build + ' build', p.temperament, Math.round(p.height * 100) + ' cm'].join(
        ' · ',
      )
      stepLength.max = String(Math.round(0.94 * p.legs * 100))
      cadence.value = String(Math.round(p.cadence))
      stepLength.value = String(Math.round(p.step * 100))
      el('pace').textContent = cadence.value + ' steps/min'
      el('length').textContent = stepLength.value + ' cm'
      Array.from(el('styles').children).forEach((b, i) =>
        b.setAttribute('aria-pressed', String(i === p.style)),
      )
      const id = document.createElement('strong')
      id.textContent = String(follow + 1).padStart(2, '0')
      const activity = document.createElement('span')
      activity.id = 'activity'
      label.replaceChildren(id, (role || styles[p.style]) + ' · ', activity)
      if (!label.disabled) label.append(icon(SlidersHorizontal))
      updateActivity()
    } else showGait(false)
  }
  function updateActivity() {
    const w = walkers[follow]
    if (!w) return
    const label = w.status === 'Walking' ? Math.round(w.target.cadence) + ' steps/min' : w.status
    const activity = el('activity')
    if (activity.textContent !== label) activity.textContent = label
  }
  function fullBodyDistance(w: Walker) {
    return w.p.juggler ? 5.9 : w.station ? (w.station.seated ? 3.87 : 4.21) : 4.68
  }
  function view(name: string, id = -1) {
    if ((name === 'Portrait' && id !== follow) || name === 'Phone view' || mode === 'Phone view') snap = true
    follow = id
    followedTrip = walkers[id]?.trips ?? 0
    cutAt = -Infinity
    mode = name
    if (follow === -1) {
      const portrait = camera.aspect < 1
      pitch = name === 'Overhead' ? 1.5 : portrait ? 0.17 : 0.245
      angle = name === 'Overhead' ? (portrait ? pi / 2 : 0) : portrait ? 0.31 : 0.54
      distance = name === 'Overhead' ? (portrait ? 46 : Math.max(34, 43 / camera.aspect)) : portrait ? 14 : 14.25
    } else if (name === 'Phone view') {
      pitch = 0.89
      angle = pi + 0.88
      distance = 0.48
    } else if (name === 'Portrait') {
      pitch = 0.04
      angle = walkers[id].p.smoker ? -.66 : 0.26
      if (walkers[id].p.age) pitch = .33
      distance = 0.94
    } else {
      pitch = 0.054
      angle = name === 'Front view' ? 0 : name === 'Rear view' ? pi : name === 'Side view' ? -pi / 2 : -1.08
      distance = fullBodyDistance(walkers[id])
      if (walkers[id].p.rollator && name === 'Follow') {
        angle = 1.05
        pitch = .135
      }
      if (walkers[id].p.kai && name === 'Follow') {
        angle = -.95
        pitch = .11
      }
      if (walkers[id].callSide && name === 'Follow') {
        angle = walkers[id].callSide * 0.67
        pitch = 0.095
      }
      if (walkers[id].companion && name === 'Follow') {
        angle = -0.24
        pitch = 0.09
      }
      // Both sidewalk flows keep the shop windows on their right.
      // Shoot from the street so the corner wall never cuts across them.
      if (walkers[id].axis === 'z') {
        if (name === 'Follow') angle = .83
        if (name === 'Side view') angle = pi / 2
      }
      if (walkers[id].p.juggler) {
        pitch = .04
        if (name === 'Follow') {
          angle = 1.02
          pitch = .098
        }
        if (name === 'Side view') angle = pi / 2
      } else if (walkers[id].p.age) {
        pitch = .065
        if (name === 'Follow') angle = -.4
      } else if (walkers[id].p.smoker && name === 'Follow') {
        angle = -.32
        pitch = .055
      } else if (walkers[id].station) {
        pitch = 0.14
        if (name === 'Sidewalk' || name === 'Follow') angle = walkers[id].station?.seated ? -0.65 : 0.74
      }
    }
    if (walkers[id]?.partner && (name === 'Follow' || name === 'Portrait' || name === 'Side view')) {
      angle = (walkers[id].p.feminine ? -1 : 1) * (pi / 2) + (name === 'Follow' ? .105 : 0)
      pitch = .136
      distance = name === 'Portrait' ? 1.15 : name === 'Follow' ? 2.16 : 4.21
    }
    el('camera').querySelector('span')!.textContent = name
    displayPerson()
    dirty = true
  }
  function select(id: number) {
    const index = (id + walkers.length) % walkers.length
    const name = follow < 0 || mode === 'Sidewalk' || mode === 'Phone view' ? 'Follow' : mode
    view(walkers[index].reader && name === 'Follow' ? 'Sidewalk' : name, index)
  }
  function changePerson(delta: number) {
    if (mode === 'Phone view') {
      const readers = walkers.filter((w) => w.reader)
      const i = readers.indexOf(walkers[follow])
      view(mode, readers[(i + delta + readers.length) % readers.length].id)
      return
    }
    select(follow < 0 ? (delta > 0 ? 0 : walkers.length - 1) : follow + delta)
  }
  function positionCamera(dt: number) {
    const w = walkers[follow]
    // Cut only at the invisible seam. Easing the camera between the two
    // ends of the block would race past all the other pedestrians.
    if (w && followedTrip !== w.trips) {
      snap = true
      followedTrip = w.trips
      cutAt = w.time
    }
    // Fade the camera up on a timer even if the entry lane is busy.
    // Hold at the storefront until the person steps back into view.
    const edgeDistance = w?.edgeDistance ?? Infinity
    const entering = w && (w.next.d < 0 || (w.p.smoker && w.station))
    const fade = entering ? smooth(0, 0.32, w.time - cutAt) : smooth(0.04, 0.53, edgeDistance)
    canvas.style.opacity = playing && fade < 1 ? String(fade) : ''
    const target = w?.center
    const factor = snap ? 1 : 1 - Math.exp(-dt * 9)
    const goal = target ? target.pos : new T.Vector3()
    const pair = w?.partner ?? (mode === 'Follow' ? w?.companion : null)
    const interaction = pair ?? w?.peer ?? (w?.avoiding?.action ? w.avoiding : null)
    if (pair) {
      goal.lerp(pair.center.pos, 0.5)
    } else if (w && interaction && target) {
      // Lead the subject slightly to keep both walkers in frame on approach.
      const toward = interaction.center.pos.sub(goal)
      goal.addScaledVector(
        toward,
        Math.min(0.34, 0.62 / toward.length()) * clamp((w.gap(interaction) + 1) / 1.2),
      )
    } else if (w && target && mode === 'Follow' && !w.station && !w.p.rollator) {
      // Preview the actual path through the next footfall. Offset the
      // follow lag without steering the camera by the stride's head bob.
      w.predict(w.p.runner ? .22 : .15, predicted)
      goal.lerp(predicted, smooth(1.2, fullBodyDistance(w), distance))
    }
    if (w?.p.smoker && w.station) {
      const transfer = smooth(finish.stamp - .24, finish.walk, w.smokerTime)
      goal.x += departure.ahead * transfer
      goal.z -= departure.side * transfer
    }
    if (w?.p.rollator && target) {
      goal.x += Math.sin(target.yaw) * .27
      goal.z += Math.cos(target.yaw) * .27
    }
    const height = w ? Math.max(w.p.height, pair?.p.height ?? 0) : 1.75
    goal.y = w ? height * (innerHeight < 550 ? 0.314 : 0.411) * (w.station?.seated ? 0.68 : 1) : 0.7
    const show = w?.p.juggler && (mode === 'Follow' || mode === 'Side view')
    if (w?.p.juggler) goal.y = height * .61
    // Leave room on the left for the approach, then ease in as they sit.
    const approach = show ? smooth(6.9, .3, w.time) : 0
    if (show) {
      goal.y = 1.035
      const portrait = smooth(1, .6, camera.aspect)
      goal.x += 1.06 + .32 * approach + .15 * portrait * approach
      goal.z += .13 + .1 * portrait
    }
    if (w?.p.age) {
      const head = actors[follow].head
      goal.lerp(head, .48)
      goal.y = .51 * head.y
    }
    // Keep the phone above the playback controls while the walker crouches.
    if (target && w.action === 'pickup') {
      const u = w.actionTime / w.duration
      const crouch = w.p.height * smooth(0, 0.34, u) * smooth(0.82, 0.58, u)
      goal.y -= 0.145 * crouch
      // Leave space for the forward lean in portrait view.
      const lead = 0.11 * crouch * smooth(0.85, 0.45, camera.aspect)
      goal.x += Math.sin(target.yaw) * lead
      goal.z += Math.cos(target.yaw) * lead
    }
    // Raise the target from the start of a zoom so the crown stays in
    // frame while the camera moves from full-body to facial detail.
    const close = w ? smooth(fullBodyDistance(w), 1.16, distance) : 0
    const phone = mode === 'Phone view' ? actors[follow].phone : null
    if (phone) {
      goal.copy(phone.position)
      goal.y -= 0.014 * phone.scale
    } else if (w?.partner) {
      goal.y = mix(.84, 1.51, close)
    } else if (close) {
      goal.lerp(actors[follow].head, close)
      goal.y -= close * Math.min(0.05, distance * 0.045) * w.p.scale
    }
    if (entering && edgeDistance < 0.35) goal[w.axis] += w.dir * (0.35 - edgeDistance)
    look.lerp(goal, factor + close * (1 - factor))
    const leaving = w?.p.smoker && mode === 'Follow' ? smooth(finish.rise, finish.release, w.smokerTime) : 0
    const yaw = angle + (target?.yaw ?? 0) - .63 * leaving
    heading += Math.atan2(Math.sin(yaw - heading), Math.cos(yaw - heading)) * factor
    // Leave room for the cigarette and the start of the plume on a phone.
    const smokingPortrait = w?.p.smoker && mode === 'Portrait'
    const fit = Math.max(1, (phone ? 0.57 : smokingPortrait ? .62 : show ? .85 + .06 * approach : pair ? .71 :
      mode === 'Follow' ? .55 : 0) / camera.aspect)
    const d = distance * (show ? .97 + .14 * approach : 1) * fit * (height / 1.75) * (innerHeight < 550 ? 1.18 : 1)
    const elevation = pitch + .095 * leaving
    const r = d * Math.cos(elevation)
    const dest = new T.Vector3(r * Math.sin(heading), d * Math.sin(elevation), r * Math.cos(heading))
    dest.add(look)
    camera.position.lerp(dest, snap ? 1 : 1 - (1 - close) * Math.exp(-dt * 15))
    camera.lookAt(look)
    // Look past the right shoulder but keep the thread close to vertical.
    if (phone) camera.rotateZ(0.48 * Math.sin(angle))
    const line = camera.getWorldDirection(new T.Vector3())
    const focal = focalPixels(camera, innerHeight * Math.min(devicePixelRatio, 1.65))
    const origin = camera.position.dot(line)
    const targetDepth = camera.position.distanceTo(look)
    const limit = Math.max(0.04, targetDepth - (w ? 1.16 : 3.22))
    propClip.setFromNormalAndCoplanarPoint(line, camera.position.clone().addScaledVector(line, limit))
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    const backgroundDetail = skeleton || !playing ? 1 : Math.max(.65, resolution.scale * .88)
    for (let i = 0; i < actors.length; i++) {
      const walker = walkers[i]
      const actor = actors[i]
      const subject = i === follow || walker === pair
      const edge = subject && !walker.station ? smooth(0, 0.38, edgeDistance) : walker.opacity
      const center = walker.center.pos
      const height = walker.p.juggler ? 3.8 : walker.p.height + .4
      const reach = walker.p.rollator || walker.p.juggler ? 1.55 : .55 * walker.p.height
      if (!subject && (!edge || !frustum.intersectsBox(crowdBounds(bounds, center, height, reach, shadowLight)))) {
        actor.group.visible = false
        continue
      }
      if (i !== follow) actor.update(skeleton && follow < 0)
      // Fade intervening pedestrians without altering their paths or poses.
      let opacity = 1
      if (w && i !== follow && walker !== w.partner && !(show && walker.p.age && close < .5) && (walker !== interaction || close > 0.5)) {
        center.y = look.y
        const offset = center.sub(camera.position)
        const depth = offset.dot(line)
        if (depth < targetDepth - 0.2) {
          const lateral = Math.abs(offset.x * line.z - offset.z * line.x)
          // Reserve the projected width of the audience as well as
          // the performer when another pedestrian passes the camera.
          const width = show && close < .5 ? .35 + 1.38 * clamp(depth / targetDepth)
            : interaction && close < 0.5 ? 0.78 : 0.35
          // The children sit within an adult's fade radius. Keep both in
          // view unless one actually obscures the other during an orbit.
          opacity = w.p.age && walker.p.age
            ? smooth(.14, .32, lateral)
            : clamp((lateral - width) / .32)
        }
      }
      const depth = actor.head.dot(line) - origin
      actor.setView(opacity, focal * (subject ? 1 : backgroundDetail) / Math.max(0.1, depth), edge)
    }
    if (snap) {
      realism.reset()
      renderer.shadowMap.needsUpdate = true
    }
    snap = false
    dirty =
      dest.distanceToSquared(camera.position) > 0.000001 ||
      look.distanceToSquared(goal) > 0.000001 ||
      Math.abs(Math.sin(yaw - heading)) > 0.0001
  }
  const sound = el('sound')
  const ambience = streetAmbience((enabled, failed) => {
    sound.replaceChildren(icon(enabled ? Volume2 : VolumeX))
    sound.setAttribute('aria-pressed', String(enabled))
    sound.title = failed ? 'Sound unavailable. Retry (M)' : enabled ? 'Mute street sounds (M)' : 'Enable street sounds (M)'
  })
  sound.onclick = ambience.toggle
  function togglePlay(value = !playing) {
    ambience.setPlaying(value)
    playing = value
    resolution.reset()
    resizeBuffer()
    el('play').replaceChildren(icon(value ? Pause : Play))
    el('play').title = value ? 'Pause (Space)' : 'Play (Space)'
    el('play').setAttribute('aria-label', value ? 'Pause' : 'Play')
  }
  function togglePaths() {
    if (!paths) {
      paths = pathOverlay(walkers.length)
      scene.add(paths.group)
    }
    const enabled = !paths.group.visible
    paths.group.visible = enabled
    el('paths').setAttribute('aria-pressed', String(enabled))
    el('pathKey').hidden = !enabled
    hint.hidden = follow !== -1 || enabled
    realism.reset()
    dirty = true
  }
  function toggleBones() {
    skeleton = !skeleton
    realism.reset()
    el('bones').setAttribute('aria-pressed', String(skeleton))
    dirty = true
  }
  function closeMenus() {
    for (const m of document.querySelectorAll<HTMLElement>('.options')) {
      m.hidden = true
      m.previousElementSibling!.setAttribute('aria-expanded', 'false')
    }
  }
  function menu(
    trigger: string,
    menu: string,
    choices: string[],
    selected: () => string,
    choose: (s: string) => void,
  ) {
    const panel = el(menu)
    el(trigger).onclick = () => {
      const opening = panel.hidden
      closeMenus()
      if (!opening) return
      el(trigger).setAttribute('aria-expanded', 'true')
      panel.hidden = false
      panel.replaceChildren()
      for (const name of choices) {
        const option = document.createElement('button')
        option.textContent = name
        if (name === selected()) {
          option.className = 'selected'
          option.append(icon(Check))
        }
        option.onclick = () => {
          choose(name)
          closeMenus()
          el(trigger).focus({ preventScroll: true })
        }
        panel.append(option)
      }
    }
  }
  menu(
    'speed',
    'rates',
    [0.25, 0.5, 0.75, defaultSpeed, 1, 1.5, 2].map((rate) => rate + '×'),
    () => speed + '×',
    (s) => {
      speed = parseFloat(s)
      speedLabel.textContent = s
    },
  )
  menu(
    'camera',
    'views',
    ['Street view', 'Overhead', 'Couple', 'Kai', 'Smoker', 'Walking frame', 'Juggler', 'Sidewalk', 'Phone view', 'Follow', 'Portrait', 'Side view', 'Front view', 'Rear view'],
    () => mode,
    (name) => {
      if (name === 'Couple') {
        view('Follow', walkers.findIndex(w => w.partner))
      } else if (name === 'Juggler') {
        view('Follow', walkers.findIndex(w => w.p.juggler))
      } else if (name === 'Smoker') {
        view('Follow', walkers.findIndex(w => w.p.smoker))
      } else if (name === 'Walking frame') {
        view('Follow', walkers.findIndex(w => w.p.rollator))
      } else if (name === 'Kai') {
        view('Follow', walkers.findIndex(w => w.p.kai))
      } else if (name === 'Phone view') {
        view(name, walkers[follow]?.reader ? follow : walkers.findIndex((w) => w.reader))
      } else if (name === 'Sidewalk') {
        const index = walkers.findIndex((w) => w.reader)
        view(name, walkers[follow]?.reader && walkers[follow + 1]?.reader ? follow + 1 : index)
      } else
        view(
          name,
          ['Street view', 'Overhead'].includes(name)
            ? -1
            : name === 'Follow' && walkers[follow]?.reader
              ? 0
              : Math.max(0, follow),
        )
    },
  )
  el('realism').onclick = () => {
    const open = el('processing').hidden
    closeMenus()
    showGait(false)
    showHair(false)
    el('realism').setAttribute('aria-expanded', String(open))
    el('processing').hidden = !open
  }
  el('scenario').onclick = () => {
    const open = el('scenarios').hidden
    closeMenus()
    showGait(false)
    showHair(false)
    el('scenario').setAttribute('aria-expanded', String(open))
    el('scenarios').hidden = !open
  }
  el('automatic').onclick = () => {
    automatic = !automatic
    el('automatic').setAttribute('aria-checked', String(automatic))
    for (const w of walkers) w.automatic = automatic
  }
  const events = { call: 'Phone call', ...actions, pass: 'Near miss', around: 'Walk around', talk: 'Walk & talk' }
  const icons = {
    phone: Smartphone,
    around: Route,
    look: Eye,
    pickup: ArrowUpFromLine,
    pass: UsersRound,
    talk: MessagesSquare,
    call: PhoneCall,
  }
  function direct(key: keyof typeof events) {
    if (key === 'call') {
      const other = walkers[follow]?.callSide === -1 ? 1 : -1
      return walkers.find((w) => w.callSide === other)
    }
    if (key === 'talk') return walkers.find((w) => w.pairSide === 1)
    if (key === 'pass') return closePass(walkers, follow)
    if (key === 'around') return walkAround(walkers, follow)
    const selected = walkers[follow]
    const subject =
      selected && !selected.p.rollator && !selected.p.runner && !selected.station && !selected.dialogue
        ? selected
        : (walkers.find((w) => w.canStop && !w.action && !w.peer && Math.abs(w.now.d) < 3.4) ??
          walkers[0])
    subject.request(key)
    return subject
  }
  for (const key of Object.keys(events) as (keyof typeof events)[]) {
    const option = document.createElement('button')
    option.id = key
    option.append(icon(icons[key]), events[key])
    option.onclick = () => {
      const subject = direct(key)
      if (subject) {
        // Keep a chosen close-up while directing a reaction. All other
        // views frame the interaction and the footwork together.
        const portrait = mode === 'Portrait' && key !== 'talk'
        if (!portrait || subject.id !== follow) view(portrait ? 'Portrait' : 'Follow', subject.id)
        if (key === 'call' && portrait) angle = subject.callSide * 0.8
        if (!portrait && key === 'pass') {
          distance = 5.52
          pitch = 0.54
          angle = -0.81
        }
        if (!portrait && key === 'around') {
          pitch = 0.42
          angle = -1.1
          distance = 5.78
        }
        if (!portrait && key === 'phone') {
          pitch = 0.19
          angle = -0.65
          distance = 4.35
        }
        if (!portrait && key === 'pickup') {
          pitch = 0.29
          angle = -1.16
          distance = 4.66
        }
        togglePlay(true)
      }
      closeMenus()
      el('scenario').focus({ preventScroll: true })
    }
    el('automatic').before(option)
  }
  el('prev').onclick = () => changePerson(-1)
  el('next').onclick = () => changePerson(1)
  el('exit').onclick = () => view('Street view')
  el('play').onclick = () => togglePlay()
  el('regenerate').onclick = regenerate
  el('bones').onclick = toggleBones
  el('paths').onclick = togglePaths
  el('help').onclick = () => dialog.showModal()
  el('close').onclick = () => dialog.close()
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close()
  }
  el('expand').onclick = async () => {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  }
  if (!document.fullscreenEnabled) el('expand').hidden = true
  document.onfullscreenchange = () => {
    el('expand').replaceChildren(icon(document.fullscreenElement ? Minimize : Maximize))
    el('expand').title = document.fullscreenElement ? 'Exit full screen (F)' : 'Full screen (F)'
    el('expand').setAttribute('aria-label', el('expand').title)
  }
  document.addEventListener('pointerdown', (e) => {
    if (!(e.target as HTMLElement).closest('.drop')) closeMenus()
  })
  document.addEventListener('keydown', (e) => {
    if (dialog.open || e.altKey || e.ctrlKey || e.metaKey) return
    const key = e.key.toLowerCase()
    if (key === ' ' && e.target instanceof HTMLElement && e.target.closest('#scenarios, #effects, #hair, #hairPanel')) return
    if (e.target instanceof HTMLInputElement && key.startsWith('arrow')) return
    if (key === 'escape') {
      if (document.querySelector('.options:not([hidden])')) closeMenus()
      else if (!el('hairPanel').hidden) showHair(false)
      else if (!el('gait').hidden) showGait(false)
      else view('Street view')
    } else if (key === ' ') {
      e.preventDefault()
      togglePlay()
    } else if (key === '.') {
      togglePlay(false)
      rate += 1 / 30
      dirty = true
    } else if (key === 'r') regenerate()
    else if (key === 'h' && !el('hair').hidden) el('hair').click()
    else if (key === 'b') toggleRealism()
    else if (key === 'm' && !e.repeat) sound.click()
    else if (key === 's') toggleBones()
    else if (key === 'p' && !e.repeat) togglePaths()
    else if (key === 'f') el('expand').click()
    else if (key === '?') dialog.showModal()
    else if (key === 'arrowright' || key === 'arrowleft') changePerson(key === 'arrowright' ? 1 : -1)
    else if (key === 'g') view('Follow', walkers.findIndex(w => w.p.juggler))
    else if (key === 'w') view('Follow', walkers.findIndex(w => w.p.rollator))
    else if (key === 'j') view('Follow', walkers.findIndex(w => w.p.kai))
    else if (key === '0') view('Portrait', walkers.findIndex(w => w.p.face === 8))
    else if (/^[1-9]$/.test(key)) select(+key - 1)
  })
  const pointers = new Map<number, T.Vector2>()
  let moved = 0
  const pinch = () => {
    const [a, b] = [...pointers.values()]
    return a.distanceTo(b)
  }
  function zoom(f: number) {
    const min = follow < 0 ? 3.5 : mode === 'Phone view' ? 0.28 : 0.61
    distance = clamp(distance * f, min, mode === 'Overhead' ? 72 : 32)
    dirty = true
  }
  canvas.onwheel = (e) => {
    e.preventDefault()
    zoom(Math.exp(e.deltaY * 0.0012))
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, new T.Vector2(e.clientX, e.clientY))
    moved = pointers.size === 1 ? 0 : 10
  }
  const ray = new T.Raycaster()
  function hit(x: number, y: number) {
    ray.setFromCamera(new T.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera)
    let best = Infinity,
      id = -1
    actors.forEach((actor, i) => {
      const dist = actor.hit(ray.ray)
      if (dist < best) {
        best = dist
        id = i
      }
    })
    return id
  }
  canvas.onpointermove = (e) => {
    const last = pointers.get(e.pointerId)
    if (!last) {
      canvas.style.cursor = hit(e.clientX, e.clientY) < 0 ? 'grab' : 'pointer'
      return
    }
    if (pointers.size === 2) {
      const old = pinch()
      last.set(e.clientX, e.clientY)
      zoom(old / Math.max(1, pinch()))
    } else {
      const dx = e.clientX - last.x,
        dy = e.clientY - last.y
      moved += Math.hypot(dx, dy)
      angle -= dx * 0.006
      pitch = clamp(pitch + dy * 0.005, -0.085, 1.54)
      last.set(e.clientX, e.clientY)
      canvas.style.cursor = 'grabbing'
      dirty = true
    }
  }
  canvas.onpointerup = (e) => {
    pointers.delete(e.pointerId)
    canvas.style.cursor = 'grab'
    if (moved < 6) {
      const id = hit(e.clientX, e.clientY)
      if (id >= 0) select(id)
      else if (follow >= 0) view('Street view')
    }
  }
  canvas.onpointercancel = (e) => pointers.delete(e.pointerId)
  regenerate()
  view('Street view')
  togglePlay(!matchMedia('(prefers-reduced-motion: reduce)').matches)
  el('status').hidden = true
  let previous = performance.now()
  const step = 1 / 120
  function draw(time: number) {
    const elapsed = (time - previous) / 1000
    const dt = clamp(elapsed, 0, 0.1)
    previous = time
    if (!playing && !dirty) {
      if (accumulating) renderFrame()
      return
    }
    if (!playing) realism.reset()
    if (playing) {
      if (resolution.sample(elapsed)) resizeBuffer()
      rate += dt * speed
    }
    // Also consume the fractional tick so slow motion advances every display frame.
    while (rate > 0) {
      const slice = Math.min(rate, step)
      if (automatic && walkers[0].time >= encounterAt) {
        closePass(walkers, -1)
        encounterAt = walkers[0].time + 13 + 9 * walkers[walkers[0].count % walkers.length].p.phase
      }
      for (const w of walkers) w.tick(slice, walkers)
      rate -= slice
    }
    updateActivity()
    actors[follow]?.update(skeleton)
    positionCamera(dt)
    ambience.frame(camera, look, walkers)
    if (paths?.group.visible) paths.update(walkers, camera)
    // Wide shots refresh the directional shadow at about 30 Hz. Shoe
    // contact shadows and visible animation still update on every frame.
    const shadowEvery = realism.settings.quality === 'High' || (follow >= 0 && distance < 1.8) ? 0 : 31
    if (!playing || renderer.shadowMap.needsUpdate || time - lastShadow >= shadowEvery) {
      renderer.shadowMap.needsUpdate = true
      lastShadow = time
    }
    renderFrame()
  }
  function renderFrame() {
    accumulating = realism.render(
      scene, camera, camera.position.distanceTo(look), skeleton, !playing && !dirty, actors[follow]?.face,
    )
  }
  canvas.addEventListener('webglcontextrestored', refreshEffects)
  renderer.setAnimationLoop(draw)
}
start().catch((e) => {
  el('status').textContent = 'Unable to load Stride. Check WebGL 2 and reload.'
  console.error(e)
})
