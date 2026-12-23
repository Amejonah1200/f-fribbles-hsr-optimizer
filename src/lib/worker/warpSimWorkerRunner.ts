import type { WarpSimOutput, WarpSimStep } from 'lib/tabs/tabWarp/warpSimulation'
import {
  type BaseWorkerInput,
  workerPool,
} from 'lib/worker/workerPool'
import { WorkerType } from 'lib/worker/workerUtils'

// Fixed seed: the same plan + settings always produce identical results, and raising the run
// count extends earlier results exactly (the sim seeds each run individually, so aggregates are
// prefix-stable). See docs/dev/warp-planner-advanced-mode.md.
export const WARP_SIM_SEED = 0xC0FFEE

export type WarpSimWorkerInput = {
  warps: number,
  pity: number,
  guaranteed: boolean,
  steps: WarpSimStep[],
  runs: number,
  // Pull distribution of a fresh banner, index 0 = pull 1.
  pmf: number[],
  // Probability of winning the 50/50 (character banner: 0.5625).
  fiftyFifty: number,
  seed: number,
  workerType: WorkerType.WARP_SIMULATION,
}

export type WarpSimWorkerOutput = WarpSimOutput

// Single pooled task (no chunking). Callers must NOT cancelQueue()/terminate() the shared pool;
// stale results are handled latest-request-wins on the caller side.
export async function runWarpSimulation(
  input: Omit<WarpSimWorkerInput, 'workerType'>,
): Promise<WarpSimWorkerOutput> {
  const workerInput: WarpSimWorkerInput = { ...input, workerType: WorkerType.WARP_SIMULATION }
  return workerPool.runTask<BaseWorkerInput, WarpSimWorkerOutput>(workerInput)
}
