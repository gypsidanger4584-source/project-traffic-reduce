import { useEffect, useState } from 'react'
import { RoadMap } from '../components/RoadMap'
import { HOTKEY_HINTS, toolLabel } from '../hotkeys'
import { GRID_METERS } from '../gridMeters'
import { ROUTE_OD_ID } from '../services/editorApi'
import { NotImplementedSimulationApi } from '../services/simulationApi'
import { roadClassColor, roadClassLabel, roadsUrl } from '../services/roadLayer'
import { EditorStoreProvider, useEditorStore } from '../store/editorStore'
import type { ControlMode, GeoPoint, RoadClass, RoadProperties } from '../types'

const api = new NotImplementedSimulationApi()

const modes: { id: ControlMode; label: string }[] = [
  { id: 'baseline', label: '기준' },
  { id: 'grid', label: '그리드' },
  { id: 'v2v', label: 'V2V' },
  { id: 'hybrid', label: '하이브리드' },
]

const grades: RoadClass[] = ['arterial', 'local', 'alley']

export function EditorPage() {
  return (
    <EditorStoreProvider>
      <EditorLayout />
    </EditorStoreProvider>
  )
}

function EditorLayout() {
  const store = useEditorStore()
  const [showAlleys, setShowAlleys] = useState(false)
  const [showBasemap, setShowBasemap] = useState(true)
  const [counts, setCounts] = useState<Record<RoadClass, number>>({ arterial: 0, local: 0, alley: 0 })
  const [runNote, setRunNote] = useState('결과는 아직 없다')
  const [routeNote, setRouteNote] = useState('경로 없음')

  useEffect(() => {
    let dead = false
    fetch(roadsUrl)
      .then((res) => res.json())
      .then((data: { features: { properties: { roadClass: RoadClass } }[] }) => {
        if (dead) return
        const next = { arterial: 0, local: 0, alley: 0 }
        for (const feature of data.features) next[feature.properties.roadClass] += 1
        setCounts(next)
      })
      .catch(() => {
        if (!dead) setRunNote('도로 파일을 읽지 못함')
      })
    return () => {
      dead = true
    }
  }, [])

  const visible = counts.arterial + counts.local + (showAlleys ? counts.alley : 0)
  const selected = store.selectedRoad

  async function run() {
    setRunNote('실행 중')
    try {
      await api.run(store.scenario)
      setRunNote('실행됨')
    } catch {
      setRunNote('실행은 아직 연결 안 됨')
    }
  }

  return (
    <div className="editor">
      <aside className="panel">
        <div>
          <div className="panel-title">시나리오 편집</div>
          <div className="muted">
            {store.scenario.areaLabel} · {store.scenario.window.start}~{store.scenario.window.end}
          </div>
        </div>
        <div className="segment">
          <button
            className={store.scenario.editorMode === 'simple' ? 'on' : ''}
            onClick={() => store.setEditorMode('simple')}
          >
            간단 모드
          </button>
          <button
            className={store.scenario.editorMode === 'detail' ? 'on' : ''}
            onClick={() => store.setEditorMode('detail')}
          >
            상세 모드
          </button>
        </div>
        <div className="stack">
          {modes.map((mode) => (
            <button
              key={mode.id}
              className={store.scenario.controlMode === mode.id ? 'choice on' : 'choice'}
              onClick={() => store.setControlMode(mode.id)}
            >
              {mode.label}
            </button>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={showAlleys} onChange={(event) => setShowAlleys(event.target.checked)} />
          골목 표시
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={showBasemap}
            onChange={(event) => setShowBasemap(event.target.checked)}
          />
          배경 지도
        </label>
        {selected ? (
          <div className="card">
            <strong>{selected.name || '이름 없음'}</strong>
            <div className="muted">{roadClassLabel[selected.roadClass]}</div>
            {store.scenario.editorMode === 'detail'
              ? selected.edge_id.map((id, index) => (
                  <div key={id} className="muted">
                    {id} · {selected.speed[index]} m/s · {selected.numLanes[index]}차로
                  </div>
                ))
              : null}
          </div>
        ) : (
          <div className="muted">도로를 누르면 속성이 나온다</div>
        )}
        <div className="muted">{routeNote}</div>
        <div className="grow" />
        <button className="run" onClick={() => void run()}>
          시뮬레이션 실행
        </button>
        <div className="muted center">{runNote}</div>
      </aside>
      <div className="stage" data-tool={store.activeTool}>
        <RoadMap
          showAlleys={showAlleys}
          showBasemap={showBasemap}
          activeTool={store.activeTool}
          selectedRoad={selected}
          onSelect={store.setSelectedRoad}
          onAutoRoute={(origin, destination, edgeIds) => saveAutoRoute(store, origin, destination, edgeIds, setRouteNote)}
          onManualRoad={(road, point) => saveManualRoad(store, road, point, setRouteNote)}
        />
        <div className="tool-bar">도구 {toolLabel[store.activeTool]}</div>
        <div className="count">도로 {visible}개</div>
        <div className="legend">
          {grades.map((grade) => (
            <div key={grade}>
              <i style={{ background: roadClassColor[grade] }} />
              {roadClassLabel[grade]} {counts[grade]}
            </div>
          ))}
        </div>
        <div className="key-hint">
          {HOTKEY_HINTS.map((hint) => (
            <div key={hint.keys}>
              <b>{hint.keys}</b> {hint.label}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function saveAutoRoute(
  store: ReturnType<typeof useEditorStore>,
  origin: GeoPoint,
  destination: GeoPoint,
  edgeIds: string[],
  setRouteNote: (note: string) => void,
) {
  store.setActiveTool('autoRoute')
  store.upsertOd({
    id: ROUTE_OD_ID,
    origin: { id: 'origin', label: '출발', point: origin },
    destination: { id: 'destination', label: '도착', point: destination },
    vehiclesPerHour: 0,
    baselineVehiclesPerHour: 0,
    multiplier: 1,
    routeMode: 'auto',
    edgeIds,
  })
  setRouteNote(edgeIds.length === 0 ? `${GRID_METERS}m 안에 도로 없음` : `자동 경로 ${edgeIds.length}개 도로`)
}

function saveManualRoad(
  store: ReturnType<typeof useEditorStore>,
  road: RoadProperties,
  point: GeoPoint,
  setRouteNote: (note: string) => void,
) {
  const result = store.manualClick(road, point)
  store.setActiveTool('manualRoute')
  if (result === 'too-far') setRouteNote(`${GRID_METERS}m 밖이라 빼 둠`)
  else if (result === 'removed') setRouteNote('경로에서 뺐음')
  else setRouteNote('수동 경로에 넣음')
}
