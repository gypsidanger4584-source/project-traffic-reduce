import type { StyleSpecification } from 'maplibre-gl'
import type { RoadClass } from '../types'

export const roadsUrl = '/data/roads.geojson'
export const junctionsUrl = '/data/junctions.geojson'
export const mapStyleUrl = 'https://tiles.openfreemap.org/styles/positron'

export const blankMapStyle: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#F4F6F8' } }],
}

export const roadClassLabel: Record<RoadClass, string> = {
  arterial: '간선',
  local: '이면도로',
  alley: '골목',
}

export const roadClassColor: Record<RoadClass, string> = {
  arterial: '#8E97A3',
  local: '#C5CCD6',
  alley: '#DDE1E6',
}

export const routeBlue = '#2B5FD9'
export const jamRed = '#E23B3B'
export const jamYellow = '#E6B325'
export const detourGreen = '#2E9B5A'
