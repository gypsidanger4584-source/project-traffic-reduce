import type { GeoPoint } from './types'

/** Same length as SimWorld.CELL_METERS. */
export const GRID_METERS = 300

const METERS_PER_DEG_LAT = 111_320

function metersPerDegLon(lat: number): number {
  return METERS_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180)
}

export function distanceMeters(a: GeoPoint, b: GeoPoint): number {
  const north = (b.lat - a.lat) * METERS_PER_DEG_LAT
  const east = (b.lon - a.lon) * metersPerDegLon((a.lat + b.lat) / 2)
  return Math.hypot(north, east)
}

/** Pull `point` back toward `anchor` so the straight distance is at most one cell. */
export function clampToGrid(anchor: GeoPoint, point: GeoPoint): GeoPoint {
  const lonScale = metersPerDegLon(anchor.lat)
  const north = (point.lat - anchor.lat) * METERS_PER_DEG_LAT
  const east = (point.lon - anchor.lon) * lonScale
  const dist = Math.hypot(north, east)
  if (dist <= GRID_METERS || dist === 0) return { lon: point.lon, lat: point.lat }
  const scale = GRID_METERS / dist
  return {
    lon: anchor.lon + (east * scale) / lonScale,
    lat: anchor.lat + (north * scale) / METERS_PER_DEG_LAT,
  }
}

export function insideGrid(anchor: GeoPoint, point: GeoPoint): boolean {
  return distanceMeters(anchor, point) <= GRID_METERS + 0.5
}
