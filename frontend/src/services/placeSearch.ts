import { loadRoadIndex, networkBounds, searchRoads } from './roadNetwork'
import type { GeoPoint } from '../types'

export type PlaceHit = { label: string; point: GeoPoint; kind: 'road' | 'building' | 'address' }

type NominatimHit = {
  lat: string
  lon: string
  name?: string
  display_name?: string
  category?: string
  type?: string
}

const roadTypes = new Set([
  'motorway',
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'unclassified',
  'residential',
  'living_street',
  'service',
])

/** Road names come from the loaded network. Buildings and lot numbers come from Nominatim, via the Vite proxy. */
export async function searchPlaces(query: string): Promise<PlaceHit[]> {
  const q = query.trim()
  if (q.length < 2) return []
  await loadRoadIndex()
  const roads: PlaceHit[] = searchRoads(q).map((hit) => ({ ...hit, kind: 'road' as const }))
  const remote = await nominatim(q)
  const seen = new Set(roads.map((hit) => hit.label))
  const extra = remote.filter((hit) => !seen.has(hit.label))
  const exact = roads.filter((hit) => hit.label === q)
  const partial = roads.filter((hit) => hit.label !== q)
  return [...exact, ...extra, ...partial].slice(0, 8)
}

async function nominatim(query: string): Promise<PlaceHit[]> {
  const bounds = networkBounds()
  const params = new URLSearchParams({
    format: 'jsonv2',
    q: query,
    limit: '6',
    'accept-language': 'ko',
    countrycodes: 'kr',
  })
  if (bounds) {
    params.set('viewbox', `${bounds.west},${bounds.north},${bounds.east},${bounds.south}`)
    params.set('bounded', '1')
  }
  try {
    const res = await fetch(`/geocode?${params}`)
    if (!res.ok) return []
    const data = (await res.json()) as NominatimHit[]
    if (!Array.isArray(data)) return []
    return data.flatMap((hit) => toHit(hit, bounds))
  } catch {
    return []
  }
}

function toHit(hit: NominatimHit, bounds: ReturnType<typeof networkBounds>): PlaceHit[] {
  const lat = Number(hit.lat)
  const lon = Number(hit.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return []
  if (bounds && (lon < bounds.west || lon > bounds.east || lat < bounds.south || lat > bounds.north)) return []
  const label = placeLabel(hit)
  if (!label) return []
  return [{ label, point: { lon, lat }, kind: placeKind(hit) }]
}

function placeLabel(hit: NominatimHit) {
  const name = hit.name?.trim()
  if (name && !/^\d+$/.test(name)) return name
  const parts = (hit.display_name ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  return parts.slice(0, 3).join(' ')
}

function placeKind(hit: NominatimHit): PlaceHit['kind'] {
  if (hit.category === 'highway' && roadTypes.has(hit.type ?? '')) return 'road'
  if (hit.name?.trim()) return 'building'
  return 'address'
}
