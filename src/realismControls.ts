import { budgets, defaults, type Quality, type RealismRenderer } from './realism'

const key = 'stride.realism.v1'
const el = (id: string) => document.getElementById(id)!
const ranges = [
  ['strength', 'Intensity', 0, 100, 1],
  ['exposure', 'Exposure', -1, 1, .05],
  ['shadows', 'Contact shading', 0, 100, 1],
  ['focus', 'Depth of field', 0, 100, 1],
  ['glow', 'Highlight glow', 0, 100, 1],
] as const

export function realismControls(renderer: RealismRenderer, refresh: () => void) {
  if (!renderer.supported) return () => {}
  el('effects').hidden = false
  const settings = renderer.settings
  let lastStrength = defaults.strength
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (Object.hasOwn(budgets, saved.quality)) settings.quality = saved.quality
    for (const [name, , min, max] of ranges) {
      const v = saved[name]
      if (Number.isFinite(v) && v >= min && v <= max) settings[name] = v
    }
  } catch { /* Storage may be disabled. */ }

  const sliders = ranges.map(([name, title, min, max, step]) => {
    const input = document.createElement('input')
    const label = document.createElement('label')
    const output = document.createElement('output')
    label.htmlFor = input.id = name
    label.append(title, output)
    input.type = 'range'
    input.min = String(min)
    input.max = String(max)
    input.step = String(step)
    input.oninput = () => {
      settings[name] = input.valueAsNumber
      if (name !== 'strength' && !settings.strength) settings.strength = lastStrength
      update()
    }
    el(name === 'strength' ? 'mix' : 'adjustments').append(label, input)
    return () => {
      const v = settings[name]
      input.value = String(v)
      output.value = name === 'exposure' ? (v > 0 ? '+' : '') + v.toFixed(2) + ' EV' : v + '%'
      input.setAttribute('aria-valuetext', output.value)
    }
  })
  for (const quality of Object.keys(budgets) as Quality[]) {
    const button = document.createElement('button')
    button.textContent = quality
    button.onclick = () => {
      settings.quality = quality
      settings.strength ||= lastStrength
      update()
    }
    el('quality').append(button)
  }
  function update() {
    const enabled = settings.strength > 0
    if (enabled) lastStrength = settings.strength
    el('enhance').setAttribute('aria-checked', String(enabled))
    el('realism').classList.toggle('enabled', enabled)
    el('compare').textContent = enabled ? 'Show original' : 'Show enhanced'
    for (const b of el('quality').children)
      b.setAttribute('aria-pressed', String(b.textContent === settings.quality))
    for (const sync of sliders) sync()
    refresh()
    try {
      localStorage.setItem(key, JSON.stringify(settings))
    } catch { /* Controls still work for this session. */ }
  }
  function toggle() {
    settings.strength = settings.strength ? 0 : lastStrength
    update()
  }
  el('enhance').onclick = el('compare').onclick = toggle
  el('restore').onclick = () => {
    Object.assign(settings, defaults)
    update()
  }
  update()
  return toggle
}
