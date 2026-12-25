function icon(glyph) {
  function ConsoleIcon({ size = 20 }) {
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false" className="console-icon">
      <use href={`/console-icons.svg#${glyph}`} />
    </svg>
  }
  return ConsoleIcon
}

export const Activity = icon('line-chart-line')
export const AppWindow = icon('layout-masonry-line')
export const ArrowDownToLine = icon('download-2-line')
export const BookOpen = icon('book-open-line')
export const Check = icon('check-fill')
export const ChevronLeft = icon('arrow-left-s-line')
export const ChevronRight = icon('arrow-right-s-line')
export const ChevronsUpDown = icon('arrow-up-down-line')
export const CircleCheck = icon('checkbox-circle-line')
export const CircleHelp = icon('information-line')
export const CodeXml = icon('terminal-box-line')
export const Copy = icon('file-copy-line')
export const Ellipsis = icon('more-line')
export const FileList = icon('file-list-3-line')
export const Flash = icon('flashlight-line')
export const History = icon('history-line')
export const KeyRound = icon('key-2-line')
export const LayoutDashboard = icon('dashboard-line')
export const Laptop = icon('macbook-line')
export const Package = icon('archive-stack-line')
export const Palette = icon('palette-line')
export const PanelLeft = icon('side-bar-line')
export const Plus = icon('add-fill')
export const RotateCcw = icon('refresh-line')
export const Search = icon('search-line')
export const ShieldCheck = icon('shield-check-line')
export const Upload = icon('upload-2-line')
export const X = icon('close-fill')
