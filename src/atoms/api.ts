import { FetchHttpClient } from "effect/unstable/http";
import { AtomHttpApi } from "effect/unstable/reactivity";

import { ragApi } from "@/server/api";

/**
 * The client side of the same HttpApi the Worker serves. Importing the API
 * definition rather than hand writing fetch calls is what keeps the endpoint
 * names, payloads, and error tags typed all the way into the components.
 */
export class RagApiAtom extends AtomHttpApi.Service<RagApiAtom>()("RagApiAtom", {
  api: ragApi,
  httpClient: FetchHttpClient.layer,
}) {}
