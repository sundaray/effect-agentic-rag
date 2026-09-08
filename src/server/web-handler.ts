import { Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/unstable/http";

import { ragApiLayer } from "./layer";

export const { handler: webHandler } = HttpRouter.toWebHandler(
  Layer.suspend(ragApiLayer).pipe(Layer.provide(HttpServer.layerServices)),
);
