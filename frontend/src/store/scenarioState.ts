import type { Scenario } from '../types'

export const emptyScenario = (): Scenario => ({
  id: 'draft',
  name: '시나리오',
  areaLabel: '한강 이남 서울',
  window: { start: '18:00', end: '19:00' },
  editorMode: 'detail',
  controlMode: 'baseline',
  ods: [],
  traffic: { hours: [] },
  incidents: [],
  edits: [],
  detour: null,
})
