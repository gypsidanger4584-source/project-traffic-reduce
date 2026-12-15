export type RoadClass = 'arterial' | 'local' | 'alley'

export interface RoadProperties {
  edge_id: string[]
  type: string[]
  priority: number[]
  speed: number[]
  numLanes: number[]
  name: string
  isBidirectional: boolean
  roadClass: RoadClass
}
