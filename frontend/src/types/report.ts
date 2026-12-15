import type { ControlMode } from './scenario'

export interface TimedValue {
  /** "HH:mm" */
  time: string
  baseline: number
  scenario: number
}

export interface ReportMetric {
  key: 'travelTimeMin' | 'waitSec' | 'speedKmh' | 'volumePerHour'
  label: string
  unit: string
  baseline: number
  scenario: number
  /** (scenario - baseline) / baseline. Negative means the scenario is lower. */
  deltaRatio: number
}

export interface Report {
  scenarioId: string
  /** ISO-8601 */
  generatedAt: string
  summary: string
  controlMode: ControlMode
  metrics: ReportMetric[]
  travelTimeByTime: TimedValue[]
  volumeByTime: TimedValue[]
  speedByTime: TimedValue[]
}
