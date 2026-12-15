import type { Report, Scenario } from '../types'

/** Swap this for the real HTTP client later. The pages only see this shape. */
export interface SimulationApi {
  run(scenario: Scenario): Promise<Report>
}

export class NotImplementedSimulationApi implements SimulationApi {
  run(_scenario: Scenario): Promise<Report> {
    return Promise.reject(new Error('mock run is step 4'))
  }
}
