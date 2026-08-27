import { FetchHttpClient } from "effect/unstable/http";
import { AtomHttpApi } from "effect/unstable/reactivity";

import { ragApi } from "@/server/api";

export class RagApiAtom extends AtomHttpApi.Service<RagApiAtom>()("RagApiAtom", {
  api: ragApi,
  httpClient: FetchHttpClient.layer,
}) {}
