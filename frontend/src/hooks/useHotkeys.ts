import { useEffect, useRef } from 'react'
import { HOTKEYS } from '../hotkeys'

export function isFormField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

export interface HotkeyActions {
  onIncident: () => void
  onTraffic: () => void
  onDetour: () => void
  onUndo: () => void
  onClear: () => void
}

/** Q, T, and Esc. Shift and Ctrl stay on the mouse gesture, not on keydown. */
export function useHotkeys(actions: HotkeyActions) {
  const actionsRef = useRef(actions)
  actionsRef.current = actions

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.repeat) return
      if (isFormField(event.target) || isFormField(document.activeElement)) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
        event.preventDefault()
        actionsRef.current.onUndo()
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key.toLowerCase() === HOTKEYS.incident) {
        event.preventDefault()
        actionsRef.current.onIncident()
        return
      }
      if (event.key.toLowerCase() === HOTKEYS.traffic) {
        event.preventDefault()
        actionsRef.current.onTraffic()
        return
      }
      if (event.key.toLowerCase() === HOTKEYS.detour) {
        event.preventDefault()
        actionsRef.current.onDetour()
        return
      }
      if (event.key === HOTKEYS.clear) {
        event.preventDefault()
        actionsRef.current.onClear()
      }
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
