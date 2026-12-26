import {
  Activity, LayoutGrid, ChartNoAxesColumn, PanelsTopLeft, Download, Check, ChevronDown, ChevronLeft,
  ChevronRight, ChevronsUpDown, CircleCheck, CircleHelp, CodeXml, Copy, Users, Ellipsis,
  ListFilter, History, KeyRound, LayoutDashboard, Monitor, Package, Sun, Moon, Palette, Waves, PanelLeft,
  Plus, RotateCcw, Search, ShieldCheck, ShoppingBag, Upload, X, Ticket, BadgeCheck, Layers3, Cpu,
  ArrowRight, ArrowUpRight, Menu, Play, Eye, EyeOff, Inbox, Terminal, Clock3, Boxes,
} from 'lucide-react'

const icon = Glyph => function Icon({ size = 20, className = '', ...props }) {
  return <Glyph size={size} strokeWidth={1.8} aria-hidden="true" focusable="false"
    className={`console-icon ${className}`} {...props} />
}

export const OverviewTiles = icon(LayoutGrid)
export const AnalyticsBars = icon(ChartNoAxesColumn)
export const AppWindow = icon(PanelsTopLeft)
export const ArrowDownToLine = icon(Download)
export const Customer = icon(Users)
export const FileList = icon(ListFilter)
export const Laptop = icon(Monitor)
export const LicenseTicket = icon(Ticket)
export const LicenseCertificate = icon(BadgeCheck)
export const AppStack = icon(Layers3)
export const DeviceChip = icon(Cpu)
export { Activity, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, CircleCheck,
  CircleHelp, CodeXml, Copy, Ellipsis, History, KeyRound, LayoutDashboard, Package, Sun, Moon, Palette, Waves,
  PanelLeft, Plus, RotateCcw, Search, ShieldCheck, ShoppingBag, Upload, X, ArrowRight, ArrowUpRight,
  Menu, Play, Eye, EyeOff, Inbox, Terminal, Clock3, Boxes }
