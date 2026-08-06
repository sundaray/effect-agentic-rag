import { HttpApi } from "effect/unstable/httpapi";

import { chatGroup } from "./chat/endpoints";
import { documentsGroup } from "./document/endpoints";

export const ragApi = HttpApi.make("ragApi").add(documentsGroup).add(chatGroup);
