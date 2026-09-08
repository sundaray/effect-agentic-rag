import type { Vectorize } from "@cloudflare/workers-types";
import { Context, Layer } from "effect";

import type { WorkerEnv as InferredWorkerEnv } from "../../alchemy.run";

export type WorkerEnv = Omit<InferredWorkerEnv, "VECTOR_INDEX"> & {
  readonly VECTOR_INDEX: Vectorize;
};

export class WorkerEnvironment extends Context.Service<
  WorkerEnvironment,
  WorkerEnv
>()("rag/WorkerEnvironment") {}

let currentEnv: WorkerEnv | undefined;

export function setWorkerEnv(env: WorkerEnv) {
  currentEnv = env;
}

export const workerEnvironmentLive = Layer.sync(WorkerEnvironment, () => {
  if (currentEnv === undefined) {
    throw new Error("The Cloudflare Worker environment has not been set.");
  }

  return WorkerEnvironment.of(currentEnv);
});
