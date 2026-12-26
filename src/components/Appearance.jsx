import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Check, Moon, Palette, Sun, Waves } from '../icons'

const colors = ['Ocean', 'Indigo', 'Violet', 'Rose', 'Amber', 'Mint']
const dashboards = ['Still', 'Animated', 'Simple']

function usePreference(key, options) {
  const [value, setValue] = useState(() => {
    try {
      const saved = localStorage.getItem(key)
      if (options.includes(saved)) return saved
    } catch {}
    return options[0]
  })
  return [value, next => {
    setValue(next)
    try { localStorage.setItem(key, next) } catch {}
  }]
}

export function Appearance({ landing = false, dashboard = false }) {
  const id = useId()
  const trigger = useRef(null)
  const panel = useRef(null)
  const [mode, setMode] = usePreference('lc-appearance', ['dark', 'light'])
  const [color, setColor] = usePreference('lc-color', colors)
  const [surface, setSurface] = usePreference('lc-dashboard', dashboards)
  const [motion, setMotion] = usePreference('lc-ripples', ['on', 'off'])
  const simple = dashboard && surface === 'Simple'
  const dark = simple || mode === 'dark'
  const moving = (landing && motion === 'on') || (dashboard && surface === 'Animated')

  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', dark)
    root.toggleAttribute('data-simple', simple)
    root.toggleAttribute('data-ripples', moving)
    if (color === 'Ocean') delete root.dataset.palette
    else root.dataset.palette = color
    document.querySelector('meta[name="theme-color"]').content = simple ? '#000000' : dark ? '#080c11' : '#f3f8fb'
  }, [dark, simple, color, moving])

  // A native popover is in the top layer, outside the header's layout.
  useLayoutEffect(() => {
    const button = trigger.current
    const menu = panel.current
    const position = () => {
      const rect = button.getBoundingClientRect()
      if (rect.bottom <= 0 && menu.matches(':popover-open')) {
        menu.hidePopover()
        return
      }
      menu.style.setProperty('--viewport-width', document.documentElement.clientWidth + 'px')
      menu.style.setProperty('--trigger-x', (rect.left + rect.width / 2) + 'px')
      menu.style.setProperty('--trigger-bottom', rect.bottom + 'px')
    }
    const stop = () => {
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position)
    }
    const update = event => {
      if (event.newState !== 'open') return stop()
      position()
      window.addEventListener('resize', position)
      window.addEventListener('scroll', position, { passive: true })
    }
    menu.addEventListener('beforetoggle', update)
    return () => {
      stop()
      menu.removeEventListener('beforetoggle', update)
    }
  }, [])

  const label = dark ? 'Switch to light mode' : 'Switch to dark mode'
  const toggleMode = () => setMode(dark ? 'light' : 'dark')
  const modeIcon = dark ? <Sun size={18} /> : <Moon size={18} />

  return <div className="appearance">
    {!simple && <button type="button" className="icon-button quick-mode" aria-label={label} title={label}
      onClick={toggleMode}>{modeIcon}</button>}
    <button ref={trigger} type="button" className="icon-button palette-trigger" aria-label="Appearance" title="Appearance" popoverTarget={id}>
      <Palette size={18} aria-hidden="true" />
    </button>
    <div ref={panel} id={id} popover="auto" className="appearance-menu" role="group" aria-label="Appearance settings">
      <fieldset aria-label="Interface color">
        <div className="color-options">{colors.map(name =>
          <label key={name} data-palette={name}>
            <input type="radio" name={id + '-color'} aria-label={name} value={name} checked={color === name} onChange={() => setColor(name)} />
            <span className="color-sample" aria-hidden="true">{color === name && <Check size={14} strokeWidth={3} />}</span>
          </label>
        )}</div>
      </fieldset>
      {dashboard && <fieldset className="dashboard-options">
        <legend>Dashboard background</legend>
        <div>{dashboards.map(name =>
          <label key={name}>
            <input type="radio" name={id + '-dashboard'} value={name} checked={surface === name}
              onChange={() => setSurface(name)} />
            {name}
          </label>
        )}</div>
        {simple && <p>Simple uses a black background and solid panels.</p>}
        {surface === 'Animated' && <p className="motion-note">Motion is paused by your display settings.</p>}
      </fieldset>}
      {landing && <label className="ripple-option"><Waves size={17} aria-hidden="true" />Animate ripples
        <input type="checkbox" role="switch" checked={motion === 'on'} onChange={e => setMotion(e.target.checked ? 'on' : 'off')} />
      </label>}
      {!simple && <button type="button" className="menu-mode" onClick={toggleMode}>{label}{modeIcon}</button>}
    </div>
  </div>
}
