function icon(glyph) {
  function ConsoleIcon({ size = 20 }) {
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false" className="console-icon">
      <use href={`/console-icons.svg#${glyph}`} />
    </svg>
  }
  return ConsoleIcon
}

export const Activity = icon('line-chart-fill')
export const AppWindow = icon('layout-masonry-fill')
export const ArrowDownToLine = icon('download-2-fill')
export const Check = icon('helium-check')
export const ChevronLeft = icon('helium-left')
export const ChevronRight = icon('helium-right')
export const ChevronsUpDown = icon('arrow-up-down-fill')
export const CircleCheck = icon('checkbox-circle-fill')
export const CircleHelp = icon('helium-info')
export const CodeXml = icon('terminal-box-fill')
export const Copy = icon('file-copy-fill')
export const Ellipsis = icon('more-fill')
export const FileList = icon('helium-activity')
export const History = icon('helium-clock')
export const KeyRound = icon('key-2-fill')
export const LayoutDashboard = icon('dashboard-fill')
export const Laptop = icon('macbook-fill')
export const Package = icon('helium-misc')
export const Palette = icon('palette-fill')
export const PanelLeft = icon('side-bar-fill')
export const Plus = icon('helium-plus')
export const RotateCcw = icon('helium-reset')
export const Search = icon('helium-search')
export const ShieldCheck = icon('shield-check-fill')
export const Upload = icon('upload-2-fill')
export const X = icon('helium-close')
