import { Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/unstable/http";

import { ragApiLayer } from "./layer";

let handler: ((request: Request) => Promise<Response>) | undefined;

export function webHandler(request: Request) {
  if (handler === undefined) {
    handler = HttpRouter.toWebHandler(
      ragApiLayer().pipe(Layer.provide(HttpServer.layerServices)),
    ).handler;
  }

  return handler(request);
}
