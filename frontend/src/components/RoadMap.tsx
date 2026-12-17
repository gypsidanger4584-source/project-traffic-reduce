import { useEffect, useRef } from 'react'
import { LngLatBounds, Map, NavigationControl } from 'maplibre-gl'
import type { GeoJSONSource, MapGeoJSONFeature, MapMouseEvent } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { bearingNear, branchOf, clipBranch, directionMarks, expandRoad, loadRoadIndex, paintSpan, projectOnto, shapeOf, streetSegments } from '../services/roadNetwork'
import type { ActiveTool, GeoPoint, IncidentKind, RoadClass, RoadProperties } from '../types'
import {
  accidentPurple,
  asphalt,
  asphaltMid,
  blankMapStyle,
  busLanesUrl,
  centerYellow,
  detourGreen,
  eventColor,
  hoverBlue,
  hoverOutline,
  jamOrange,
  jamRed,
  junctionsUrl,
  laneWhite,
  mapStyleUrl,
  roadClassColor,
  roadsUrl,
  routeBlue,
  stoplinesUrl,
} from '../services/roadLayer'

const grades: RoadClass[] = ['alley', 'local', 'arterial']
const rank: Record<RoadClass, number> = { arterial: 0, local: 1, alley: 2 }

const minZoom: Record<RoadClass, number> = {
  arterial: 0,
  local: 13,
  alley: 15,
}

const emptyCollection = { type: 'FeatureCollection' as const, features: [] }
const laneZoom = 20
const lanePitch = 80
const streetZoom = 16.5
const detailZoom = 17.5
const eventOutlineZoom = 17.6
const laneMarkZoom = 19
const displayLaneMeters = 3.2
const metersPerDegLat = 111320

type MapTag = { id: string; label: string; point: GeoPoint; kind: IncidentKind }
type Mark = {
  id: string
  edgeIds: string[]
  kind: IncidentKind
  fromM: number | null
  toM: number | null
  limitFromM: number | null
  limitToM: number | null
}
type NamedEnd = { point: GeoPoint; label: string }

export function RoadMap({
  active,
  showAlleys,
  showArterial,
  showLocal,
  showEvents,
  focus,
  showBasemap,
  activeTool,
  selectedRoad,
  routeEdgeIds,
  routeCoords,
  marks,
  ends,
  detourCoords,
  detourEnds,
  tags,
  showLanes,
  closedLanes,
  pickEnd,
  onSelect,
  onAutoRoute,
  onManualRoad,
  onToggleLane,
  onResizeSpan,
  onPickEnd,
  onDetourPoint,
  onDetourBox,
}: {
  active: boolean
  showAlleys: boolean
  showArterial: boolean
  showLocal: boolean
  showEvents: boolean
  focus: { lon: number; lat: number; token: number } | null
  showBasemap: boolean
  activeTool: ActiveTool
  selectedRoad: RoadProperties | null
  routeEdgeIds: string[]
  routeCoords: number[][] | null
  marks: Mark[]
  ends: { origin: NamedEnd; destination: NamedEnd } | null
  detourCoords: number[][] | null
  detourEnds: { origin: GeoPoint; destination: GeoPoint | null } | null
  tags: MapTag[]
  showLanes: boolean
  closedLanes: number[]
  pickEnd: 'origin' | 'destination' | null
  onSelect: (road: RoadProperties | null, point: GeoPoint | null) => void
  onAutoRoute: (origin: GeoPoint, destination: GeoPoint, edgeIds: string[]) => void
  onManualRoad: (road: RoadProperties, point: GeoPoint) => void
  onToggleLane: (lane: number) => void
  onResizeSpan: (id: string, fromM: number, toM: number) => void
  onPickEnd: (end: 'origin' | 'destination', point: GeoPoint, name: string) => void
  onDetourPoint: (point: GeoPoint, name: string) => void
  onDetourBox: (origin: GeoPoint, destination: GeoPoint) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const zoomNode = useRef<HTMLDivElement>(null)
  const mapRef = useRef<Map | null>(null)
  const hovered = useRef<string | number | null>(null)
  const selected = useRef<string | number | null>(null)
  const showAlleysRef = useRef(showAlleys)
  const showArterialRef = useRef(showArterial)
  const showLocalRef = useRef(showLocal)
  const showEventsRef = useRef(showEvents)
  const showBasemapRef = useRef(showBasemap)
  const toolRef = useRef(activeTool)
  const onSelectRef = useRef(onSelect)
  const onAutoRef = useRef(onAutoRoute)
  const onManualRef = useRef(onManualRoad)
  const routeIdsRef = useRef(routeEdgeIds)
  const marksRef = useRef(marks)
  const endsRef = useRef(ends)
  const tagsRef = useRef(tags)
  const showLanesRef = useRef(showLanes)
  const closedLanesRef = useRef(closedLanes)
  const selectedRoadRef = useRef(selectedRoad)
  const onToggleRef = useRef(onToggleLane)
  const onResizeRef = useRef(onResizeSpan)
  const onPickRef = useRef(onPickEnd)
  const onDetourRef = useRef(onDetourPoint)
  const onDetourBoxRef = useRef(onDetourBox)
  const routeCoordsRef = useRef(routeCoords)
  const detourCoordsRef = useRef(detourCoords)
  const detourEndsRef = useRef(detourEnds)
  const pickRef = useRef(pickEnd)
  const laneRefresh = useRef<(() => void) | null>(null)
  showAlleysRef.current = showAlleys
  showArterialRef.current = showArterial
  showLocalRef.current = showLocal
  showEventsRef.current = showEvents
  showBasemapRef.current = showBasemap
  toolRef.current = activeTool
  onSelectRef.current = onSelect
  onAutoRef.current = onAutoRoute
  onManualRef.current = onManualRoad
  routeIdsRef.current = routeEdgeIds
  marksRef.current = marks
  endsRef.current = ends
  tagsRef.current = tags
  showLanesRef.current = showLanes
  closedLanesRef.current = closedLanes
  selectedRoadRef.current = selectedRoad
  onToggleRef.current = onToggleLane
  onResizeRef.current = onResizeSpan
  onPickRef.current = onPickEnd
  onDetourRef.current = onDetourPoint
  onDetourBoxRef.current = onDetourBox
  routeCoordsRef.current = routeCoords
  detourCoordsRef.current = detourCoords
  detourEndsRef.current = detourEnds
  pickRef.current = pickEnd

  useEffect(() => {
    const node = host.current
    if (!node) return
    let dead = false
    let fitted = false
    const map = new Map({
      container: node,
      style: showBasemapRef.current ? mapStyleUrl : blankMapStyle,
      center: [127.03, 37.5],
      zoom: 12,
      maxPitch: 85,
      boxZoom: false,
    })
    mapRef.current = map
    map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right')
    const publishZoom = () => {
      if (zoomNode.current) zoomNode.current.textContent = map.getZoom().toFixed(1)
    }
    map.on('zoom', publishZoom)
    publishZoom()

    let dragFrom: GeoPoint | null = null
    let dragTo: GeoPoint | null = null
    let spanDrag: { id: string; role: 'start' | 'end' } | null = null
    let spanAlong = 0
    let spanFrame = 0
    let spanPoint: GeoPoint | null = null
    let suppressClick = false
    let pointerX = 0
    let pointerY = 0
    let panning = false
    let hoverKey = ''

    function panTick() {
      if (!dragFrom) {
        panning = false
        return
      }
      const rect = map.getCanvas().getBoundingClientRect()
      const x = pointerX - rect.left
      const y = pointerY - rect.top
      let px = 0
      let py = 0
      if (x < 40) px = -16
      else if (x > rect.width - 40) px = 16
      if (y < 40) py = -16
      else if (y > rect.height - 40) py = 16
      if (!px && !py) {
        panning = false
        return
      }
      map.panBy([px, py], { animate: false })
      const clamped = map.unproject([
        Math.min(Math.max(x, 0), rect.width - 1),
        Math.min(Math.max(y, 0), rect.height - 1),
      ])
      dragTo = { lon: clamped.lng, lat: clamped.lat }
      setBox(map, dragFrom, dragTo, toolRef.current === 'detour' ? detourGreen : routeBlue)
      requestAnimationFrame(panTick)
    }

    function ensurePan() {
      if (panning || !dragFrom) return
      panning = true
      requestAnimationFrame(panTick)
    }

    function onPointerMove(event: PointerEvent) {
      pointerX = event.clientX
      pointerY = event.clientY
      if (dragFrom) ensurePan()
    }

    function finishDrag() {
      if (!dragFrom || !dragTo) {
        dragFrom = null
        dragTo = null
        map.dragPan.enable()
        return
      }
      const origin = dragFrom
      const destination = dragTo
      dragFrom = null
      dragTo = null
      map.dragPan.enable()
      suppressClick = true
      if (toolRef.current === 'detour') {
        setBox(map, origin, destination, detourGreen)
        onDetourBoxRef.current(origin, destination)
        return
      }
      setBox(map, null, null)
      onAutoRef.current(origin, destination, [])
    }

    function onMouseDown(event: MapMouseEvent) {
      if (event.originalEvent.shiftKey) {
        event.preventDefault()
        map.dragPan.disable()
        dragFrom = { lon: event.lngLat.lng, lat: event.lngLat.lat }
        dragTo = dragFrom
        pointerX = event.originalEvent.clientX
        pointerY = event.originalEvent.clientY
        setBox(map, dragFrom, dragTo, toolRef.current === 'detour' ? detourGreen : routeBlue)
        ensurePan()
        return
      }
      if (!map.getLayer('span-handles')) return
      const hit = map.queryRenderedFeatures(event.point, { layers: ['span-handles'] })[0]
      if (!hit?.properties?.id || (hit.properties.role !== 'start' && hit.properties.role !== 'end')) return
      event.preventDefault()
      map.dragPan.disable()
      spanDrag = { id: String(hit.properties.id), role: hit.properties.role }
    }

    function onMouseMove(event: MapMouseEvent) {
      const point = { lon: event.lngLat.lng, lat: event.lngLat.lat }
      if (dragFrom) {
        dragTo = point
        setBox(map, dragFrom, dragTo, toolRef.current === 'detour' ? detourGreen : routeBlue)
        return
      }
      if (spanDrag) {
        spanPoint = point
        if (!spanFrame) {
          spanFrame = requestAnimationFrame(() => {
            spanFrame = 0
            if (!spanDrag || !spanPoint) return
            const along = moveSpan(map, marksRef.current, spanDrag, spanPoint, false, selectedRoadRef.current, closedLanesRef.current, routeCoordsRef.current)
            if (along != null) spanAlong = along
          })
        }
        return
      }
      const feature = pickRoad(map, event.point, showAlleysRef.current)
      const onHandle =
        (map.getLayer('span-handles') && map.queryRenderedFeatures(event.point, { layers: ['span-handles'] }).length > 0) ||
        (map.getLayer('incident-handle') && map.queryRenderedFeatures(event.point, { layers: ['incident-handle'] }).length > 0)
      map.getCanvas().style.cursor = onHandle ? 'grab' : feature ? 'pointer' : cursorFor(toolRef.current)
      paint(map, 'hover', hovered, feature?.id ?? null)
      const nextKey = feature ? normalize(feature.properties as RoadProperties).edge_id.join('|') : ''
      if (nextKey !== hoverKey) hoverKey = nextKey
    }

    function onMouseUp() {
      if (spanDrag) {
        const mark = marksRef.current.find((item) => item.id === spanDrag?.id)
        if (mark) {
          const fromM = spanDrag.role === 'start' ? spanAlong : (mark.fromM ?? 0)
          const toM = spanDrag.role === 'end' ? spanAlong : (mark.toM ?? spanAlong)
          onResizeRef.current(mark.id, Math.min(fromM, toM), Math.max(fromM, toM))
        }
        spanDrag = null
        map.dragPan.enable()
        suppressClick = true
        return
      }
      finishDrag()
    }

    function onClick(event: MapMouseEvent) {
      if (suppressClick) {
        suppressClick = false
        return
      }
      if (map.getLayer('lane-bands')) {
        const laneHit = map.queryRenderedFeatures(event.point, { layers: ['lane-bands'] })[0]
        if (laneHit?.properties?.lane != null) {
          onToggleRef.current(Number(laneHit.properties.lane))
          return
        }
      }
      const feature = pickRoad(map, event.point, showAlleysRef.current)
      const point = { lon: event.lngLat.lng, lat: event.lngLat.lat }
      const building = buildingAt(map, event.point)
      const road = feature && feature.id != null ? normalize(feature.properties as RoadProperties) : null
      const expanded = road ? expandRoad(road, point) : null
      if (toolRef.current === 'detour' && !pickRef.current && !event.originalEvent.ctrlKey) {
        const name = building || expanded?.name || ''
        const picked = building || !expanded ? point : expanded.point
        onDetourRef.current(picked, name)
        return
      }
      if (!feature || feature.id == null || !road || !expanded) {
        if (pickRef.current && building) onPickRef.current(pickRef.current, point, building)
        return
      }
      if (pickRef.current) {
        onPickRef.current(pickRef.current, building ? point : expanded.point, building || expanded.name)
        return
      }
      if (event.originalEvent.ctrlKey) {
        event.originalEvent.preventDefault()
        onManualRef.current(expanded.road, expanded.point)
        return
      }
      paint(map, 'selected', selected, feature.id)
      onSelectRef.current(expanded.road, expanded.point)
    }

    function onDoubleClick(event: MapMouseEvent) {
      if (!map.getLayer('incident-handle')) return
      const hit = map.queryRenderedFeatures(event.point, { layers: ['incident-handle'] })[0]
      if (!hit?.properties?.id) return
      event.preventDefault()
      const point = { lon: event.lngLat.lng, lat: event.lngLat.lat }
      const mark = marksRef.current.find((item) => item.id === String(hit.properties.id))
      const clip = mark ? clipBranch(mark.edgeIds, mark.fromM, mark.toM) : null
      const routeBearing = routeCoordsRef.current ? bearingNear(routeCoordsRef.current, point, 40) : null
      const ownBearing = clip ? bearingNear(clip.coords, point, 80) : null
      map.easeTo({
        center: [point.lon, point.lat],
        zoom: Math.max(map.getZoom(), laneZoom),
        pitch: lanePitch,
        bearing: routeBearing ?? ownBearing ?? map.getBearing(),
        duration: 900,
      })
    }

    function onSpanKey(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !spanDrag) return
      event.preventDefault()
      event.stopPropagation()
      spanDrag = null
      spanPoint = null
      if (spanFrame) cancelAnimationFrame(spanFrame)
      spanFrame = 0
      map.dragPan.enable()
      moveSpan(map, marksRef.current, { id: '', role: 'start' }, { lon: 0, lat: 0 }, true, selectedRoadRef.current, closedLanesRef.current, routeCoordsRef.current)
    }

    map.on('mousedown', onMouseDown)
    map.on('mousemove', onMouseMove)
    map.on('mouseup', onMouseUp)
    map.on('click', onClick)
    map.on('dblclick', onDoubleClick)
    window.addEventListener('mouseup', onMouseUp)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('keydown', onSpanKey, true)

    map.on('sourcedata', (event) => {
      if (event.sourceId !== 'roads' || !event.isSourceLoaded) return
      syncOverlays(map, routeIdsRef.current, routeCoordsRef.current, detourCoordsRef.current, detourEndsRef.current, marksRef.current, endsRef.current, tagsRef.current, showLanesRef.current, closedLanesRef.current, selectedRoadRef.current)
    })

    void loadRoadIndex().then(() => {
      if (dead) return
      syncOverlays(map, routeIdsRef.current, routeCoordsRef.current, detourCoordsRef.current, detourEndsRef.current, marksRef.current, endsRef.current, tagsRef.current, showLanesRef.current, closedLanesRef.current, selectedRoadRef.current)
      laneRefresh.current?.()
    })

    function refreshLanes() {
      if (dead) return
      paintStreetLines(map)
    }
    laneRefresh.current = refreshLanes

    map.on('style.load', () => {
      if (dead) return
      quietBasemap(map, showBasemapRef.current)
      ensureRoads(map)
      applyLayers(map, {
        arterial: showArterialRef.current,
        local: showLocalRef.current,
        alley: showAlleysRef.current,
        events: showEventsRef.current,
      })
      syncOverlays(map, routeIdsRef.current, routeCoordsRef.current, detourCoordsRef.current, detourEndsRef.current, marksRef.current, endsRef.current, tagsRef.current, showLanesRef.current, closedLanesRef.current, selectedRoadRef.current)
      refreshLanes()
      if (fitted) return
      fitted = true
      fetch(roadsUrl)
        .then((res) => res.json())
        .then((data: { features: { geometry: { type: string; coordinates: number[][] } }[] }) => {
          if (dead) return
          const bounds = new LngLatBounds()
          for (const feature of data.features) {
            if (feature.geometry.type !== 'LineString') continue
            for (const coord of feature.geometry.coordinates) bounds.extend([coord[0], coord[1]])
          }
          if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 32 })
        })
        .catch(() => {
          fitted = false
        })
    })

    return () => {
      dead = true
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('keydown', onSpanKey, true)
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!active) return
    const map = mapRef.current
    if (!map) return
    map.resize()
    requestAnimationFrame(() => map.resize())
  }, [active])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    applyLayers(map, { arterial: showArterial, local: showLocal, alley: showAlleys, events: showEvents })
    laneRefresh.current?.()
  }, [showAlleys, showArterial, showLocal, showEvents])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !focus) return
    map.easeTo({
      center: [focus.lon, focus.lat],
      zoom: Math.max(map.getZoom(), 16),
      duration: 700,
    })
  }, [focus])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (selectedRoad == null) paint(map, 'selected', selected, null)
  }, [selectedRoad])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    map.getCanvas().style.cursor = cursorFor(activeTool)
    if (activeTool === 'none') setBox(map, null, null)
  }, [activeTool])

  useEffect(() => {
    const map = mapRef.current
    if (!map?.isStyleLoaded()) return
    const hasBasemap = Boolean(map.getStyle().sprite)
    if (hasBasemap === showBasemap) return
    map.setStyle(showBasemap ? mapStyleUrl : blankMapStyle)
  }, [showBasemap])

  useEffect(() => {
    const map = mapRef.current
    if (!map?.getSource('roads')) return
    syncOverlays(map, routeEdgeIds, routeCoords, detourCoords, detourEnds, marks, ends, tags, showLanes, closedLanes, selectedRoad)
  }, [routeEdgeIds, routeCoords, detourCoords, detourEnds, marks, ends, tags, showLanes, closedLanes, selectedRoad])

  return (
    <div className="map-host">
      <div className="map-fill">
        <div ref={host} className="map-canvas" />
      </div>
      <div ref={zoomNode} className="zoom-readout" />
    </div>
  )
}

function pickRoad(map: Map, point: MapMouseEvent['point'], alleys: boolean) {
  const layers = ['roads-hit-arterial']
  if (map.getZoom() >= minZoom.local) layers.push('roads-hit-local')
  if (map.getZoom() >= minZoom.alley && alleys) layers.push('roads-hit-alley')
  const ready = layers.filter((id) => map.getLayer(id))
  if (ready.length === 0) return undefined
  const hits = map.queryRenderedFeatures(point, { layers: ready })
  hits.sort((a, b) => rank[(a.properties.roadClass as RoadClass) ?? 'alley'] - rank[(b.properties.roadClass as RoadClass) ?? 'alley'])
  return hits[0]
}

function roadWidth(grade: RoadClass) {
  const stops = grade === 'arterial' ? [11, 1.6, 14, 2.8, 16.4, 4.4] : grade === 'local' ? [13, 1.1, 16.4, 2.6] : [15, 1, 16.4, 2.2]
  const flat: (number | unknown[])[] = []
  for (let index = 0; index < stops.length; index += 2) {
    const width = stops[index + 1]
    flat.push(stops[index], [
      'case',
      ['boolean', ['feature-state', 'hover'], false],
      width * 1.85,
      width,
    ])
  }
  return ['interpolate', ['linear'], ['zoom'], ...flat] as never
}

const earthPixels = 156543.03392
const streetZooms = [15, 16.5, 17.5, 18.5, 20]

function pixelsFor(meters: unknown, zoom: number) {
  return ['*', ['/', meters, ['get', 'cosLat']], 2 ** zoom / earthPixels]
}

function surfaceColor() {
  const tone = (base: string) => [
    'case',
    ['boolean', ['feature-state', 'hover'], false],
    hoverBlue,
    base,
  ]
  return ['interpolate', ['linear'], ['zoom'], 16.5, tone(asphaltMid), 17.5, tone(asphalt)] as never
}

function casingWidth() {
  const stops: unknown[] = []
  for (const zoom of streetZooms) {
    stops.push(zoom, pixelsFor(['+', ['*', ['get', 'lanes'], displayLaneMeters], 2.4], zoom))
  }
  return ['interpolate', ['exponential', 2], ['zoom'], ...stops] as never
}

function surfaceWidth() {
  const stops: unknown[] = []
  for (const zoom of streetZooms) {
    stops.push(zoom, [
      '*',
      ['case', ['boolean', ['feature-state', 'hover'], false], 1.12, 1],
      pixelsFor(['*', ['get', 'lanes'], displayLaneMeters], zoom),
    ])
  }
  return ['interpolate', ['exponential', 2], ['zoom'], ...stops] as never
}

function markOffset() {
  const stops: unknown[] = []
  for (const zoom of streetZooms) stops.push(zoom, pixelsFor(['get', 'offsetM'], zoom))
  return ['interpolate', ['exponential', 2], ['zoom'], ...stops] as never
}

const seoulCos = Math.cos((37.5 * Math.PI) / 180)

function stripPixels(meters: number, zoom: number) {
  return (meters / seoulCos) * 2 ** zoom / earthPixels
}

function routeStripWidth() {
  return ['interpolate', ['exponential', 2], ['zoom'], 10, 4, 14, 6, 16.5, stripPixels(displayLaneMeters, 16.5), 18, stripPixels(displayLaneMeters, 18), 20, stripPixels(displayLaneMeters, 20)] as never
}

function coloredRoadWidth() {
  const wide = ['*', ['get', 'lanes'], displayLaneMeters]
  return ['interpolate', ['exponential', 2], ['zoom'], 11, 6, 14, 8, 16.4, 10, 16.5, pixelsFor(wide, 16.5), 18, pixelsFor(wide, 18), 20, pixelsFor(wide, 20)] as never
}

function eventFillWidth() {
  const wide = ['*', ['get', 'lanes'], displayLaneMeters]
  return ['interpolate', ['linear'], ['zoom'], 11, 6, 14, 8, 16.5, pixelsFor(wide, 16.5), eventOutlineZoom - 0.01, pixelsFor(wide, eventOutlineZoom - 0.01), eventOutlineZoom, 3, 20, 4] as never
}

function eventGapWidth() {
  const wide = ['*', ['get', 'lanes'], displayLaneMeters]
  return ['interpolate', ['linear'], ['zoom'], 11, 0, eventOutlineZoom - 0.01, 0, eventOutlineZoom, pixelsFor(wide, eventOutlineZoom), 19, pixelsFor(wide, 19), 20, pixelsFor(wide, 20)] as never
}

function setBox(map: Map, a: GeoPoint | null, b: GeoPoint | null, color = routeBlue) {
  const source = map.getSource('grid-box') as GeoJSONSource | undefined
  if (!source) return
  if (!a || !b) {
    source.setData(emptyCollection)
    return
  }
  source.setData({
    type: 'Feature',
    properties: { color },
    geometry: {
      type: 'Polygon',
      coordinates: [[[a.lon, a.lat], [b.lon, a.lat], [b.lon, b.lat], [a.lon, b.lat], [a.lon, a.lat]]],
    },
  })
}

function cursorFor(tool: ActiveTool): string {
  if (tool === 'incident' || tool === 'autoRoute' || tool === 'manualRoute' || tool === 'detour') return 'crosshair'
  if (tool === 'traffic') return 'default'
  return ''
}

function paint(map: Map, key: 'hover' | 'selected', slot: { current: string | number | null }, id: string | number | null) {
  for (const source of ['roads', 'street-surface']) {
    if (!map.getSource(source)) continue
    if (slot.current != null) map.setFeatureState({ source, id: slot.current }, { [key]: false })
    if (id != null) map.setFeatureState({ source, id }, { [key]: true })
  }
  slot.current = id
}

function isOurs(id: string) {
  return (
    id.startsWith('roads') ||
    id.startsWith('junctions') ||
    id === 'grid-box' ||
    id.startsWith('route') ||
    id.startsWith('tag') ||
    id.startsWith('lane') ||
    id.startsWith('block') ||
    id.startsWith('incident') ||
    id.startsWith('span') ||
    id.startsWith('jam') ||
    id.startsWith('detour') ||
    id.startsWith('street') ||
    id.startsWith('end-label') ||
    id.startsWith('focus') ||
    id.startsWith('path') ||
    id.startsWith('flow') ||
    id.startsWith('event')
  )
}

function quietBasemap(map: Map, basemap: boolean) {
  if (!basemap) return
  for (const layer of map.getStyle().layers ?? []) {
    if (isOurs(layer.id)) continue
    if (layer.type === 'line' || layer.type === 'fill' || layer.type === 'fill-extrusion') {
      map.setLayoutProperty(layer.id, 'visibility', 'none')
    }
    if (layer.type === 'symbol' && !/country|state|city|town|place/.test(layer.id)) {
      map.setLayoutProperty(layer.id, 'visibility', 'none')
    }
  }
}

function ensureBlocks(map: Map) {
  if (!map.getSource('openmaptiles') || map.getLayer('block-buildings')) return
  map.addLayer({
    id: 'block-buildings',
    type: 'fill-extrusion',
    source: 'openmaptiles',
    'source-layer': 'building',
    minzoom: 15,
    paint: {
      'fill-extrusion-color': '#FFFFFF',
      'fill-extrusion-height': [
        'case',
        ['>', ['to-number', ['get', 'render_height'], 0], 0],
        ['to-number', ['get', 'render_height'], 0],
        18,
      ],
      'fill-extrusion-base': ['to-number', ['get', 'render_min_height'], 0],
      'fill-extrusion-opacity': 1,
    },
  })
  map.setLight({ anchor: 'viewport', color: '#ffffff', intensity: 0.45, position: [1.4, 180, 55] })
  map.setSky({
    'sky-color': '#F7F9FC',
    'horizon-color': '#FFFFFF',
    'sky-horizon-blend': 0.85,
    'atmosphere-blend': 0.2,
  })
}

function ensureRoads(map: Map) {
  if (map.getSource('roads')) return
  ensureBlocks(map)
  addArrow(map)
  map.addSource('roads', { type: 'geojson', data: roadsUrl })
  map.addSource('junctions', { type: 'geojson', data: junctionsUrl })
  map.addSource('grid-box', { type: 'geojson', data: emptyCollection })
  map.addSource('route', { type: 'geojson', data: emptyCollection })
  map.addSource('detour', { type: 'geojson', data: emptyCollection })
  map.addSource('jam', { type: 'geojson', data: emptyCollection })
  map.addSource('street-select', { type: 'geojson', data: emptyCollection })
  map.addSource('street-surface', { type: 'geojson', data: emptyCollection })
  map.addSource('street-marks', { type: 'geojson', data: emptyCollection })
  map.addSource('stoplines', { type: 'geojson', data: stoplinesUrl })
  map.addSource('bus-lanes', { type: 'geojson', data: busLanesUrl })
  map.addSource('path-bands', { type: 'geojson', data: emptyCollection })
  map.addSource('event-bands', { type: 'geojson', data: emptyCollection })
  map.addSource('focus-hover', { type: 'geojson', data: emptyCollection })
  map.addSource('focus-selected', { type: 'geojson', data: emptyCollection })
  map.addSource('flow-arrows', { type: 'geojson', data: emptyCollection })
  map.addSource('lanes', { type: 'geojson', data: emptyCollection })
  map.addSource('lane-bands', { type: 'geojson', data: emptyCollection })
  map.addSource('incident-handle', { type: 'geojson', data: emptyCollection })
  map.addSource('span-handles', { type: 'geojson', data: emptyCollection })
  map.addSource('route-ends', { type: 'geojson', data: emptyCollection })
  map.addSource('tags', { type: 'geojson', data: emptyCollection })
  map.addLayer({
    id: 'roads-glow',
    type: 'line',
    source: 'roads',
    maxzoom: streetZoom,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': routeBlue,
      'line-blur': 5,
      'line-width': 14,
      'line-opacity': 0,
    },
  })
  map.addLayer({
    id: 'roads-casing',
    type: 'line',
    source: 'roads',
    maxzoom: streetZoom,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': hoverOutline,
      'line-width': 7,
      'line-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 1, 0],
    },
  })
  map.addLayer({
    id: 'street-casing',
    type: 'line',
    source: 'street-surface',
    minzoom: streetZoom,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': hoverOutline,
      'line-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 1, 0],
      'line-width': casingWidth(),
    },
  })
  map.addLayer({
    id: 'street-surface',
    type: 'line',
    source: 'street-surface',
    minzoom: streetZoom,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': surfaceColor(), 'line-width': surfaceWidth() },
  })
  for (const grade of grades) {
    map.addLayer({
      id: `junctions-${grade}`,
      type: 'fill',
      source: 'junctions',
      filter: ['==', ['get', 'roadClass'], grade],
      minzoom: minZoom[grade],
      paint: {
        'fill-color': ['interpolate', ['linear'], ['zoom'], 14, asphaltMid, 16.5, asphaltMid, 17.5, asphalt],
        'fill-opacity': 1,
      },
    })
    map.addLayer({
      id: `roads-${grade}`,
      type: 'line',
      source: 'roads',
      filter: ['==', ['get', 'roadClass'], grade],
      minzoom: minZoom[grade],
      maxzoom: streetZoom,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          '#4C6FD6',
          roadClassColor[grade],
        ],
        'line-width': roadWidth(grade),
      },
    })
    map.addLayer({
      id: `roads-hit-${grade}`,
      type: 'line',
      source: 'roads',
      filter: ['==', ['get', 'roadClass'], grade],
      minzoom: minZoom[grade],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-opacity': 0,
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 14, 16, 28, 20, 64],
      },
    })
  }
  map.addLayer({
    id: 'roads-names',
    type: 'symbol',
    source: 'roads',
    filter: ['==', ['get', 'roadClass'], 'arterial'],
    minzoom: 13,
    layout: {
      'symbol-placement': 'line',
      'text-field': ['get', 'name'],
      'text-size': 12,
      'text-font': ['Noto Sans Regular'],
    },
    paint: { 'text-color': '#5C6770', 'text-halo-color': '#F4F6F8', 'text-halo-width': 1.2 },
  })
  map.addLayer({
    id: 'focus-hover',
    type: 'fill-extrusion',
    source: 'focus-hover',
    paint: { 'fill-extrusion-color': '#8FB0F0', 'fill-extrusion-height': 0.05, 'fill-extrusion-opacity': 1 },
  })
  map.addLayer({
    id: 'focus-selected',
    type: 'fill-extrusion',
    source: 'focus-selected',
    paint: { 'fill-extrusion-color': '#2B5FD9', 'fill-extrusion-height': 0.05, 'fill-extrusion-opacity': 1 },
  })
  map.addLayer({
    id: 'street-edge',
    type: 'line',
    source: 'street-marks',
    minzoom: laneMarkZoom,
    filter: ['==', ['get', 'kind'], 'edge'],
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: {
      'line-color': laneWhite,
      'line-width': ['interpolate', ['linear'], ['zoom'], 19, 1.4, 21, 2.2],
      'line-offset': markOffset(),
    },
  })
  map.addLayer({
    id: 'street-dash',
    type: 'line',
    source: 'street-marks',
    minzoom: laneMarkZoom,
    filter: ['==', ['get', 'kind'], 'lane'],
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: {
      'line-color': laneWhite,
      'line-width': ['interpolate', ['linear'], ['zoom'], 19, 1.6, 21, 2.4],
      'line-dasharray': [1, 1.6],
      'line-offset': markOffset(),
    },
  })
  map.addLayer({
    id: 'street-center',
    type: 'line',
    source: 'street-marks',
    minzoom: laneMarkZoom,
    filter: ['==', ['get', 'kind'], 'center'],
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: {
      'line-color': centerYellow,
      'line-width': ['interpolate', ['linear'], ['zoom'], 19, 2.4, 21, 3.6],
      'line-offset': markOffset(),
    },
  })
  map.addLayer({
    id: 'street-stops',
    type: 'line',
    source: 'stoplines',
    minzoom: detailZoom,
    layout: { 'line-cap': 'butt' },
    paint: {
      'line-color': laneWhite,
      'line-width': ['interpolate', ['linear'], ['zoom'], 17.5, 2, 20, 5],
    },
  })
  map.addLayer({
    id: 'street-bus',
    type: 'line',
    source: 'bus-lanes',
    minzoom: detailZoom,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#2A6FDB',
      'line-width': ['interpolate', ['linear'], ['zoom'], 17.5, 6, 20, 14],
      'line-opacity': 0.85,
    },
  })
  map.addLayer({
    id: 'path-bands',
    type: 'fill',
    source: 'path-bands',
    minzoom: streetZoom,
    maxzoom: detailZoom,
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.85 },
  })
  map.addLayer({
    id: 'route-casing',
    type: 'line',
    source: 'route',
    maxzoom: streetZoom,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': 8 },
  })
  map.addLayer({
    id: 'route-line',
    type: 'line',
    source: 'route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': routeBlue, 'line-width': routeStripWidth(), 'line-opacity': 0.92 },
  })
  map.addLayer({
    id: 'detour-casing',
    type: 'line',
    source: 'detour',
    maxzoom: streetZoom,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': 8 },
  })
  map.addLayer({
    id: 'detour-line',
    type: 'line',
    source: 'detour',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': detourGreen, 'line-width': routeStripWidth(), 'line-opacity': 0.92 },
  })
  map.addLayer({
    id: 'street-select',
    type: 'line',
    source: 'street-select',
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: { 'line-color': routeBlue, 'line-width': coloredRoadWidth(), 'line-opacity': 1 },
  })
  map.addLayer({
    id: 'jam-line',
    type: 'line',
    source: 'jam',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['match', ['get', 'kind'], 'jam', jamOrange, 'accident', accidentPurple, jamRed],
      'line-width': eventFillWidth(),
      'line-gap-width': eventGapWidth(),
      'line-opacity': 1,
    },
  })
  map.addLayer({
    id: 'event-bands',
    type: 'fill',
    source: 'event-bands',
    minzoom: streetZoom,
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.38 },
  })
  map.addLayer({
    id: 'lane-bands',
    type: 'line',
    source: 'lane-bands',
    minzoom: laneMarkZoom,
    filter: ['==', ['get', 'closed'], '1'],
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: {
      'line-color': ['coalesce', ['get', 'color'], jamRed],
      'line-width': ['interpolate', ['exponential', 2], ['zoom'], 16, pixelsFor(displayLaneMeters, 16), 18, pixelsFor(displayLaneMeters, 18), 20, pixelsFor(displayLaneMeters, 20)] as never,
      'line-offset': markOffset(),
      'line-opacity': ['case', ['==', ['get', 'closed'], '1'], 0.8, 0],
    },
  })
  map.addLayer({
    id: 'lane-lines',
    type: 'line',
    source: 'lanes',
    minzoom: 16,
    maxzoom: streetZoom,
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: {
      'line-color': '#ffffff',
      'line-width': ['interpolate', ['linear'], ['zoom'], 16, 1, 19, 3, 21, 8],
    },
  })
  map.addLayer({
    id: 'flow-arrows',
    type: 'symbol',
    source: 'flow-arrows',
    minzoom: 13,
    maxzoom: detailZoom,
    layout: {
      'icon-image': 'route-arrow',
      'icon-size': 0.7,
      'icon-rotate': ['to-number', ['get', 'bearing']],
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
    },
  })
  map.addLayer({
    id: 'route-arrows',
    type: 'symbol',
    source: 'route',
    maxzoom: streetZoom,
    layout: {
      'symbol-placement': 'line',
      'symbol-spacing': 70,
      'icon-image': 'route-arrow',
      'icon-size': 0.55,
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
    },
  })
  map.addLayer({
    id: 'route-ends',
    type: 'circle',
    source: 'route-ends',
    paint: {
      'circle-radius': 7,
      'circle-color': ['match', ['get', 'role'], 'origin', routeBlue, 'destination', routeBlue, detourGreen],
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 2,
    },
  })
  map.addLayer({
    id: 'end-label',
    type: 'symbol',
    source: 'route-ends',
    layout: {
      'text-field': ['get', 'label'],
      'text-size': 12,
      'text-font': ['Noto Sans Regular'],
      'text-offset': [0, 0.9],
      'text-anchor': 'top',
    },
    paint: { 'text-color': '#1B2430', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 },
  })
  map.addLayer({
    id: 'tag-dot',
    type: 'circle',
    source: 'tags',
    paint: {
      'circle-radius': 5,
      'circle-color': ['match', ['get', 'kind'], 'jam', jamOrange, 'accident', accidentPurple, jamRed],
      'circle-stroke-color': '#fff',
      'circle-stroke-width': 1,
    },
  })
  map.addLayer({
    id: 'incident-handle',
    type: 'circle',
    source: 'incident-handle',
    paint: {
      'circle-radius': 9,
      'circle-color': ['match', ['get', 'kind'], 'jam', jamOrange, 'accident', accidentPurple, jamRed],
      'circle-stroke-color': '#fff',
      'circle-stroke-width': 2,
    },
  })
  map.addLayer({
    id: 'span-handles',
    type: 'circle',
    source: 'span-handles',
    paint: {
      'circle-radius': 7,
      'circle-color': '#ffffff',
      'circle-stroke-color': ['match', ['get', 'kind'], 'jam', jamOrange, 'accident', accidentPurple, jamRed],
      'circle-stroke-width': 3,
    },
  })
  map.addLayer({
    id: 'tag-label',
    type: 'symbol',
    source: 'tags',
    layout: {
      'text-field': ['get', 'label'],
      'text-size': 12,
      'text-font': ['Noto Sans Regular'],
      'text-offset': [0, -1.1],
      'text-anchor': 'bottom',
    },
    paint: {
      'text-color': '#ffffff',
      'text-halo-color': ['match', ['get', 'kind'], 'jam', jamOrange, 'accident', accidentPurple, jamRed],
      'text-halo-width': 6,
    },
  })
  map.addLayer({
    id: 'grid-box',
    type: 'line',
    source: 'grid-box',
    paint: { 'line-color': ['coalesce', ['get', 'color'], routeBlue], 'line-width': 2, 'line-dasharray': [2, 1] },
  })
  if (map.getLayer('lane-bands') && map.getLayer('street-edge')) map.moveLayer('lane-bands', 'street-edge')
}

function applyLayers(map: Map, show: { arterial: boolean; local: boolean; alley: boolean; events: boolean }) {
  for (const grade of grades) {
    const visibility = show[grade] ? 'visible' : 'none'
    for (const id of [`roads-${grade}`, `roads-hit-${grade}`, `junctions-${grade}`]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visibility)
    }
  }
  const hidden = grades.filter((grade) => !show[grade])
  const filter = hidden.length === 0 ? null : (['!', ['in', ['get', 'roadClass'], ['literal', hidden]]] as never)
  for (const id of ['street-casing', 'street-surface', 'street-edge', 'street-dash', 'street-center', 'street-stops']) {
    if (map.getLayer(id)) map.setFilter(id, filter)
  }
  const events = show.events ? 'visible' : 'none'
  for (const id of ['jam-line', 'event-bands', 'lane-bands', 'incident-handle', 'span-handles', 'tag-dot', 'tag-label']) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', events)
  }
}

function syncOverlays(
  map: Map,
  routeEdgeIds: string[],
  routeCoords: number[][] | null,
  detourCoords: number[][] | null,
  detourEnds: { origin: GeoPoint; destination: GeoPoint | null } | null,
  marks: Mark[],
  ends: { origin: NamedEnd; destination: NamedEnd } | null,
  tags: MapTag[],
  showLanes: boolean,
  closedLanes: number[],
  road: RoadProperties | null,
) {
  const route = map.getSource('route') as GeoJSONSource | undefined
  const detour = map.getSource('detour') as GeoJSONSource | undefined
  const jam = map.getSource('jam') as GeoJSONSource | undefined
  const endSource = map.getSource('route-ends') as GeoJSONSource | undefined
  const tagSource = map.getSource('tags') as GeoJSONSource | undefined
  const laneSource = map.getSource('lanes') as GeoJSONSource | undefined
  const bandSource = map.getSource('lane-bands') as GeoJSONSource | undefined
  const handleSource = map.getSource('incident-handle') as GeoJSONSource | undefined
  const spanSource = map.getSource('span-handles') as GeoJSONSource | undefined
  if (!route || !detour || !jam || !endSource || !tagSource || !laneSource || !bandSource || !handleSource || !spanSource) return
  route.setData(routeFeatures(routeCoords, routeEdgeIds, marks, map))
  detour.setData(
    detourCoords && detourCoords.length >= 2
      ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: detourCoords } }
      : emptyCollection,
  )
  const drawn = drawnMarks(marks)
  jam.setData({ type: 'FeatureCollection', features: drawn.lines })
  paintSelection(map, road, marks)
  const endFeatures = []
  if (ends) {
    endFeatures.push(pointFeature(ends.origin.point, { role: 'origin', label: ends.origin.label }))
    endFeatures.push(pointFeature(ends.destination.point, { role: 'destination', label: ends.destination.label }))
  }
  if (detourEnds) {
    endFeatures.push(pointFeature(detourEnds.origin, { role: 'detour', label: '' }))
    if (detourEnds.destination) endFeatures.push(pointFeature(detourEnds.destination, { role: 'detour', label: '' }))
  }
  endSource.setData(endFeatures.length > 0 ? { type: 'FeatureCollection', features: endFeatures } : emptyCollection)
  const pathSource = map.getSource('path-bands') as GeoJSONSource | undefined
  const eventSource = map.getSource('event-bands') as GeoJSONSource | undefined
  const flowSource = map.getSource('flow-arrows') as GeoJSONSource | undefined
  if (pathSource && eventSource && flowSource) {
    const flowFeatures = []
    if (detourCoords && detourCoords.length >= 2) {
      for (const mark of directionMarks(detourCoords, 45)) {
        flowFeatures.push(pointFeature({ lon: mark.coord[0], lat: mark.coord[1] }, { bearing: String(mark.bearing) }))
      }
    }
    for (const mark of marks) {
      const clip = paintSpan(mark.edgeIds, mark.fromM, mark.toM)
      if (!clip) continue
      for (const arrow of directionMarks(clip.coords, 40)) {
        flowFeatures.push(pointFeature({ lon: arrow.coord[0], lat: arrow.coord[1] }, { bearing: String(arrow.bearing) }))
      }
    }
    pathSource.setData(emptyCollection)
    eventSource.setData(emptyCollection)
    flowSource.setData({ type: 'FeatureCollection', features: flowFeatures })
  }
  handleSource.setData({ type: 'FeatureCollection', features: drawn.mains })
  spanSource.setData({ type: 'FeatureCollection', features: drawn.ends })
  tagSource.setData({
    type: 'FeatureCollection',
    features: drawn.mains.map((feature) => {
      const tag = (tags ?? []).find((item) => item.id === feature.properties.id)
      return { ...feature, properties: { ...feature.properties, label: tag?.label ?? '' } }
    }),
  })
  laneSource.setData(emptyCollection)
  paintLaneStrips(map, marks, showLanes ? road : null, closedLanes)
}

function drawnMarks(marks: Mark[]) {
  const lines: { type: 'Feature'; properties: Record<string, string | number>; geometry: { type: 'LineString'; coordinates: number[][] } }[] = []
  const mains: ReturnType<typeof pointFeature>[] = []
  const ends: ReturnType<typeof pointFeature>[] = []
  for (const mark of marks) {
    const clip = clipBranch(mark.edgeIds, mark.fromM, mark.toM)
    if (!clip) continue
    const shape = shapeOf(mark.edgeIds)
    const lanes = shape ? shape.numLanes.reduce((sum, count) => sum + count, 0) : 2
    const mid = clip.coords[Math.floor(clip.coords.length / 2)] ?? clip.coords[0]
    lines.push({
      type: 'Feature',
      properties: {
        kind: mark.kind,
        id: mark.id,
        lanes: Math.max(lanes, 1),
        cosLat: Math.cos(((mid?.[1] ?? 37.5) * Math.PI) / 180),
      },
      geometry: { type: 'LineString', coordinates: clip.coords },
    })
    mains.push(pointFeature(clip.mid, { id: mark.id, kind: mark.kind }))
    ends.push(pointFeature(clip.start, { id: mark.id, role: 'start', kind: mark.kind }))
    ends.push(pointFeature(clip.end, { id: mark.id, role: 'end', kind: mark.kind }))
  }
  return { lines, mains, ends }
}

function routeFeatures(routeCoords: number[][] | null, routeEdgeIds: string[], marks: Mark[], map: Map) {
  if (!routeCoords || routeCoords.length < 2) return linesFor(map, new Set(routeEdgeIds))
  const parts = routeWithoutEvents(routeCoords, marks)
  return {
    type: 'FeatureCollection' as const,
    features: parts.map((coords) => ({
      type: 'Feature' as const,
      properties: {},
      geometry: { type: 'LineString' as const, coordinates: coords },
    })),
  }
}

function routeWithoutEvents(coords: number[][], marks: Mark[]) {
  let parts = [coords]
  for (const mark of marks) {
    const clip = clipBranch(mark.edgeIds, mark.fromM, mark.toM)
    if (!clip) continue
    parts = parts.flatMap((line) => subtractNear(line, clip.coords))
  }
  return parts.filter((line) => line.length >= 2)
}

function subtractNear(line: number[][], span: number[][]) {
  const near = line.map((point) => spanDistance(point, span) <= 12)
  if (!near.some(Boolean)) return [line]
  const parts: number[][][] = []
  let run: number[][] = []
  for (let index = 0; index < line.length; index++) {
    if (near[index]) {
      if (run.length >= 2) parts.push(run)
      run = []
      continue
    }
    run.push(line[index])
  }
  if (run.length >= 2) parts.push(run)
  return parts
}

function spanDistance(point: number[], span: number[][]) {
  let best = Infinity
  for (let index = 1; index < span.length; index++) best = Math.min(best, segmentDistance(point, span[index - 1], span[index]))
  return best
}

function segmentDistance(point: number[], a: number[], b: number[]) {
  const abx = b[0] - a[0]
  const aby = b[1] - a[1]
  const denom = abx * abx + aby * aby || 1
  const t = Math.min(1, Math.max(0, ((point[0] - a[0]) * abx + (point[1] - a[1]) * aby) / denom))
  return metersBetween(point, [a[0] + abx * t, a[1] + aby * t])
}

function metersBetween(a: number[], b: number[]) {
  const lat = (((a[1] + b[1]) / 2) * Math.PI) / 180
  const dx = (a[0] - b[0]) * metersPerDegLat * Math.cos(lat)
  const dy = (a[1] - b[1]) * metersPerDegLat
  return Math.hypot(dx, dy)
}

function paintSelection(map: Map, road: RoadProperties | null, marks: Mark[]) {
  const source = map.getSource('street-select') as GeoJSONSource | undefined
  if (!source) return
  if (!road) {
    source.setData(emptyCollection)
    return
  }
  const whole = clipBranch(road.edge_id, 0, null)
  if (!whole) {
    source.setData(emptyCollection)
    return
  }
  const branch = branchOf(road.edge_id)
  const cuts = marks
    .filter((mark) => branch != null && branchOf(mark.edgeIds) === branch)
    .map((mark) => clipBranch(mark.edgeIds, mark.fromM, mark.toM))
    .flatMap((clip) => (clip ? [[clip.fromM, clip.toM] as [number, number]] : []))
    .sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const cut of cuts) {
    const last = merged[merged.length - 1]
    if (last && cut[0] <= last[1]) last[1] = Math.max(last[1], cut[1])
    else merged.push([cut[0], cut[1]])
  }
  const features = []
  let cursor = 0
  for (const [from, to] of merged) {
    if (from - cursor > 1.5) {
      const piece = roadLine(road.edge_id, cursor, from)
      if (piece) features.push(piece)
    }
    cursor = Math.max(cursor, to)
  }
  if (whole.lengthM - cursor > 1.5) {
    const piece = roadLine(road.edge_id, cursor, whole.lengthM)
    if (piece) features.push(piece)
  }
  source.setData({ type: 'FeatureCollection', features })
}

function roadLine(edgeIds: string[], fromM: number, toM: number) {
  const clip = clipBranch(edgeIds, fromM, toM)
  if (!clip || clip.coords.length < 2) return null
  const shape = shapeOf(edgeIds)
  const lanes = shape ? shape.numLanes.reduce((sum, count) => sum + (Number.isFinite(count) ? count : 0), 0) : 2
  const mid = clip.coords[Math.floor(clip.coords.length / 2)] ?? clip.coords[0]
  return {
    type: 'Feature' as const,
    properties: { lanes: Math.max(lanes, 1), cosLat: Math.cos((((mid?.[1] ?? 37.5) * Math.PI) / 180)) },
    geometry: { type: 'LineString' as const, coordinates: clip.coords },
  }
}

function paintLaneStrips(map: Map, marks: Mark[], road: RoadProperties | null, closedLanes: number[]) {
  const source = map.getSource('lane-bands') as GeoJSONSource | undefined
  if (!source) return
  const active = road ? marks.find((mark) => mark.kind !== 'jam' && mark.edgeIds.join('|') === road.edge_id.join('|')) : undefined
  const clip = active ? paintSpan(active.edgeIds, active.fromM, active.toM) : null
  if (!active || !clip) {
    source.setData(emptyCollection)
    return
  }
  const total = road ? road.numLanes.reduce((sum, count) => sum + (Number.isFinite(count) ? count : 0), 0) : 0
  if (total <= 0) {
    source.setData(emptyCollection)
    return
  }
  const mid = clip.coords[Math.floor(clip.coords.length / 2)] ?? clip.coords[0]
  const cosLat = Math.cos((((mid?.[1] ?? 37.5) * Math.PI) / 180))
  const color = eventColor(active.kind)
  const features = []
  for (let index = 0; index < total; index++) {
    features.push({
      type: 'Feature' as const,
      properties: {
        lane: String(index),
        laneId: String(index),
        closed: closedLanes.includes(index) ? '1' : '0',
        color,
        offsetM: (index - (total - 1) / 2) * displayLaneMeters,
        cosLat,
      },
      geometry: { type: 'LineString' as const, coordinates: clip.coords },
    })
  }
  source.setData({ type: 'FeatureCollection', features })
}

function paintMarkGeometry(
  map: Map,
  marks: Mark[],
  road: RoadProperties | null,
  closedLanes: number[],
  routeCoords: number[][] | null,
) {
  const drawn = drawnMarks(marks)
  ;(map.getSource('jam') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: drawn.lines })
  ;(map.getSource('span-handles') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: drawn.ends })
  ;(map.getSource('incident-handle') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: drawn.mains })
  paintSelection(map, road, marks)
  const route = map.getSource('route') as GeoJSONSource | undefined
  if (route && routeCoords && routeCoords.length >= 2) route.setData(routeFeatures(routeCoords, [], marks, map))
  paintLaneStrips(map, marks, road, closedLanes)
}

function moveSpan(
  map: Map,
  marks: Mark[],
  drag: { id: string; role: 'start' | 'end' },
  point: GeoPoint,
  reset = false,
  road: RoadProperties | null = null,
  closedLanes: number[] = [],
  routeCoords: number[][] | null = null,
) {
  if (reset) {
    paintMarkGeometry(map, marks, road, closedLanes, routeCoords)
    return null
  }
  const mark = marks.find((item) => item.id === drag.id)
  const hit = mark ? projectOnto(mark.edgeIds, point) : null
  if (!mark || !hit) return null
  const lo = mark.limitFromM ?? 0
  const hi = mark.limitToM ?? Number.POSITIVE_INFINITY
  const along = Math.min(hi, Math.max(lo, hit.along))
  let fromM = drag.role === 'start' ? Math.min(along, (mark.toM ?? along) - 5) : (mark.fromM ?? lo)
  let toM = drag.role === 'end' ? Math.max(along, (mark.fromM ?? lo) + 5) : (mark.toM ?? along)
  fromM = Math.min(hi, Math.max(lo, fromM))
  toM = Math.min(hi, Math.max(lo, toM))
  paintMarkGeometry(
    map,
    marks.map((item) => (item.id === mark.id ? { ...item, fromM, toM } : item)),
    road,
    closedLanes,
    routeCoords,
  )
  return drag.role === 'start' ? fromM : toM
}

function markFeature(segment: { coords: number[][]; cosLat: number; roadClass: string }, offsetM: number, kind: string) {
  return {
    type: 'Feature' as const,
    properties: { offsetM, cosLat: segment.cosLat, roadClass: segment.roadClass, kind },
    geometry: { type: 'LineString' as const, coordinates: segment.coords },
  }
}

function extendEnds(coords: number[][], meters: number) {
  if (coords.length < 2 || meters <= 0) return coords
  const tip = (atStart: boolean) => {
    const head = atStart ? 0 : coords.length - 1
    const tail = atStart ? 1 : coords.length - 2
    const lat = coords[head][1]
    const lonScale = metersPerDegLat * Math.cos((lat * Math.PI) / 180)
    const dx = (coords[head][0] - coords[tail][0]) * lonScale
    const dy = (coords[head][1] - coords[tail][1]) * metersPerDegLat
    const len = Math.hypot(dx, dy) || 1
    return [coords[head][0] + ((dx / len) * meters) / lonScale, coords[head][1] + ((dy / len) * meters) / metersPerDegLat]
  }
  return [tip(true), ...coords, tip(false)]
}

function paintStreetLines(map: Map) {
  const surface = map.getSource('street-surface') as GeoJSONSource | undefined
  const marks = map.getSource('street-marks') as GeoJSONSource | undefined
  if (!surface || !marks) return
  const started = performance.now()
  const segments = streetSegments()
  const roads = []
  const dividers = []
  for (const segment of segments) {
    if (segment.coords.length < 2 || segment.lanes <= 0) continue
    roads.push({
      type: 'Feature' as const,
      id: segment.id,
      properties: { lanes: segment.lanes, cosLat: segment.cosLat, roadClass: segment.roadClass },
      geometry: { type: 'LineString' as const, coordinates: extendEnds(segment.coords, 10) },
    })
    const half = (segment.lanes * displayLaneMeters) / 2
    const centerAt = segment.bidirectional && segment.dirLanes.length === 2 ? segment.dirLanes[0] : -1
    for (const side of [half, -half]) {
      dividers.push(markFeature(segment, side, 'edge'))
    }
    for (let index = 1; index < segment.lanes; index++) {
      const kind = index === centerAt ? 'center' : 'lane'
      dividers.push(markFeature(segment, (index - segment.lanes / 2) * displayLaneMeters, kind))
    }
  }
  surface.setData({ type: 'FeatureCollection', features: roads })
  marks.setData({ type: 'FeatureCollection', features: dividers })
  console.info(`street lines ${roads.length} marks ${dividers.length} ms ${(performance.now() - started).toFixed(1)}`)
}

function buildingAt(map: Map, point: MapMouseEvent['point']) {
  if (!map.getLayer('block-buildings')) return ''
  const hit = map.queryRenderedFeatures(point, { layers: ['block-buildings'] })[0]
  const props = hit?.properties
  if (!props) return ''
  for (const key of ['name', 'name_ko', 'name:ko']) {
    const value = props[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

function linesFor(map: Map, want: Set<string>) {
  if (want.size === 0 || !map.getSource('roads')) return emptyCollection
  const features: { type: 'Feature'; properties: Record<string, string>; geometry: MapGeoJSONFeature['geometry'] }[] = []
  const seen = new Set<string | number>()
  for (const feature of map.querySourceFeatures('roads')) {
    if (feature.id == null || seen.has(feature.id)) continue
    seen.add(feature.id)
    const ids = normalize(feature.properties as RoadProperties).edge_id
    if (!ids.some((id) => want.has(id))) continue
    features.push({ type: 'Feature', properties: {}, geometry: feature.geometry })
  }
  return { type: 'FeatureCollection' as const, features }
}

function pointFeature(point: GeoPoint, properties: Record<string, string>) {
  return {
    type: 'Feature' as const,
    properties,
    geometry: { type: 'Point' as const, coordinates: [point.lon, point.lat] },
  }
}

function addArrow(map: Map) {
  if (map.hasImage('route-arrow')) return
  const size = 16
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.moveTo(3, 2)
  ctx.lineTo(13, 8)
  ctx.lineTo(3, 14)
  ctx.closePath()
  ctx.fill()
  map.addImage('route-arrow', ctx.getImageData(0, 0, size, size), { pixelRatio: 2 })
}

function normalize(props: RoadProperties): RoadProperties {
  return {
    ...props,
    edge_id: asList(props.edge_id),
    type: asList(props.type),
    priority: asList(props.priority).map(Number),
    speed: asList(props.speed).map(Number),
    numLanes: asList(props.numLanes).map(Number),
    isBidirectional: props.isBidirectional === true || String(props.isBidirectional) === 'true',
    roadClass: props.roadClass,
  }
}

function asList<T>(value: T | T[] | string): T[] {
  if (Array.isArray(value)) return value
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      if (Array.isArray(parsed)) return parsed as T[]
    } catch {
      /* a plain string */
    }
    return [value as T]
  }
  return [value]
}
