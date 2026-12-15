import type { ActiveTool } from './types'

export const toolLabel: Record<ActiveTool, string> = {
  none: '없음',
  autoRoute: '자동 경로',
  manualRoute: '수동 경로',
  incident: '공사/사고',
  traffic: '교통량',
}

/** Change the keys here. The hook and the hint both read this file. */
export const HOTKEYS = {
  incident: 'q',
  traffic: 't',
  clear: 'Escape',
  autoRouteModifier: 'Shift',
  manualRouteModifier: 'Control',
} as const

export const HOTKEY_HINTS = [
  { keys: 'Shift + 드래그', label: '자동 경로 · 300m' },
  { keys: 'Ctrl + 클릭', label: '수동 경로 · 300m' },
  { keys: 'Q', label: '공사/사고' },
  { keys: 'T', label: '교통량' },
  { keys: 'Esc', label: '해제' },
] as const
