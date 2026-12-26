import { useEffect, useRef } from 'react'
import { initStudio } from './kryptonStudio'

export function CrystalMark() {
  const stage = useRef(null)
  useEffect(() => initStudio(stage.current), [])
  return <div className="crystal-stage" ref={stage}>
    <div className="crystal" aria-hidden="true">
      <img src="/krypton-glass.webp" alt="" width="1560" height="1560" draggable="false" fetchPriority="high" />
      <canvas />
    </div>
    <button className="rotate-logo" type="button" aria-label="Tilt the Krypton K by dragging or using the arrow keys. Press to shine." />
  </div>
}
