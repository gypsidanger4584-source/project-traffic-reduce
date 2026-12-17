import { branchOf } from '../services/roadNetwork'
import { useEditorStore } from '../store/editorStore'
import type { EnforcementMode, Incident, IncidentKind, RoadEdit, RoadProperties, TimeWindow } from '../types'

export function RoadEditPanel() {
  const store = useEditorStore()
  const scenario = store.scenario
  const road = store.selectedRoad
  const tool = store.activeTool
  const upsertRoadEdit = store.upsertRoadEdit
  const clearRoad = store.clearRoad

  if (!road) return null

  const edgeKey = road.edge_id.join('|')
  const baseKmh = road.speed[0] == null ? null : Math.round(road.speed[0] * 3.6)
  const mine = scenario.edits.filter((edit) => edit.edgeIds.join('|') === edgeKey)
  const label = road.name || edgeKey

  return (
    <form className="road-form" onSubmit={(event) => event.preventDefault()}>
      <p className="road-title">{label}</p>
      <p className="note">
        {road.roadClass === 'arterial' ? '간선' : road.roadClass === 'local' ? '이면도로' : '골목'} · 기준 속도{' '}
        {baseKmh == null ? '없음' : `${baseKmh} km/h`}
      </p>
      <SpeedField road={road} label={label} baseKmh={baseKmh} edits={mine} edgeKey={edgeKey} save={upsertRoadEdit} />
      <TrafficField road={road} label={label} edgeKey={edgeKey} edits={mine} hot={tool === 'traffic'} save={upsertRoadEdit} />
      <details className="advanced">
        <summary>고급 설정</summary>
        <EnforcementField road={road} label={label} edgeKey={edgeKey} edits={mine} save={upsertRoadEdit} />
        <SignalField road={road} label={label} edgeKey={edgeKey} edits={mine} save={upsertRoadEdit} />
        <BusField road={road} label={label} edgeKey={edgeKey} edits={mine} save={upsertRoadEdit} />
      </details>
      <button type="button" onClick={() => clearRoad(edgeKey)}>
        이 도로 되돌리기
      </button>
    </form>
  )
}

export function IncidentEditor() {
  const store = useEditorStore()
  const road = store.selectedRoad
  const point = store.selectedPoint
  if (!road) return null
  const edgeKey = road.edge_id.join('|')
  const incident = store.scenario.incidents.find((item) => item.edgeIds.join('|') === edgeKey)
  const label = road.name || edgeKey
  return (
    <form className="road-form" onSubmit={(event) => event.preventDefault()}>
      <IncidentField
        road={road}
        label={label}
        edgeKey={edgeKey}
        incident={incident}
        hot={store.activeTool === 'incident'}
        point={point}
        window={store.scenario.window}
        saveEdit={store.upsertRoadEdit}
        saveIncident={store.addIncident}
        dropIncident={store.dropIncident}
      />
    </form>
  )
}

function SpeedField({
  road,
  label,
  baseKmh,
  edits,
  edgeKey,
  save,
}: {
  road: RoadProperties
  label: string
  baseKmh: number | null
  edits: RoadEdit[]
  edgeKey: string
  save: (edit: RoadEdit) => void
}) {
  const saved = edits.find((edit) => edit.kind === 'speed')
  const value = saved?.kind === 'speed' ? String(saved.toKmh) : baseKmh == null ? '' : String(baseKmh)
  const dirty = baseKmh != null && value !== '' && Number(value) !== baseKmh
  return (
    <label className={dirty ? 'dirty' : ''}>
      제한속도 km/h
      <input
        inputMode="numeric"
        value={value}
        onChange={(event) => {
          const next = Number(event.target.value)
          if (!Number.isFinite(next) || baseKmh == null) return
          save({
            id: `${edgeKey}:speed`,
            label,
            edgeIds: road.edge_id,
            kind: 'speed',
            fromKmh: baseKmh,
            toKmh: next,
          })
        }}
      />
    </label>
  )
}

function IncidentField({
  road,
  label,
  edgeKey,
  incident,
  hot,
  point,
  window,
  saveEdit,
  saveIncident,
  dropIncident,
}: {
  road: RoadProperties
  label: string
  edgeKey: string
  incident: Incident | undefined
  hot: boolean
  point: { lon: number; lat: number } | null
  window: TimeWindow
  saveEdit: (edit: RoadEdit) => void
  saveIncident: (incident: Incident) => void
  dropIncident: (edgeKey: string) => void
}) {
  const kind = incident?.kind ?? 'none'
  const laneCount = road.numLanes.reduce((sum, count) => sum + (Number.isFinite(count) ? count : 0), 0)
  const closed = incident?.closedLanes ?? []
  function applyKind(next: IncidentKind | 'none') {
    if (next === 'none') {
      dropIncident(edgeKey)
      return
    }
    if (!point) return
    const branch = branchOf(road.edge_id)
    const nextIncident: Incident = {
      id: `${edgeKey}:incident`,
      kind: next,
      edgeIds: road.edge_id,
      lanesClosed: closed.length,
      closedLanes: closed,
      spanFrom: { roadName: branch?.name || label, meters: incident?.spanFrom?.meters ?? 0 },
      spanTo: { roadName: branch?.name || label, meters: incident?.spanTo?.meters ?? branch?.lengthM ?? 0 },
      limitFromM: incident?.limitFromM ?? null,
      limitToM: incident?.limitToM ?? null,
      window,
      point,
    }
    saveIncident(nextIncident)
    if (next === 'construction' || next === 'accident') {
      saveEdit({
        id: `${edgeKey}:${next}`,
        label,
        edgeIds: road.edge_id,
        kind: next,
        lanesClosed: closed.length,
        window,
      })
    }
  }
  return (
    <fieldset className={hot ? 'hot' : ''}>
      <legend>종류</legend>
      <div className="chips">
        {(['construction', 'jam', 'accident'] as const).map((id) => (
          <button key={id} type="button" className={kind === id ? 'on' : ''} onClick={() => applyKind(id === kind ? 'none' : id)}>
            {id === 'construction' ? '공사' : id === 'jam' ? '정체' : '사고'}
          </button>
        ))}
      </div>
      {incident && (incident.kind === 'construction' || incident.kind === 'accident') ? (
        <div>
          <span>
            막을 차로 <Tip text="가운데 점을 두 번 누르면 진행 방향으로 확대된다" />
          </span>
          {laneCount === 0 ? (
            <p className="note">이 도로에 차로 수가 없다</p>
          ) : (
            <div className="lane-row">
              {Array.from({ length: laneCount }, (_, index) => (
                <button
                  key={index}
                  type="button"
                  className={closed.includes(index) ? 'on' : ''}
                  onClick={() => {
                    if (incident.kind !== 'construction' && incident.kind !== 'accident') return
                    const nextLanes = closed.includes(index)
                      ? closed.filter((lane) => lane !== index)
                      : [...closed, index].sort((a, b) => a - b)
                    const picked = incident.kind
                    saveIncident({ ...incident, closedLanes: nextLanes, lanesClosed: nextLanes.length })
                    saveEdit({
                      id: `${edgeKey}:${picked}`,
                      label,
                      edgeIds: road.edge_id,
                      kind: picked,
                      lanesClosed: nextLanes.length,
                      window,
                    })
                  }}
                >
                  {index + 1}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
      {incident ? (
        <details className="advanced">
          <summary>
            상세 입력 <Tip text="양 끝 점을 도로 위에서 끈다. 분기 너머로는 늘지 않는다." />
          </summary>
          <SpanFields incident={incident} save={(spanFrom, spanTo) => saveIncident({ ...incident, spanFrom, spanTo })} />
        </details>
      ) : null}
    </fieldset>
  )
}

function Tip({ text }: { text: string }) {
  return (
    <button
      type="button"
      className="tip"
      title={text}
      aria-label={text}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      i
    </button>
  )
}

function SpanFields({
  incident,
  save,
}: {
  incident: Incident
  save: (from: Incident['spanFrom'], to: Incident['spanTo']) => void
}) {
  const from = incident.spanFrom ?? { roadName: '', meters: null }
  const to = incident.spanTo ?? { roadName: '', meters: null }
  return (
    <>
      <label>
        시작 도로
        <input value={from.roadName} onChange={(event) => save({ ...from, roadName: event.target.value }, to)} />
      </label>
      <label>
        시작 m
        <input
          inputMode="numeric"
          value={from.meters == null ? '' : String(Math.round(from.meters))}
          onChange={(event) => save({ ...from, meters: event.target.value === '' ? null : Number(event.target.value) }, to)}
        />
      </label>
      <label>
        끝 도로
        <input value={to.roadName} onChange={(event) => save(from, { ...to, roadName: event.target.value })} />
      </label>
      <label>
        끝 m
        <input
          inputMode="numeric"
          value={to.meters == null ? '' : String(Math.round(to.meters))}
          onChange={(event) => save(from, { ...to, meters: event.target.value === '' ? null : Number(event.target.value) })}
        />
      </label>
    </>
  )
}

function TrafficField({
  road,
  label,
  edgeKey,
  edits,
  hot,
  save,
}: {
  road: RoadProperties
  label: string
  edgeKey: string
  edits: RoadEdit[]
  hot: boolean
  save: (edit: RoadEdit) => void
}) {
  const saved = edits.find((edit) => edit.kind === 'traffic')
  const value = saved?.kind === 'traffic' ? String(saved.delta) : '0'
  const dirty = Number(value) !== 0
  return (
    <label className={hot || dirty ? 'dirty' : ''}>
      <span>
        교통량 가감 <Tip text="기준 교통량은 없다. 0부터 더하거나 뺀다." />
      </span>
      <input
        inputMode="numeric"
        value={value}
        onChange={(event) => {
          const next = Number(event.target.value)
          if (!Number.isFinite(next)) return
          save({
            id: `${edgeKey}:traffic`,
            label,
            edgeIds: road.edge_id,
            kind: 'traffic',
            delta: next,
          })
        }}
      />
    </label>
  )
}

function EnforcementField({
  road,
  label,
  edgeKey,
  edits,
  save,
}: {
  road: RoadProperties
  label: string
  edgeKey: string
  edits: RoadEdit[]
  save: (edit: RoadEdit) => void
}) {
  const saved = edits.find((edit) => edit.kind === 'enforcement')
  const mode: EnforcementMode = saved?.kind === 'enforcement' ? saved.mode : 'none'
  return (
    <label className={mode !== 'none' ? 'dirty' : ''}>
      단속
      <select
        value={mode}
        onChange={(event) =>
          save({
            id: `${edgeKey}:enforcement`,
            label,
            edgeIds: road.edge_id,
            kind: 'enforcement',
            mode: event.target.value as EnforcementMode,
          })
        }
      >
        <option value="none">없음</option>
        <option value="point">지점</option>
        <option value="section">구간</option>
      </select>
    </label>
  )
}

function SignalField({
  road,
  label,
  edgeKey,
  edits,
  save,
}: {
  road: RoadProperties
  label: string
  edgeKey: string
  edits: RoadEdit[]
  save: (edit: RoadEdit) => void
}) {
  const saved = edits.find((edit) => edit.kind === 'signal')
  const value = saved?.kind === 'signal' ? String(saved.cycleSec) : ''
  return (
    <label className={value !== '' ? 'dirty' : ''}>
      <span>
        신호 주기 초 <Tip text="비우면 신호 편집이 없다. 교차로 id는 도로에 없다." />
      </span>
      <input
        inputMode="numeric"
        value={value}
        onChange={(event) => {
          const next = Number(event.target.value)
          if (!Number.isFinite(next) || next <= 0) return
          save({
            id: `${edgeKey}:signal`,
            label,
            edgeIds: road.edge_id,
            kind: 'signal',
            junctionId: '',
            cycleSec: next,
            straightSec: 0,
            leftSec: 0,
            crossSec: 0,
          })
        }}
      />
    </label>
  )
}

function BusField({
  road,
  label,
  edgeKey,
  edits,
  save,
}: {
  road: RoadProperties
  label: string
  edgeKey: string
  edits: RoadEdit[]
  save: (edit: RoadEdit) => void
}) {
  const saved = edits.find((edit) => edit.kind === 'busLane')
  const on = saved?.kind === 'busLane' ? saved.enabled : false
  return (
    <label className={on ? 'dirty' : ''}>
      <input
        type="checkbox"
        checked={on}
        onChange={(event) =>
          save({
            id: `${edgeKey}:busLane`,
            label,
            edgeIds: road.edge_id,
            kind: 'busLane',
            enabled: event.target.checked,
          })
        }
      />
      버스전용차로
    </label>
  )
}
