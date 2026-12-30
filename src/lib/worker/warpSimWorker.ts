import { simulateWarpPlan } from 'lib/tabs/tabWarp/warpSimulation'
import type { WarpSimWorkerInput } from 'lib/worker/warpSimWorkerRunner'

export function warpSimWorker(e: MessageEvent<WarpSimWorkerInput>) {
  const { warps, banners, steps, runs, seed } = e.data

  self.postMessage(simulateWarpPlan({ warps, banners, steps, runs, seed }))
}
