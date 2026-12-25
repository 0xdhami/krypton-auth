export function Brand({ href = '/' }) {
  return <a className="brand" href={href}>
    <img className="brand-mark" src="/krypton-mark.svg" alt="" width="32" height="32" />
    <strong>Krypton Auth</strong>
  </a>
}
