import type { StyleSpecification } from 'maplibre-gl'
import type { RoadClass } from '../types'

export const roadsUrl = '/data/roads.geojson'
export const junctionsUrl = '/data/junctions.geojson'
export const mapStyleUrl = 'https://tiles.openfreemap.org/styles/positron'

export const blankMapStyle: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#E6E9EC' } }],
}

export const roadClassLabel: Record<RoadClass, string> = {
  arterial: '간선',
  local: '이면도로',
  alley: '골목',
}

export const roadClassColor: Record<RoadClass, string> = {
  arterial: '#2C3A4F',
  local: '#8E98A6',
  alley: '#C5CCD6',
}
