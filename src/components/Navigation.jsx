import { useLayoutEffect, useRef, useState } from 'react'
import { Palette } from '../icons'

export function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    document.querySelector('meta[name="theme-color"]').content = dark ? '#030406' : '#f6f9ff'
    try { localStorage.setItem('lc-appearance', dark ? 'dark' : 'light') } catch {}
  }, [dark])
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode'
  return <button type="button" className="icon-button" aria-label={label} title={label} onClick={() => setDark(!dark)}>
    <Palette size={18} />
  </button>
}

export function SectionTabs({ label, tabs, active, onSelect }) {
  const bar = useRef(null)
  const marker = useRef(null)
  const from = useRef(null)
  useLayoutEffect(() => {
    const nav = bar.current
    const tab = nav.querySelector('[aria-current]')
    if (!tab) return
    const place = () => {
      const x = tab.offsetLeft
      const width = tab.offsetWidth
      const line = marker.current
      line.style.width = width + 'px'
      line.style.left = x + 'px'
      const previous = from.current
      from.current = null
      line.getAnimations().forEach(animation => animation.cancel())
      if (previous && width && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        line.animate([{ transform: 'translateX(' + (previous.x - x) + 'px) scaleX(' + previous.width / width + ')' },
          { transform: 'none' }], { duration: 200, easing: getComputedStyle(nav).getPropertyValue('--ease-out') })
      }
      if (x < nav.scrollLeft || x + width > nav.scrollLeft + nav.clientWidth) {
        nav.scrollLeft = x - (nav.clientWidth - width) / 2
      }
    }
    place()
    let barWidth = nav.clientWidth
    const observer = new ResizeObserver(() => {
      if (barWidth !== nav.clientWidth || marker.current.offsetLeft !== tab.offsetLeft || marker.current.offsetWidth !== tab.offsetWidth) {
        barWidth = nav.clientWidth
        place()
      }
    })
    observer.observe(nav)
    for (const item of nav.children) observer.observe(item)
    return () => observer.disconnect()
  }, [active])
  function select(event, id) {
    if (id !== active && event.detail && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const box = marker.current.getBoundingClientRect()
      from.current = { x: box.left - bar.current.getBoundingClientRect().left + bar.current.scrollLeft, width: box.width }
    }
    onSelect?.(id)
  }
  return <nav ref={bar} className="section-tabs" aria-label={label}>
    {tabs.map(([id, name]) => {
      const Item = onSelect ? 'button' : 'a'
      return <Item key={id} href={onSelect ? undefined : '#' + id} aria-current={active === id ? 'page' : undefined}
        onClick={event => select(event, id)}>{name}</Item>
    })}
    <i ref={marker} aria-hidden="true" />
  </nav>
}
