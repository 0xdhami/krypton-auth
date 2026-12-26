import { useId, useState } from 'react'

const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

export function ActivationPlot({ points, labelText = 'device activations' }) {
  const id = useId()
  const [cursor, setCursor] = useState(null)
  const last = points.length - 1
  const peak = Math.max(0, ...points.map(p => p.count))
  const scale = Math.max(4, Math.ceil(peak / 4) * 4)
  const x = i => 100 * i / Math.max(last, 1)
  const y = i => 100 - points[i].count * 100 / scale
  const selected = Math.min(cursor ?? last, last)
  const path = points.map((_, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(i)).join(' ')
  const ticks = [scale, scale * .75, scale / 2, scale / 4, 0]
  const label = i => date.format(points[i].day) + ' · ' + points[i].count.toLocaleString()
  function inspect(event) {
    const box = event.currentTarget.getBoundingClientRect()
    setCursor(Math.max(0, Math.min(last, Math.round((event.clientX - box.left) / box.width * last))))
  }
  return <div className="chart">
    <div className="chart-y" aria-hidden="true">{ticks.map(tick => <span key={tick}>{tick}</span>)}</div>
    <div className="plot">
      <div className="gridlines" aria-hidden="true">{ticks.map(tick => <i key={tick} />)}</div>
      {!peak ? <p className="chart-empty">No {labelText} in this period</p> :
        <div className="plot-track" role="slider" tabIndex={0} aria-label={'Daily ' + labelText}
          aria-valuemin={0} aria-valuemax={last} aria-valuenow={selected} aria-valuetext={label(selected)}
          onPointerDown={inspect} onPointerMove={inspect} onPointerLeave={() => setCursor(null)}
          onFocus={() => setCursor(i => i ?? last)} onBlur={() => setCursor(null)}
          onKeyDown={event => {
            const next = { ArrowLeft: selected-1, ArrowRight: selected+1, ArrowDown: selected-1, ArrowUp: selected+1, Home: 0, End: last }[event.key]
            if (next != null) { event.preventDefault(); setCursor(Math.min(last, Math.max(0, next))) }
            if (event.key === 'Escape') setCursor(null)
          }}>
          <svg key={last} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs><linearGradient id={id} x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".27" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".015" />
            </linearGradient></defs>
            <path d={path+' L100 100 L0 100 Z'} fill={'url(#'+id+')'} />
            <path d={path} fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
          </svg>
          <span className="plot-point" style={{left:x(selected)+'%',top:y(selected)+'%'}} />
          {cursor !== null && <>
            <span className="plot-guide" style={{left:x(selected)+'%'}} />
            <span className="plot-value" style={{left:'clamp(4.5rem, '+x(selected)+'%, 100% - 4.5rem)'}}>{label(selected)}</span>
          </>}
        </div>}
      {last > 0 && <div className="plot-dates" aria-hidden="true">{[0, .25, .5, .75, 1].map(fraction =>
        <span key={fraction} style={{left: x(Math.round(last * fraction))+'%'}}>{date.format(points[Math.round(last * fraction)].day)}</span>)}</div>}
    </div>
  </div>
}
