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
export const hoverBlue = '#4C6FD6'
export const hoverOutline = '#1E3A8A'
export const asphalt = '#5C6570'
export const asphaltMid = '#8E97A3'
export const laneWhite = '#F7F9FC'
export const centerYellow = '#E2B43A'
export const jamRed = '#E23B3B'
export const jamOrange = '#E07A1F'
export const accidentPurple = '#7A3FF2'
export const jamYellow = '#E6B325'
export const detourGreen = '#2E9B5A'

export const stoplinesUrl = '/data/stoplines.geojson'
export const busLanesUrl = '/data/bus-lanes.geojson'

export function eventColor(kind: string) {
  if (kind === 'jam') return jamOrange
  if (kind === 'accident') return accidentPurple
  return jamRed
}
