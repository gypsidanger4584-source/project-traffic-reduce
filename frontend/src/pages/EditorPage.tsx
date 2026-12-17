import { useEffect, useRef, useState } from 'react'
import { IncidentEditor, RoadEditPanel } from '../components/RoadEditPanel'
import { RoadMap } from '../components/RoadMap'
import { HOTKEY_HINTS } from '../hotkeys'
import { ROUTE_OD_ID } from '../services/editorApi'
import { searchPlaces, type PlaceHit } from '../services/placeSearch'
import { clipBranch, loadRoadIndex, nearestRoad, roadByEdge, shortestPath, type RouteBox } from '../services/roadNetwork'
import { NotImplementedSimulationApi } from '../services/simulationApi'
import { roadClassColor, roadClassLabel, roadsUrl } from '../services/roadLayer'
import { EditorStoreProvider, useEditorStore } from '../store/editorStore'
import type { ControlMode, GeoPoint, RoadClass, RoadProperties, Scenario } from '../types'

const api = new NotImplementedSimulationApi()

const modes: { id: ControlMode; label: string }[] = [
  { id: 'baseline', label: '기준' },
  { id: 'grid', label: '그리드' },
  { id: 'v2v', label: 'V2V' },
  { id: 'hybrid', label: '하이브리드' },
]

const grades: RoadClass[] = ['arterial', 'local', 'alley']

export function EditorPage({
  active,
  section,
  panelOpen,
  layersOpen,
  onToggleLayers,
}: {
  active: boolean
  section: 'edit' | 'event'
  panelOpen: boolean
  layersOpen: boolean
  onToggleLayers: () => void
}) {
  return (
    <EditorStoreProvider>
      <EditorLayout active={active} section={section} panelOpen={panelOpen} layersOpen={layersOpen} onToggleLayers={onToggleLayers} />
    </EditorStoreProvider>
  )
}

function EditorLayout({
  active,
  section,
  panelOpen,
  layersOpen,
  onToggleLayers,
}: {
  active: boolean
  section: 'edit' | 'event'
  panelOpen: boolean
  layersOpen: boolean
  onToggleLayers: () => void
}) {
  const store = useEditorStore()
  const [showAlleys, setShowAlleys] = useState(false)
  const [showArterial, setShowArterial] = useState(true)
  const [showLocal, setShowLocal] = useState(true)
  const [showEvents, setShowEvents] = useState(true)
  const [focus, setFocus] = useState<{ lon: number; lat: number; token: number } | null>(null)
  const [fileNote, setFileNote] = useState('')
  const [showBasemap, setShowBasemap] = useState(true)
  const [counts, setCounts] = useState<Record<RoadClass, number>>({ arterial: 0, local: 0, alley: 0 })
  const [runNote, setRunNote] = useState('결과는 아직 없다')
  const [routeNote, setRouteNote] = useState('경로 없음')
  const [pick, setPick] = useState<'origin' | 'destination' | null>(null)
  const [draftOrigin, setDraftOrigin] = useState<GeoPoint | null>(null)
  const [draftDest, setDraftDest] = useState<GeoPoint | null>(null)
  const [originLabel, setOriginLabel] = useState('')
  const [destLabel, setDestLabel] = useState('')
  const [routeLine, setRouteLine] = useState<number[][] | null>(null)
  const [detourBox, setDetourBox] = useState<RouteBox | null>(null)
  const detourARef = useRef<GeoPoint | null>(null)
  const detourBRef = useRef<GeoPoint | null>(null)
  const detourBoxRef = useRef<RouteBox | null>(null)
  const drawn = store.scenario.detour
  detourARef.current = drawn?.origin ?? null
  detourBRef.current = drawn?.destination ?? null
  detourBoxRef.current = detourBox
  const [detourNote, setDetourNote] = useState('')
  const [hintOpen, setHintOpen] = useState(false)

  useEffect(() => {
    void loadRoadIndex()
  }, [])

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
  const route = store.scenario.ods.find((od) => od.id === ROUTE_OD_ID)
  const laneIncident = store.scenario.incidents.find(
    (item) =>
      selected != null &&
      (item.kind === 'construction' || item.kind === 'accident') &&
      item.edgeIds.join('|') === selected.edge_id.join('|'),
  )
  const routeKey = route
    ? `${route.routeMode}|${route.origin.point.lon}|${route.origin.point.lat}|${route.destination.point.lon}|${route.destination.point.lat}|${route.edgeIds.join(',')}`
    : ''
  useEffect(() => {
    if (!route || route.routeMode !== 'auto') {
      setRouteLine(null)
      return
    }
    let dead = false
    void loadRoadIndex().then(() => {
      if (dead) return
      const path = shortestPath(route.origin.point, route.destination.point)
      setRouteLine(path?.coords ?? null)
    })
    return () => {
      dead = true
    }
  }, [routeKey])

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
      <aside className={panelOpen ? 'panel' : 'panel shut'}>
        <div className="panel-body">
        <div>
          <div className="panel-title">{section === 'event' ? '이벤트' : '시나리오'}</div>
          <div className="muted">
            {store.scenario.areaLabel} · {store.scenario.window.start}~{store.scenario.window.end}
          </div>
        </div>
        {section === 'edit' ? (
          <div className="segment">
            {modes.map((mode) => (
              <button
                key={mode.id}
                className={store.scenario.controlMode === mode.id ? 'on' : ''}
                onClick={() => store.setControlMode(mode.id)}
              >
                {mode.label}
              </button>
            ))}
          </div>
        ) : null}
        {section === 'edit' ? (
          <button type="button" onClick={() => store.reset()}>
            설정 초기화
          </button>
        ) : null}
        {section === 'edit' ? (
          <>
            <div className="row">
              <button type="button" onClick={() => saveScenario(store.scenario, setFileNote)}>
                저장
              </button>
              <button type="button" onClick={() => loadScenario(store.replaceScenario, setFileNote)}>
                불러오기
              </button>
            </div>
            {fileNote ? <div className="muted">{fileNote}</div> : null}
          </>
        ) : null}
        {section === 'event' ? (
        <EventList
          incidents={store.scenario.incidents}
          onOpen={(item) => {
            if (item.point) setFocus({ lon: item.point.lon, lat: item.point.lat, token: Date.now() })
            const road = roadByEdge(item.edgeIds)
            if (road && item.point) store.selectRoad(road, item.point)
          }}
          onDrop={(item) => store.dropIncident(item.edgeIds.join('|'))}
        />
        ) : null}
        {section === 'edit' ? (
        <RouteCard
          originLabel={originLabel}
          destinationLabel={destLabel}
          picking={pick}
          onPick={setPick}
          onCommit={(end, hit) => {
            setFocus({ lon: hit.point.lon, lat: hit.point.lat, token: Date.now() })
            if (end === 'origin') {
              setOriginLabel(hit.label)
              setDraftOrigin(hit.point)
            } else {
              setDestLabel(hit.label)
              setDraftDest(hit.point)
            }
            const origin = end === 'origin' ? hit.point : (draftOrigin ?? route?.origin.point ?? null)
            const destination = end === 'destination' ? hit.point : (draftDest ?? route?.destination.point ?? null)
            const oLabel = end === 'origin' ? hit.label : originLabel
            const dLabel = end === 'destination' ? hit.label : destLabel
            if (origin && destination) {
              void saveAutoRoute(store, origin, destination, oLabel, dLabel, setRouteNote, setRouteLine, setDraftOrigin, setDraftDest)
            }
          }}
        />
        ) : null}
        {section === 'event' ? <IncidentEditor /> : null}
        <div className="muted">{detourNote ? `${routeNote} · ${detourNote}` : routeNote}</div>
        </div>
        <div className="panel-foot">
          <button className="run" onClick={() => void run()}>
            시뮬레이션 실행
          </button>
          {runNote !== '결과는 아직 없다' ? <div className="muted center">{runNote}</div> : null}
        </div>
      </aside>
      <div className="stage" data-tool={store.activeTool}>
        <RoadMap
          active={active}
          showAlleys={showAlleys}
          showArterial={showArterial}
          showLocal={showLocal}
          showEvents={showEvents}
          focus={focus}
          showBasemap={showBasemap}
          activeTool={store.activeTool}
          selectedRoad={selected}
          routeEdgeIds={route?.edgeIds ?? []}
          routeCoords={routeLine}
          marks={store.scenario.incidents.map((item) => ({
            id: item.id,
            edgeIds: item.edgeIds,
            kind: item.kind,
            fromM: item.spanFrom?.meters ?? null,
            toM: item.spanTo?.meters ?? null,
            limitFromM: item.limitFromM,
            limitToM: item.limitToM,
          }))}
          ends={
            route
              ? {
                  origin: { point: route.origin.point, label: originLabel || route.origin.label },
                  destination: { point: route.destination.point, label: destLabel || route.destination.label },
                }
              : null
          }
          detourCoords={drawn && drawn.coords.length >= 2 ? drawn.coords : null}
          detourEnds={drawn ? { origin: drawn.origin, destination: drawn.destination } : null}
          tags={store.scenario.incidents.flatMap((item) =>
            item.point
              ? [{ id: item.id, label: tagLabel(item.kind), point: item.point, kind: item.kind }]
              : [],
          )}
          showLanes={laneIncident != null}
          closedLanes={laneIncident?.closedLanes ?? []}
          pickEnd={pick}
          onToggleLane={(lane) => toggleLane(store, selected, lane)}
          onResizeSpan={(id, fromM, toM) => resizeSpan(store, id, fromM, toM)}
          onPickEnd={(end, point, name) => {
            const label = name || nearestRoad(point)?.name || ''
            if (end === 'origin') {
              setOriginLabel(label)
              setDraftOrigin(point)
            } else {
              setDestLabel(label)
              setDraftDest(point)
            }
            setPick(null)
            const origin = end === 'origin' ? point : (draftOrigin ?? route?.origin.point ?? null)
            const destination = end === 'destination' ? point : (draftDest ?? route?.destination.point ?? null)
            const oLabel = end === 'origin' ? label : originLabel
            const dLabel = end === 'destination' ? label : destLabel
            if (origin && destination) {
              void saveAutoRoute(store, origin, destination, oLabel, dLabel, setRouteNote, setRouteLine, setDraftOrigin, setDraftDest)
            }
          }}
          onSelect={store.selectRoad}
          onAutoRoute={(origin, destination) => {
            void (async () => {
              await loadRoadIndex()
              const oName = nearestRoad(origin)?.name || ''
              const dName = nearestRoad(destination)?.name || ''
              setOriginLabel(oName)
              setDestLabel(dName)
              await saveAutoRoute(store, origin, destination, oName, dName, setRouteNote, setRouteLine, setDraftOrigin, setDraftDest)
            })()
          }}
          onDetourPoint={(point) => {
            if (!detourARef.current || detourBRef.current) {
              detourARef.current = point
              detourBRef.current = null
              store.setDetour({ origin: point, destination: null, coords: [] })
              setDetourNote('우회 시작. 끝점을 찍으면 녹색으로 잇는다')
              return
            }
            detourBRef.current = point
            void saveDetour(store, detourARef.current, point, detourBoxRef.current, setDetourNote)
          }}
          onDetourBox={(origin, destination) => {
            const box = boxOf(origin, destination)
            detourBoxRef.current = box
            setDetourBox(box)
            if (detourARef.current && detourBRef.current) {
              void saveDetour(store, detourARef.current, detourBRef.current, box, setDetourNote)
              return
            }
            detourARef.current = origin
            detourBRef.current = destination
            void saveDetour(store, origin, destination, box, setDetourNote)
          }}
          onManualRoad={(road, point) => saveManualRoad(store, road, point, setRouteNote)}
        />
        <div className="map-tools">
          <button type="button" className={store.activeTool === 'autoRoute' ? 'on' : ''} onClick={() => store.setActiveTool(store.activeTool === 'autoRoute' ? 'none' : 'autoRoute')}>
            경로
          </button>
          <button type="button" className={store.activeTool === 'incident' ? 'on' : ''} onClick={() => store.setActiveTool('incident')}>
            이벤트
          </button>
          <button type="button" className={store.activeTool === 'detour' ? 'on' : ''} onClick={() => store.setActiveTool(store.activeTool === 'detour' ? 'none' : 'detour')}>
            우회
          </button>
          <button type="button" className={store.activeTool === 'traffic' ? 'on' : ''} onClick={() => store.setActiveTool(store.activeTool === 'traffic' ? 'none' : 'traffic')}>
            교통량
          </button>
          <button type="button" onClick={() => store.undo()}>
            되돌리기
          </button>
          <button type="button" className={layersOpen ? 'on' : ''} onClick={onToggleLayers}>
            레이어
          </button>
          {layersOpen ? (
            <div className="layer-pop">
              <LayerCheck label="간선" checked={showArterial} onChange={setShowArterial} />
              <LayerCheck label="이면도로" checked={showLocal} onChange={setShowLocal} />
              <LayerCheck label="골목" checked={showAlleys} onChange={setShowAlleys} />
              <LayerCheck label="이벤트" checked={showEvents} onChange={setShowEvents} />
              <LayerCheck label="배경 지도" checked={showBasemap} onChange={setShowBasemap} />
            </div>
          ) : null}
        </div>
        <div className="count">도로 {visible}개</div>
        <div className="legend">
          {grades.map((grade) => (
            <div key={grade}>
              <i style={{ background: roadClassColor[grade] }} />
              {roadClassLabel[grade]} {counts[grade]}
            </div>
          ))}
        </div>
        <button type="button" className="key-hint" onClick={() => setHintOpen((open) => !open)}>
          단축키
          {hintOpen
            ? HOTKEY_HINTS.map((hint) => (
                <div key={hint.keys}>
                  <b>{hint.keys}</b> {hint.label}
                </div>
              ))
            : null}
        </button>
      </div>
      {selected ? (
        <aside className="inspector">
          <RoadEditPanel />
        </aside>
      ) : null}
    </div>
  )
}

function LayerCheck({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  )
}

function RouteCard({
  originLabel,
  destinationLabel,
  picking,
  onPick,
  onCommit,
}: {
  originLabel: string
  destinationLabel: string
  picking: 'origin' | 'destination' | null
  onPick: (end: 'origin' | 'destination') => void
  onCommit: (end: 'origin' | 'destination', hit: PlaceHit) => void
}) {
  const route = useEditorStore().scenario.ods.find((od) => od.id === ROUTE_OD_ID)
  return (
    <div className="card road-form">
      <div className="row">
        <strong>출발 · 도착</strong>
        {route ? <span className="badge">{route.routeMode === 'auto' ? '기본' : '수동'}</span> : null}
      </div>
      <EndFields label="출발" placeLabel={originLabel} picking={picking === 'origin'} onPick={() => onPick('origin')} onCommit={(hit) => onCommit('origin', hit)} />
      <EndFields label="도착" placeLabel={destinationLabel} picking={picking === 'destination'} onPick={() => onPick('destination')} onCommit={(hit) => onCommit('destination', hit)} />
      {route ? <div className="muted">도로 {route.edgeIds.length}개 · 소요 시간 없음</div> : null}
    </div>
  )
}

function EndFields({
  label,
  placeLabel,
  picking,
  onPick,
  onCommit,
}: {
  label: string
  placeLabel: string
  picking: boolean
  onPick: () => void
  onCommit: (hit: PlaceHit) => void
}) {
  const [text, setText] = useState(placeLabel)
  const [hits, setHits] = useState<PlaceHit[]>([])
  useEffect(() => {
    setText(placeLabel)
  }, [placeLabel])
  useEffect(() => {
    const query = text.trim()
    if (query.length < 1 || query === placeLabel) {
      setHits([])
      return
    }
    let dead = false
    const timer = window.setTimeout(() => {
      void searchPlaces(query).then((found) => {
        if (!dead) setHits(found)
      })
    }, 400)
    return () => {
      dead = true
      window.clearTimeout(timer)
    }
  }, [text, placeLabel])
  return (
    <div>
      <button type="button" className={picking ? 'on' : ''} onClick={onPick}>
        {picking ? `${label} 찍는 중` : `${label} 지도에서`}
      </button>
      <div className="place-row">
        <input
          aria-label={label}
          value={text}
          placeholder={`${label} · 도로명, 번지, 건물`}
          title="도로명, 번지, 건물 이름으로 찾는다"
          onChange={(event) => setText(event.target.value)}
        />
        <button type="button" className={picking ? 'on pick' : 'pick'} aria-label="지도에서 선택" title="지도에서 선택" onClick={onPick}>
          {picking ? '…' : '⊕'}
        </button>
      </div>
      {hits.length > 0 ? (
        <ul className="place-hits">
          {hits.map((hit) => (
            <li key={`${hit.kind}:${hit.label}:${hit.point.lon}:${hit.point.lat}`}>
              <button
                type="button"
                onMouseDown={(event) => {
                  event.preventDefault()
                  setText(hit.label)
                  setHits([])
                  onCommit(hit)
                }}
              >
                {hit.label}
                <span className="muted"> {hit.kind === 'road' ? '도로' : hit.kind === 'building' ? '건물' : '주소'}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function toggleLane(
  store: ReturnType<typeof useEditorStore>,
  road: RoadProperties | null,
  lane: number,
) {
  if (!road) return
  const edgeKey = road.edge_id.join('|')
  const incident = store.scenario.incidents.find((item) => item.edgeIds.join('|') === edgeKey)
  if (!incident || (incident.kind !== 'construction' && incident.kind !== 'accident')) return
  const closed = incident.closedLanes ?? []
  const nextLanes = closed.includes(lane) ? closed.filter((index) => index !== lane) : [...closed, lane].sort((a, b) => a - b)
  store.addIncident({ ...incident, closedLanes: nextLanes, lanesClosed: nextLanes.length })
  store.upsertRoadEdit({
    id: `${edgeKey}:${incident.kind}`,
    label: road.name || edgeKey,
    edgeIds: road.edge_id,
    kind: incident.kind,
    lanesClosed: nextLanes.length,
    window: store.scenario.window,
  })
}

function resizeSpan(store: ReturnType<typeof useEditorStore>, id: string, fromM: number, toM: number) {
  const incident = store.scenario.incidents.find((item) => item.id === id)
  if (!incident) return
  const clip = clipBranch(incident.edgeIds, fromM, toM)
  const along = clip ? projectMeters(incident.point, clip) : null
  store.addIncident({
    ...incident,
    spanFrom: { roadName: clip?.name || incident.spanFrom?.roadName || '', meters: fromM },
    spanTo: { roadName: clip?.name || incident.spanTo?.roadName || '', meters: toM },
    point: along && along >= fromM && along <= toM ? incident.point : (clip?.mid ?? incident.point),
  })
}

function projectMeters(point: GeoPoint | null, clip: { start: GeoPoint; end: GeoPoint; fromM: number; toM: number }) {
  if (!point) return null
  const span = clip.toM - clip.fromM
  const dx = clip.end.lon - clip.start.lon
  const dy = clip.end.lat - clip.start.lat
  const len = dx * dx + dy * dy
  if (len === 0 || span <= 0) return clip.fromM
  const t = ((point.lon - clip.start.lon) * dx + (point.lat - clip.start.lat) * dy) / len
  return clip.fromM + Math.min(1, Math.max(0, t)) * span
}

const scenarioKey = 'ptr.scenario'

function saveScenario(scenario: Scenario, setNote: (note: string) => void) {
  localStorage.setItem(scenarioKey, JSON.stringify(scenario))
  setNote('이 브라우저에 저장함')
}

function loadScenario(replace: (next: Scenario) => void, setNote: (note: string) => void) {
  const raw = localStorage.getItem(scenarioKey)
  if (!raw) {
    setNote('저장된 시나리오 없음')
    return
  }
  try {
    const parsed = JSON.parse(raw) as Scenario
    if (!parsed || !Array.isArray(parsed.incidents) || !Array.isArray(parsed.ods) || typeof parsed.id !== 'string') {
      setNote('저장 파일을 읽지 못함')
      return
    }
    replace(parsed)
    setNote('불러옴')
  } catch {
    setNote('저장 파일을 읽지 못함')
  }
}

function EventList({
  incidents,
  onOpen,
  onDrop,
}: {
  incidents: Scenario['incidents']
  onOpen: (item: Scenario['incidents'][number]) => void
  onDrop: (item: Scenario['incidents'][number]) => void
}) {
  return (
    <div className="card">
      <strong>이벤트 {incidents.length}</strong>
      {incidents.length === 0 ? <div className="muted">없음</div> : null}
      {incidents.map((item) => (
        <div className="event-line" key={item.id}>
          <button type="button" onClick={() => onOpen(item)}>
            <i className={`kind-dot ${item.kind}`} />
            {item.spanFrom?.roadName || '도로'}
          </button>
          <button type="button" aria-label="삭제" onClick={() => onDrop(item)}>
            삭제
          </button>
        </div>
      ))}
    </div>
  )
}

function tagLabel(kind: 'construction' | 'accident' | 'jam') {
  if (kind === 'construction') return '공사'
  if (kind === 'accident') return '사고'
  return '정체'
}

function boxOf(a: GeoPoint, b: GeoPoint): RouteBox {
  return {
    west: Math.min(a.lon, b.lon),
    east: Math.max(a.lon, b.lon),
    south: Math.min(a.lat, b.lat),
    north: Math.max(a.lat, b.lat),
  }
}

async function saveAutoRoute(
  store: ReturnType<typeof useEditorStore>,
  origin: GeoPoint,
  destination: GeoPoint,
  originLabel: string,
  destLabel: string,
  setRouteNote: (note: string) => void,
  setRouteLine: (coords: number[][] | null) => void,
  setOrigin: (point: GeoPoint) => void,
  setDestination: (point: GeoPoint) => void,
) {
  store.setActiveTool('autoRoute')
  await loadRoadIndex()
  const path = shortestPath(origin, destination)
  if (!path) {
    setRouteLine(null)
    setRouteNote('이어진 도로 없음')
    return
  }
  setOrigin(path.origin)
  setDestination(path.destination)
  setRouteLine(path.coords)
  const oLabel = originLabel || nearestRoad(path.origin)?.name || '출발'
  const dLabel = destLabel || nearestRoad(path.destination)?.name || '도착'
  store.upsertOd({
    id: ROUTE_OD_ID,
    origin: { id: 'origin', label: oLabel, point: path.origin },
    destination: { id: 'destination', label: dLabel, point: path.destination },
    vehiclesPerHour: 0,
    baselineVehiclesPerHour: 0,
    multiplier: 1,
    routeMode: 'auto',
    edgeIds: path.edgeIds,
  })
  const far = Math.max(nearestRoad(origin)?.dist ?? 0, nearestRoad(destination)?.dist ?? 0)
  const length = `기본 경로 ${Math.round(path.lengthM)}m`
  setRouteNote(far > 80 ? `${length} · 가장 가까운 도로까지 ${Math.round(far)}m` : length)
}

async function saveDetour(
  store: ReturnType<typeof useEditorStore>,
  origin: GeoPoint,
  destination: GeoPoint,
  box: RouteBox | null,
  setDetourNote: (note: string) => void,
) {
  store.setActiveTool('detour')
  await loadRoadIndex()
  const closed = new Set(store.scenario.incidents.flatMap((item) => item.edgeIds))
  const mask = box ? { box } : {}
  const direct = shortestPath(origin, destination, { ...mask, avoid: closed })
  const avoidDirect = new Set(closed)
  for (const id of direct?.edgeIds ?? []) avoidDirect.add(id)
  const alternate = shortestPath(origin, destination, { ...mask, avoid: avoidDirect })
  const path = alternate ?? direct
  if (!path) {
    store.setDetour({ origin, destination, coords: [] })
    setDetourNote(box ? '범위 안에서 이어진 우회 없음' : '이어진 우회 없음')
    return
  }
  store.setDetour({ origin, destination, coords: path.coords })
  const meters = Math.round(path.lengthM)
  setDetourNote(alternate ? `우회 ${meters}m · 거리 최단` : `다른 길 없음 · 최단 ${meters}m`)
}

function saveManualRoad(
  store: ReturnType<typeof useEditorStore>,
  road: RoadProperties,
  point: GeoPoint,
  setRouteNote: (note: string) => void,
) {
  const result = store.manualClick(road, point)
  store.setActiveTool('manualRoute')
  if (result === 'removed') setRouteNote('경로에서 뺐음')
  else setRouteNote('수동 경로에 넣음')
}
