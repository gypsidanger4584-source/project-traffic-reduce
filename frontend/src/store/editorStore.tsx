import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { useHotkeys } from '../hooks/useHotkeys'
import { memoryEditorApi, type ManualClickResult } from '../services/editorApi'
import type {
  ActiveTool,
  ControlMode,
  EditorMode,
  GeoPoint,
  Incident,
  OD,
  RoadEdit,
  RoadProperties,
  TrafficProfile,
} from '../types'
import { emptyScenario } from './scenarioState'

interface EditorStore {
  scenario: ReturnType<typeof emptyScenario>
  activeTool: ActiveTool
  selectedRoad: RoadProperties | null
  setEditorMode: (mode: EditorMode) => void
  setControlMode: (mode: ControlMode) => void
  setActiveTool: (tool: ActiveTool) => void
  setSelectedRoad: (road: RoadProperties | null) => void
  addIncident: (incident: Incident) => void
  setTraffic: (traffic: TrafficProfile) => void
  upsertOd: (od: OD) => void
  upsertRoadEdit: (edit: RoadEdit) => void
  manualClick: (road: RoadProperties, point: GeoPoint) => ManualClickResult
  clear: () => void
}

const EditorContext = createContext<EditorStore | null>(null)

export function EditorStoreProvider({ children }: { children: ReactNode }) {
  const [scenario, setScenario] = useState(emptyScenario)
  const scenarioRef = useRef(scenario)
  scenarioRef.current = scenario
  const [activeTool, setActiveTool] = useState<ActiveTool>('none')
  const [selectedRoad, setSelectedRoad] = useState<RoadProperties | null>(null)
  const manualClick = useCallback((road: RoadProperties, point: GeoPoint) => {
    const next = memoryEditorApi.manualClick(scenarioRef.current, road, point)
    setScenario(next.scenario)
    return next.result
  }, [])

  const clear = useCallback(() => {
    setActiveTool('none')
    setSelectedRoad(null)
  }, [])

  useHotkeys({
    onIncident: () => setActiveTool('incident'),
    onTraffic: () => setActiveTool((tool) => (tool === 'traffic' ? 'none' : 'traffic')),
    onClear: clear,
  })

  const store = useMemo<EditorStore>(
    () => ({
      scenario,
      activeTool,
      selectedRoad,
      setEditorMode: (mode) => setScenario((prev) => ({ ...prev, editorMode: mode })),
      setControlMode: (mode) => setScenario((prev) => ({ ...prev, controlMode: mode })),
      setActiveTool,
      setSelectedRoad,
      addIncident: (incident) => setScenario((prev) => memoryEditorApi.addIncident(prev, incident)),
      setTraffic: (traffic) => setScenario((prev) => memoryEditorApi.setTraffic(prev, traffic)),
      upsertOd: (od) => setScenario((prev) => memoryEditorApi.upsertOd(prev, od)),
      upsertRoadEdit: (edit) => setScenario((prev) => memoryEditorApi.upsertRoadEdit(prev, edit)),
      manualClick,
      clear,
    }),
    [scenario, activeTool, selectedRoad, clear, manualClick],
  )

  return <EditorContext.Provider value={store}>{children}</EditorContext.Provider>
}

export function useEditorStore(): EditorStore {
  const store = useContext(EditorContext)
  if (!store) throw new Error('useEditorStore needs EditorStoreProvider')
  return store
}
