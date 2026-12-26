import { useLayoutEffect, useRef } from 'react'

export function SectionTabs({ label, tabs, active, onSelect }) {
  const bar = useRef(null)
  const marker = useRef(null)
  const from = useRef(null)
  useLayoutEffect(() => {
    const nav = bar.current
    const tab = nav.querySelector('[aria-current]')
    if (!tab) return
    const showEdges = () => {
      const remaining = nav.scrollWidth - nav.clientWidth - nav.scrollLeft
      nav.toggleAttribute('data-more-left', nav.scrollLeft > 1)
      nav.toggleAttribute('data-more-right', remaining > 1)
    }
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
      if (x < nav.scrollLeft + 16 || x + width > nav.scrollLeft + nav.clientWidth - 16) {
        nav.scrollLeft = x - (nav.clientWidth - width) / 2
      }
      showEdges()
    }
    nav.addEventListener('scroll', showEdges, { passive: true })
    place()
    let barWidth = nav.clientWidth
    const observer = new ResizeObserver(() => {
      if (barWidth !== nav.clientWidth || marker.current.offsetLeft !== tab.offsetLeft || marker.current.offsetWidth !== tab.offsetWidth) {
        barWidth = nav.clientWidth
        place()
      } else showEdges()
    })
    observer.observe(nav)
    for (const item of nav.children) observer.observe(item)
    return () => {
      observer.disconnect()
      nav.removeEventListener('scroll', showEdges)
    }
  }, [active])
  function select(event, id) {
    if (id !== active && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const box = marker.current.getBoundingClientRect()
      from.current = { x: box.left - bar.current.getBoundingClientRect().left + bar.current.scrollLeft, width: box.width }
    }
    onSelect?.(id)
  }
  return <nav ref={bar} className="section-tabs" aria-label={label}>
    {tabs.map(([id, name, compact]) => {
      const Item = onSelect ? 'button' : 'a'
      return <Item key={id} href={onSelect ? undefined : '#' + id} aria-current={active === id ? 'page' : undefined}
        aria-label={compact ? name : undefined} onClick={event => select(event, id)}>
        {compact ? <><span className="tab-long">{name}</span><span className="tab-short">{compact}</span></> : name}
      </Item>
    })}
    <i ref={marker} aria-hidden="true" />
  </nav>
}
