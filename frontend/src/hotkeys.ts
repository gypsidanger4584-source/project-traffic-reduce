import type { ActiveTool } from './types'

export const toolLabel: Record<ActiveTool, string> = {
  none: '없음',
  autoRoute: '자동 경로',
  manualRoute: '수동 경로',
  incident: '공사/정체',
  traffic: '교통량',
  detour: '우회',
}

/** Change the keys here. The hook and the hint both read this file. */
export const HOTKEYS = {
  incident: 'q',
  traffic: 't',
  detour: 'd',
  clear: 'Escape',
  autoRouteModifier: 'Shift',
  manualRouteModifier: 'Control',
} as const

export const HOTKEY_HINTS = [
  { keys: 'Shift + 드래그', label: '출발-도착 경로' },
  { keys: 'Ctrl + 클릭', label: '수동 경로' },
  { keys: 'Q', label: '공사/정체' },
  { keys: 'D', label: '우회 시작-끝' },
  { keys: 'D + Shift + 드래그', label: '범위 안 우회' },
  { keys: 'T', label: '교통량' },
  { keys: 'Ctrl + Z', label: '되돌리기' },
  { keys: 'Esc', label: '해제' },
] as const
