import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { useHotkeys } from '../hooks/useHotkeys'
import { memoryEditorApi, type ManualClickResult } from '../services/editorApi'
import { clampSpan } from '../services/roadNetwork'
import type {
  ActiveTool,
  ControlMode,
  EditorMode,
  GeoPoint,
  Incident,
  OD,
  RoadEdit,
  RoadProperties,
  Scenario,
  TrafficProfile,
} from '../types'
import { emptyScenario } from './scenarioState'

interface EditorStore {
  scenario: ReturnType<typeof emptyScenario>
  activeTool: ActiveTool
  selectedRoad: RoadProperties | null
  selectedPoint: GeoPoint | null
  setEditorMode: (mode: EditorMode) => void
  setControlMode: (mode: ControlMode) => void
  setActiveTool: (tool: ActiveTool) => void
  setSelectedRoad: (road: RoadProperties | null) => void
  selectRoad: (road: RoadProperties | null, point: GeoPoint | null) => void
  clearRoad: (edgeKey: string) => void
  dropIncident: (edgeKey: string) => void
  addIncident: (incident: Incident) => void
  setTraffic: (traffic: TrafficProfile) => void
  upsertOd: (od: OD) => void
  upsertRoadEdit: (edit: RoadEdit) => void
  manualClick: (road: RoadProperties, point: GeoPoint) => ManualClickResult
  setDetour: (detour: Scenario['detour']) => void
  undo: () => void
  reset: () => void
  clear: () => void
  replaceScenario: (next: Scenario) => void
}

const EditorContext = createContext<EditorStore | null>(null)

export function EditorStoreProvider({ children }: { children: ReactNode }) {
  const [scenario, setScenario] = useState(emptyScenario)
  const scenarioRef = useRef(scenario)
  scenarioRef.current = scenario
  const [activeTool, setActiveTool] = useState<ActiveTool>('none')
  const [selectedRoad, setSelectedRoad] = useState<RoadProperties | null>(null)
  const [selectedPoint, setSelectedPoint] = useState<GeoPoint | null>(null)
  const history = useRef<Scenario[]>([])
  const update = useCallback((recipe: (prev: Scenario) => Scenario) => {
    setScenario((prev) => {
      const next = recipe(prev)
      if (next === prev) return prev
      history.current.push(prev)
      if (history.current.length > 40) history.current.shift()
      return next
    })
  }, [])
  const manualClick = useCallback((road: RoadProperties, point: GeoPoint) => {
    const next = memoryEditorApi.manualClick(scenarioRef.current, road, point)
    update(() => next.scenario)
    return next.result
  }, [update])
  const undo = useCallback(() => {
    const prev = history.current.pop()
    if (!prev) return
    setScenario(prev)
  }, [])
  const reset = useCallback(() => {
    setActiveTool('none')
    setSelectedRoad(null)
    setSelectedPoint(null)
    update(() => emptyScenario())
  }, [update])

  const clear = useCallback(() => {
    setActiveTool('none')
    setSelectedRoad(null)
    setSelectedPoint(null)
  }, [])

  useHotkeys({
    onIncident: () => setActiveTool('incident'),
    onTraffic: () => setActiveTool((tool) => (tool === 'traffic' ? 'none' : 'traffic')),
    onDetour: () => setActiveTool((tool) => (tool === 'detour' ? 'none' : 'detour')),
    onUndo: undo,
    onClear: clear,
  })

  const store = useMemo<EditorStore>(
    () => ({
      scenario,
      activeTool,
      selectedRoad,
      selectedPoint,
      setEditorMode: (mode) => update((prev) => ({ ...prev, editorMode: mode })),
      setControlMode: (mode) => update((prev) => ({ ...prev, controlMode: mode })),
      setActiveTool,
      setSelectedRoad,
      selectRoad: (road, point) => {
        setSelectedRoad(road)
        setSelectedPoint(point)
      },
      clearRoad: (edgeKey) => update((prev) => memoryEditorApi.clearRoad(prev, edgeKey)),
      dropIncident: (edgeKey) => update((prev) => memoryEditorApi.dropIncident(prev, edgeKey)),
      addIncident: (incident) =>
        update((prev) => {
          const span = clampSpan(
            incident.edgeIds,
            incident.point,
            incident.spanFrom?.meters ?? null,
            incident.spanTo?.meters ?? null,
            incident.limitFromM,
            incident.limitToM,
          )
          const next = span
            ? {
                ...incident,
                limitFromM: span.limitFromM,
                limitToM: span.limitToM,
                spanFrom: { roadName: incident.spanFrom?.roadName || span.name, meters: span.fromM },
                spanTo: { roadName: incident.spanTo?.roadName || span.name, meters: span.toM },
              }
            : incident
          return memoryEditorApi.addIncident(prev, next)
        }),
      setTraffic: (traffic) => update((prev) => memoryEditorApi.setTraffic(prev, traffic)),
      upsertOd: (od) => update((prev) => memoryEditorApi.upsertOd(prev, od)),
      upsertRoadEdit: (edit) => update((prev) => memoryEditorApi.upsertRoadEdit(prev, edit)),
      setDetour: (detour) => update((prev) => ({ ...prev, detour })),
      manualClick,
      undo,
      reset,
      clear,
      replaceScenario: (next) => update(() => next),
    }),
    [scenario, activeTool, selectedRoad, selectedPoint, clear, manualClick, undo, reset, update],
  )

  return <EditorContext.Provider value={store}>{children}</EditorContext.Provider>
}

export function useEditorStore(): EditorStore {
  const store = useContext(EditorContext)
  if (!store) throw new Error('useEditorStore needs EditorStoreProvider')
  return store
}
