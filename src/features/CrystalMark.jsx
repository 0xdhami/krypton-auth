import { useRef, useState } from 'react'

const outline = [[-166,-190],[-60,-190],[-60,-33],[70,-190],[202,-190],[43,-7],[194,190],[59,190],[-60,27],[-60,190],[-166,190]]
const colors = {
  body: ['#031e96','#2463ff','#95d2ff','#0b36de','#061055','#124ce6','#90c8ff','#0e3ac6'],
  edge: ['#c3ebff','#467bff','#eafcff','#70bfff','#1e4cff','#8ad6ff','#3360ff','#d4f5ff'],
  core: ['#073ddf','#1251e4','#143385','#00124e','#02103e','#1133a7','#001278','#397cff'],
  shine: ['#a8daff00','#5598ff00','#9adaff4a','#d5f6ff05','#81caff00','#8fc8ff24','#d8fdff00'],
}

const restingYaw = .3973 * 180 / Math.PI
const pitch = .2653, roll = .095
const unit = 190 / .86
const camera = 6.294 * unit

export function CrystalMark() {
  const [angle, setAngle] = useState(restingYaw)
  const drag = useRef(null)
  const [paused, setPaused] = useState(false)
  const yaw = angle * Math.PI / 180
  // Rotate the italic outline around Y, X and Z before projecting each glass layer.
  const project = z => outline.map(([x,y]) => {
    const u = x - .36 * y
    const a = u * Math.cos(yaw) + z * Math.sin(yaw)
    const depth = z * Math.cos(yaw) - u * Math.sin(yaw)
    const b = -y * Math.cos(pitch) - depth * Math.sin(pitch)
    const scale = camera / (camera + y * Math.sin(pitch) - depth * Math.cos(pitch))
    return [(a * Math.cos(roll) - b * Math.sin(roll)) * scale,
      -(a * Math.sin(roll) + b * Math.cos(roll)) * scale]
  }).join(' ')
  return <div className="crystal-stage" data-paused={paused}>
    <svg viewBox="-285 -282 590 564" role="slider" aria-label="Rotate Krypton emblem" tabIndex={0}
      aria-valuemin="-48" aria-valuemax="48" aria-valuenow={Math.round(angle)} aria-valuetext={Math.round(angle) + ' degrees'}
      onPointerDown={e => {
        drag.current = {start: e.clientX, angle}
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const rect = e.currentTarget.getBoundingClientRect()
        setAngle(Math.max(-48, Math.min(48, Math.round(drag.current.angle + 140*(e.clientX - drag.current.start)/rect.width))))
      }}
      onKeyDown={e => {
        const next = {ArrowLeft: angle-6, ArrowRight: angle+6, ArrowUp: angle+6, ArrowDown: angle-6, Home:-48, End:48, Escape:restingYaw}[e.key]
        if (next != null) { e.preventDefault(); setAngle(Math.min(48,Math.max(-48,next))) }
      }}>
      <defs>
        {Object.entries(colors).map(([id,ramp]) => <linearGradient key={id} id={'k-'+id}
          x1="0%" y1="0%" x2={id === 'shine' ? 0.52 + angle/200 : .82} y2={id === 'edge' ? .3 : 1}>
          {ramp.map((color,i) => <stop key={i} offset={i/(ramp.length-1)} stopColor={color} />)}
        </linearGradient>)}
        <polygon id="k-front" points={project(31)} />
        <clipPath id="k-clip"><use href="#k-front" /></clipPath>
        <filter id="k-soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="12" /></filter>
        <filter id="k-halo" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3" /></filter>
      </defs>
      <g strokeLinejoin="round">
        {Array.from({length: 32},(_,i) => <polygon key={i} points={project(i*2-31)}
          fill="url(#k-body)" stroke={i%16 < 2 ? 'url(#k-edge)' : 'url(#k-body)'} strokeWidth={i%16 === 0 ? 8 : 7} />)}
        <use href="#k-front" fill="url(#k-core)" stroke="url(#k-edge)" strokeWidth="9"/>
        <g clipPath="url(#k-clip)">
          <use href="#k-front" fill="none" stroke="url(#k-body)" strokeWidth="49" filter="url(#k-soft)" />
          <use href="#k-front" fill="none" stroke="url(#k-edge)" strokeWidth="19" opacity=".7" filter="url(#k-halo)"/>
          <use href="#k-front" fill="url(#k-shine)" stroke="#113fdb" strokeWidth="9" opacity=".8" />
          <path d={`M -320 ${150+angle} L 240 ${-245+angle} L 225 ${-175+angle} Z`} fill="#b8e1ff" opacity=".25" filter="url(#k-soft)" />
          <use href="#k-front" fill="none" stroke="url(#k-edge)" strokeWidth="3" />
        </g>
        <use href="#k-front" fill="none" stroke="#f1fbff" strokeWidth="1" opacity=".8" />
      </g>
    </svg>
    <button type="button" className="motion-control" aria-label={paused ? 'Play logo motion' : 'Pause logo motion'}
      onClick={() => setPaused(!paused)}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d={paused ? 'M4 2L14 8L4 14Z' : 'M3 2H6V14H3ZM10 2H13V14H10Z'} />
      </svg>
    </button>
  </div>
}
