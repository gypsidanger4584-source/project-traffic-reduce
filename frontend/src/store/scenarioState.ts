import type { Scenario } from '../types'

export const emptyScenario = (): Scenario => ({
  id: 'draft',
  name: '시나리오',
  areaLabel: '강남~양재',
  window: { start: '18:00', end: '19:00' },
  editorMode: 'simple',
  controlMode: 'baseline',
  ods: [],
  traffic: { hours: [] },
  incidents: [],
  edits: [],
})
