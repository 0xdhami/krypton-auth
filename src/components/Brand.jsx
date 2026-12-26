export function Brand({ href = '/' }) {
  return <a className="brand" href={href} aria-label="Krypton Auth">
    <svg className="brand-initial" viewBox="0 0 36 38" fill="var(--brand-blue, #008dff)" aria-hidden="true">
      <path d="M0 5L9 0V33L0 38Z" />
      <path fill="var(--brand-cyan, #00bddd)" d="M11 16L24 1H36L11 29Z" />
      <path d="M16 26L22 19L36 37H24Z" opacity=".92" />
    </svg>
    <span>Krypton <span className="brand-auth">Auth</span></span>
  </a>
}
