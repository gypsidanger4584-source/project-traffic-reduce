import { useEffect, useRef } from 'react'
import { LngLatBounds, Map, NavigationControl, Popup } from 'maplibre-gl'
import type { GeoJSONSource, MapGeoJSONFeature, MapLayerMouseEvent, MapMouseEvent } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { clampToGrid, distanceMeters } from '../gridMeters'
import type { ActiveTool, GeoPoint, RoadClass, RoadProperties } from '../types'
import {
  blankMapStyle,
  junctionsUrl,
  mapStyleUrl,
  roadClassColor,
  roadClassLabel,
  roadsUrl,
} from '../services/roadLayer'

const grades: RoadClass[] = ['alley', 'local', 'arterial']
const layerIds = grades.flatMap((grade) => [`junctions-${grade}`, `roads-${grade}`])

const minZoom: Record<RoadClass, number> = {
  arterial: 0,
  local: 13,
  alley: 15,
}

export function RoadMap({
  showAlleys,
  showBasemap,
  activeTool,
  selectedRoad,
  onSelect,
  onAutoRoute,
  onManualRoad,
}: {
  showAlleys: boolean
  showBasemap: boolean
  activeTool: ActiveTool
  selectedRoad: RoadProperties | null
  onSelect: (road: RoadProperties | null) => void
  onAutoRoute: (origin: GeoPoint, destination: GeoPoint, edgeIds: string[]) => void
  onManualRoad: (road: RoadProperties, point: GeoPoint) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const mapRef = useRef<Map | null>(null)
  const popupRef = useRef<Popup | null>(null)
  const hovered = useRef<string | number | null>(null)
  const selected = useRef<string | number | null>(null)
  const showAlleysRef = useRef(showAlleys)
  const showBasemapRef = useRef(showBasemap)
  const toolRef = useRef(activeTool)
  const onSelectRef = useRef(onSelect)
  const onAutoRef = useRef(onAutoRoute)
  const onManualRef = useRef(onManualRoad)
  showAlleysRef.current = showAlleys
  showBasemapRef.current = showBasemap
  toolRef.current = activeTool
  onSelectRef.current = onSelect
  onAutoRef.current = onAutoRoute
  onManualRef.current = onManualRoad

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
      boxZoom: false,
    })
    mapRef.current = map
    map.addControl(new NavigationControl(), 'top-right')
    const popup = new Popup({ closeButton: true, offset: 12, maxWidth: '280px' })
    popupRef.current = popup
    popup.on('close', () => {
      paint(map, 'selected', selected, null)
      onSelectRef.current(null)
    })

    function onMove(event: MapLayerMouseEvent) {
      map.getCanvas().style.cursor = cursorFor(toolRef.current)
      const id = event.features?.[0]?.id
      if (id == null) return
      paint(map, 'hover', hovered, id)
    }

    function onLeave() {
      map.getCanvas().style.cursor = cursorFor(toolRef.current)
      paint(map, 'hover', hovered, null)
    }

    let dragFrom: GeoPoint | null = null
    let dragTo: GeoPoint | null = null
    let suppressClick = false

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
      const sw = map.project([Math.min(origin.lon, destination.lon), Math.min(origin.lat, destination.lat)])
      const ne = map.project([Math.max(origin.lon, destination.lon), Math.max(origin.lat, destination.lat)])
      const box: [[number, number], [number, number]] = [
        [Math.min(sw.x, ne.x) - 4, Math.min(sw.y, ne.y) - 4],
        [Math.max(sw.x, ne.x) + 4, Math.max(sw.y, ne.y) + 4],
      ]
      const layers = grades.map((grade) => `roads-${grade}`).filter((id) => map.getLayer(id))
      const found = layers.length === 0 ? [] : map.queryRenderedFeatures(box, { layers })
      found.sort((a, b) => {
        const left = lineStart(a)
        const right = lineStart(b)
        if (!left || !right) return 0
        return distanceMeters(origin, left) - distanceMeters(origin, right)
      })
      const edgeIds: string[] = []
      for (const feature of found) {
        for (const id of normalize(feature.properties as RoadProperties).edge_id) {
          if (!edgeIds.includes(id)) edgeIds.push(id)
        }
      }
      onAutoRef.current(origin, destination, edgeIds)
    }

    function onMouseDown(event: MapMouseEvent) {
      if (!event.originalEvent.shiftKey) return
      event.preventDefault()
      map.dragPan.disable()
      dragFrom = { lon: event.lngLat.lng, lat: event.lngLat.lat }
      dragTo = dragFrom
      setBox(map, dragFrom, dragTo)
    }

    function onMouseMove(event: MapMouseEvent) {
      if (!dragFrom) return
      dragTo = clampToGrid(dragFrom, { lon: event.lngLat.lng, lat: event.lngLat.lat })
      setBox(map, dragFrom, dragTo)
    }

    function onClick(event: MapLayerMouseEvent) {
      if (suppressClick) {
        suppressClick = false
        return
      }
      const feature = event.features?.[0]
      if (!feature || feature.id == null) return
      const road = normalize(feature.properties as RoadProperties)
      const point = { lon: event.lngLat.lng, lat: event.lngLat.lat }
      if (event.originalEvent.ctrlKey) {
        event.originalEvent.preventDefault()
        onManualRef.current(road, point)
        return
      }
      paint(map, 'selected', selected, feature.id)
      onSelectRef.current(road)
      popup.setLngLat(event.lngLat).setDOMContent(popupNode(road)).addTo(map)
    }

    map.on('mousedown', onMouseDown)
    map.on('mousemove', onMouseMove)
    map.on('mouseup', finishDrag)
    window.addEventListener('mouseup', finishDrag)

    function bind() {
      for (const id of grades.map((grade) => `roads-${grade}`)) {
        map.off('mousemove', id, onMove)
        map.off('mouseleave', id, onLeave)
        map.off('click', id, onClick)
        map.on('mousemove', id, onMove)
        map.on('mouseleave', id, onLeave)
        map.on('click', id, onClick)
      }
    }

    map.on('style.load', () => {
      if (dead) return
      quietBasemap(map, showBasemapRef.current)
      ensureRoads(map)
      applyAlley(map, showAlleysRef.current)
      bind()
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
      window.removeEventListener('mouseup', finishDrag)
      popup.remove()
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    applyAlley(map, showAlleys)
  }, [showAlleys])

  useEffect(() => {
    const map = mapRef.current
    if (!map || selectedRoad != null) return
    paint(map, 'selected', selected, null)
    popupRef.current?.remove()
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

  return <div ref={host} style={{ width: '100%', height: '100%' }} />
}

function setBox(map: Map, a: GeoPoint | null, b: GeoPoint | null) {
  const source = map.getSource('grid-box') as GeoJSONSource | undefined
  if (!source) return
  if (!a || !b) {
    source.setData({ type: 'FeatureCollection', features: [] })
    return
  }
  source.setData({
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [a.lon, a.lat],
          [b.lon, a.lat],
          [b.lon, b.lat],
          [a.lon, b.lat],
          [a.lon, a.lat],
        ],
      ],
    },
  })
}

function lineStart(feature: MapGeoJSONFeature): GeoPoint | null {
  const geometry = feature.geometry
  if (geometry.type !== 'LineString' || geometry.coordinates.length === 0) return null
  const [lon, lat] = geometry.coordinates[0]
  return { lon, lat }
}

function cursorFor(tool: ActiveTool): string {
  if (tool === 'incident' || tool === 'autoRoute' || tool === 'manualRoute') return 'crosshair'
  if (tool === 'traffic') return 'default'
  return 'pointer'
}

function paint(
  map: Map,
  key: 'hover' | 'selected',
  slot: { current: string | number | null },
  id: string | number | null,
) {
  if (!map.getSource('roads')) return
  if (slot.current != null) map.setFeatureState({ source: 'roads', id: slot.current }, { [key]: false })
  slot.current = id
  if (id != null) map.setFeatureState({ source: 'roads', id }, { [key]: true })
}

function quietBasemap(map: Map, basemap: boolean) {
  if (!basemap) return
  for (const layer of map.getStyle().layers ?? []) {
    if (layerIds.includes(layer.id)) continue
    if (layer.type === 'line' || layer.type === 'fill') map.setLayoutProperty(layer.id, 'visibility', 'none')
    if (layer.type === 'symbol' && !/country|state|city|town|place/.test(layer.id)) {
      map.setLayoutProperty(layer.id, 'visibility', 'none')
    }
  }
}

function ensureRoads(map: Map) {
  if (map.getSource('roads')) return
  map.addSource('roads', { type: 'geojson', data: roadsUrl })
  map.addSource('grid-box', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  map.addSource('junctions', { type: 'geojson', data: junctionsUrl })
  for (const grade of grades) {
    map.addLayer({
      id: `junctions-${grade}`,
      type: 'fill',
      source: 'junctions',
      filter: ['==', ['get', 'roadClass'], grade],
      minzoom: minZoom[grade],
      paint: { 'fill-color': roadClassColor[grade], 'fill-opacity': 0.96 },
    })
    map.addLayer({
      id: `roads-${grade}`,
      type: 'line',
      source: 'roads',
      filter: ['==', ['get', 'roadClass'], grade],
      minzoom: minZoom[grade],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          '#2B5FD9',
          ['boolean', ['feature-state', 'hover'], false],
          '#4C6FD6',
          roadClassColor[grade],
        ],
        'line-width':
          grade === 'arterial'
            ? ['interpolate', ['linear'], ['zoom'], 11, 1.6, 14, 3.4, 17, 7]
            : grade === 'local'
              ? ['interpolate', ['linear'], ['zoom'], 13, 0.7, 16, 2.4]
              : ['interpolate', ['linear'], ['zoom'], 15, 0.5, 18, 1.6],
      },
    })
  }
  map.addLayer({
    id: 'grid-box',
    type: 'line',
    source: 'grid-box',
    paint: { 'line-color': '#2B5FD9', 'line-width': 2, 'line-dasharray': [2, 1] },
  })
}

function applyAlley(map: Map, show: boolean) {
  const visibility = show ? 'visible' : 'none'
  if (map.getLayer('roads-alley')) map.setLayoutProperty('roads-alley', 'visibility', visibility)
  if (map.getLayer('junctions-alley')) map.setLayoutProperty('junctions-alley', 'visibility', visibility)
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

function popupNode(road: RoadProperties): HTMLElement {
  const root = document.createElement('div')
  const title = document.createElement('strong')
  title.textContent = road.name || road.edge_id[0] || '도로'
  root.append(title)
  const grade = document.createElement('div')
  grade.textContent = roadClassLabel[road.roadClass] ?? road.roadClass
  root.append(grade)
  road.edge_id.forEach((id, index) => {
    const line = document.createElement('div')
    const kmh = Math.round(road.speed[index] * 3.6)
    line.textContent = `${id} · ${road.speed[index]} m/s (${kmh} km/h) · ${road.numLanes[index]}차로`
    root.append(line)
  })
  return root
}
