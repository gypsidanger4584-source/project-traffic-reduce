import type { GeoPoint, Incident, OD, RoadEdit, RoadProperties, Scenario, TrafficProfile } from '../types'

export const ROUTE_OD_ID = 'route'
export type ManualClickResult = 'added' | 'removed' | 'too-far'

/** In-memory edits. Swap this for HTTP later. Pages talk to the store, the store talks here. */
export interface EditorApi {
  addIncident(scenario: Scenario, incident: Incident): Scenario
  setTraffic(scenario: Scenario, traffic: TrafficProfile): Scenario
  upsertOd(scenario: Scenario, od: OD): Scenario
  upsertRoadEdit(scenario: Scenario, edit: RoadEdit): Scenario
  clearRoad(scenario: Scenario, edgeKey: string): Scenario
  dropIncident(scenario: Scenario, edgeKey: string): Scenario
  manualClick(scenario: Scenario, road: RoadProperties, point: GeoPoint): {
    scenario: Scenario
    result: ManualClickResult
  }
}

function replaceById<T extends { id: string }>(items: T[], next: T): T[] {
  const index = items.findIndex((item) => item.id === next.id)
  if (index < 0) return [...items, next]
  return items.map((item, i) => (i === index ? next : item))
}

export const memoryEditorApi: EditorApi = {
  addIncident(scenario, incident) {
    return { ...scenario, incidents: replaceById(scenario.incidents, incident) }
  },
  setTraffic(scenario, traffic) {
    return { ...scenario, traffic }
  },
  upsertOd(scenario, od) {
    return { ...scenario, ods: replaceById(scenario.ods, od) }
  },
  upsertRoadEdit(scenario, edit) {
    return { ...scenario, edits: replaceById(scenario.edits, edit) }
  },
  clearRoad(scenario, edgeKey) {
    return {
      ...scenario,
      edits: scenario.edits.filter((edit) => edit.edgeIds.join('|') !== edgeKey),
      incidents: scenario.incidents.filter((incident) => incident.edgeIds.join('|') !== edgeKey),
    }
  },
  dropIncident(scenario, edgeKey) {
    return {
      ...scenario,
      incidents: scenario.incidents.filter((incident) => incident.edgeIds.join('|') !== edgeKey),
      edits: scenario.edits.filter(
        (edit) => edit.edgeIds.join('|') !== edgeKey || (edit.kind !== 'construction' && edit.kind !== 'accident'),
      ),
    }
  },
  manualClick(scenario, road, point) {
    const ids = road.edge_id
    const current = scenario.ods.find((od) => od.id === ROUTE_OD_ID)
    if (current && ids.length > 0 && ids.every((id) => current.edgeIds.includes(id))) {
      const edgeIds = current.edgeIds.filter((id) => !ids.includes(id))
      if (edgeIds.length === 0) {
        return {
          scenario: { ...scenario, ods: scenario.ods.filter((od) => od.id !== ROUTE_OD_ID) },
          result: 'removed',
        }
      }
      return {
        scenario: { ...scenario, ods: replaceById(scenario.ods, { ...current, routeMode: 'manual', edgeIds }) },
        result: 'removed',
      }
    }
    const edgeIds = current ? [...current.edgeIds] : []
    for (const id of ids) {
      if (!edgeIds.includes(id)) edgeIds.push(id)
    }
    const od: OD = {
      id: ROUTE_OD_ID,
      origin: current?.origin ?? { id: 'origin', label: '출발', point },
      destination: { id: 'destination', label: '도착', point },
      vehiclesPerHour: current?.vehiclesPerHour ?? 0,
      baselineVehiclesPerHour: current?.baselineVehiclesPerHour ?? 0,
      multiplier: current?.multiplier ?? 1,
      routeMode: 'manual',
      edgeIds,
    }
    return { scenario: { ...scenario, ods: replaceById(scenario.ods, od) }, result: 'added' }
  },
}
