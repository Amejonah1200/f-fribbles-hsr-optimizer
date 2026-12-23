import { simulateWarpPlan } from 'lib/tabs/tabWarp/warpSimulation'
import type { WarpSimWorkerInput } from 'lib/worker/warpSimWorkerRunner'

export function warpSimWorker(e: MessageEvent<WarpSimWorkerInput>) {
  const { warps, pity, guaranteed, steps, runs, pmf, fiftyFifty, seed } = e.data

  self.postMessage(simulateWarpPlan({ warps, pity, guaranteed, steps, runs, pmf, fiftyFifty, seed }))
}
