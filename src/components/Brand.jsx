export function Brand({ href = '/' }) {
  return <a className="brand" href={href} aria-label="Krypton Auth">
    <svg className="brand-initial" viewBox="0 0 30 34" fill="currentColor" aria-hidden="true">
      <path d="M0 0H6.5V34H0Z" />
      <path d="M6 15.8 20.8 0H29.5L6 24.5Z" />
      <path d="M11.2 17 15.8 12.2 30 34H21.9Z" />
    </svg><span className="sr-only">K</span>rypton <span className="brand-auth">Auth</span>
  </a>
}
