import type { Vectorize } from "@cloudflare/workers-types";

import type { WorkerEnv as InferredWorkerEnv } from "../../alchemy.run";

export type WorkerEnv = Omit<InferredWorkerEnv, "VECTOR_INDEX"> & {
  readonly VECTOR_INDEX: Vectorize;
};

let currentEnv: WorkerEnv;

export function setWorkerEnv(env: WorkerEnv) {
  currentEnv = env;
}

export function workerEnv() {
  return currentEnv;
}
