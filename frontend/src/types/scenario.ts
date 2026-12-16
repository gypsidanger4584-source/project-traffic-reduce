/** A point on the map. lon is x, lat is y. */
export interface GeoPoint {
  lon: number
  lat: number
}

export interface TimeWindow {
  /** "HH:mm" */
  start: string
  /** "HH:mm" */
  end: string
}

export type EditorMode = 'simple' | 'detail'

/** Four arms of the comparison. Baseline is unmodified SUMO driving. */
export type ControlMode = 'baseline' | 'grid' | 'v2v' | 'hybrid'

export type RouteMode = 'auto' | 'manual'

export interface Place {
  id: string
  label: string
  point: GeoPoint
}

/** One origin-destination flow. Auto and manual routes share this shape. */
export interface OdFlow {
  id: string
  origin: Place
  destination: Place
  /** Vehicles per hour after the multiplier. */
  vehiclesPerHour: number
  /** Unedited demand for this window, vehicles per hour. */
  baselineVehiclesPerHour: number
  /** 1 is the baseline volume. */
  multiplier: number
  routeMode: RouteMode
  /** SUMO edge ids, in travel order. Empty until a route exists. */
  edgeIds: string[]
}

export interface HourlyVolume {
  /** "HH:mm" */
  time: string
  baselineVehiclesPerHour: number
  vehiclesPerHour: number
}

interface EditBase {
  id: string
  label: string
  /** SUMO edge ids this edit applies to. */
  edgeIds: string[]
}

export interface SignalEdit extends EditBase {
  kind: 'signal'
  junctionId: string
  cycleSec: number
  straightSec: number
  leftSec: number
  crossSec: number
}

export interface ConstructionEdit extends EditBase {
  kind: 'construction'
  lanesClosed: number
  window: TimeWindow
}

export interface AccidentEdit extends EditBase {
  kind: 'accident'
  lanesClosed: number
  window: TimeWindow
}

export interface SpeedEdit extends EditBase {
  kind: 'speed'
  fromKmh: number
  toKmh: number
}

export interface AlleyEdit extends EditBase {
  kind: 'alley'
  widthM: number
  allowDetour: boolean
}

export interface BusLaneEdit extends EditBase {
  kind: 'busLane'
  enabled: boolean
}

export type EnforcementMode = 'none' | 'point' | 'section'

export interface EnforcementEdit extends EditBase {
  kind: 'enforcement'
  mode: EnforcementMode
}

export interface TrafficDeltaEdit extends EditBase {
  kind: 'traffic'
  delta: number
}

export type RoadEdit =
  | SignalEdit
  | ConstructionEdit
  | AccidentEdit
  | SpeedEdit
  | AlleyEdit
  | BusLaneEdit
  | EnforcementEdit
  | TrafficDeltaEdit

/** Auto and manual routes share this. A manual edit replaces edgeIds on the same object. */
export type OD = OdFlow

export type ActiveTool = 'none' | 'autoRoute' | 'manualRoute' | 'incident' | 'traffic' | 'detour'

export type IncidentKind = 'construction' | 'accident' | 'jam'

/** A named point along a road. meters is what the user typed. The map does not clip the line to it. */
export interface RoadSpan {
  roadName: string
  meters: number | null
}

/** A closure drawn with the incident tool. Not a speed or signal edit. */
export interface Incident {
  id: string
  kind: IncidentKind
  edgeIds: string[]
  /** How many lanes are closed. Same length as closedLanes. */
  lanesClosed: number
  /** 0-based indexes across the drawn lanes. */
  closedLanes: number[]
  spanFrom: RoadSpan | null
  spanTo: RoadSpan | null
  /** Meters along the branch. The span cannot grow past these. Null until the first save. */
  limitFromM: number | null
  limitToM: number | null
  window: TimeWindow
  point: GeoPoint | null
}

/** Hourly volume for the open window. Vehicles per hour stay 0 until a profile is loaded. */
export interface TrafficProfile {
  hours: HourlyVolume[]
}

export interface DetourDraw {
  origin: GeoPoint
  destination: GeoPoint | null
  coords: number[][]
}

export interface Scenario {
  id: string
  name: string
  areaLabel: string
  window: TimeWindow
  editorMode: EditorMode
  controlMode: ControlMode
  ods: OD[]
  traffic: TrafficProfile
  incidents: Incident[]
  edits: RoadEdit[]
  detour: DetourDraw | null
}
