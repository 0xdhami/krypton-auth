function icon(glyph) {
  function ConsoleIcon({ size = 20 }) {
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false" className="console-icon">
      <use href={`/console-icons.svg#${glyph}`} />
    </svg>
  }
  return ConsoleIcon
}

export const Activity = icon('wave-square')
export const OverviewTiles = icon('th-large')
export const AnalyticsBars = icon('chart-simple')
export const AppWindow = icon('layer-group')
export const ArrowDownToLine = icon('download')
export const Check = icon('check')
export const ChevronDown = icon('chevron-down')
export const ChevronLeft = icon('chevron-left')
export const ChevronRight = icon('chevron-right')
export const ChevronsUpDown = icon('unsorted')
export const CircleCheck = icon('circle-check')
export const CircleHelp = icon('info-circle')
export const CodeXml = icon('terminal')
export const Copy = icon('clone')
export const Customer = icon('user-large')
export const Ellipsis = icon('ellipsis-h')
export const FileList = icon('rectangle-list')
export const History = icon('history')
export const KeyRound = icon('key')
export const LayoutDashboard = icon('window-maximize')
export const Laptop = icon('display')
export const Package = icon('box-open')
export const Palette = icon('circle-half-stroke')
export const PanelLeft = icon('table-columns')
export const Plus = icon('plus')
export const RotateCcw = icon('rotate-right')
export const Search = icon('search')
export const ShieldCheck = icon('shield-halved')
export const ShoppingBag = icon('shopping-bag')
export const Upload = icon('upload')
export const X = icon('xmark')
export const LicenseTicket = icon('ticket-simple')
export const LicenseCertificate = icon('certificate')
export const AppStack = icon('boxes-stacked')
export const DeviceChip = icon('microchip')
