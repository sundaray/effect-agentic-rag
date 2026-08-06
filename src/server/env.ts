import type { Vectorize } from "@cloudflare/workers-types";

import type { WorkerEnv as InferredWorkerEnv } from "../../alchemy.run";

// Alchemy binds a Vectorize index correctly at deploy time, but its InferEnv
// has no case for one yet, so the type falls through as the resource instead
// of the runtime client. Drop this override once InferEnv covers Vectorize.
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
