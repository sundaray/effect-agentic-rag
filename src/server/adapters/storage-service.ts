import { Context, Data, Effect, Layer } from "effect";
import type { R2Bucket } from "@cloudflare/workers-types";

/* ============================================================
 * Errors (server-internal, never cross the wire)
 * ============================================================ */

export class StoragePutError extends Data.TaggedError("StoragePutError")<{
  readonly key: string;
  readonly cause: string;
}> {}

export class StorageObjectConflictError extends Data.TaggedError(
  "StorageObjectConflictError",
)<{
  readonly key: string;
}> {}

export class StorageGetError extends Data.TaggedError("StorageGetError")<{
  readonly key: string;
  readonly cause: string;
}> {}

export class StorageObjectNotFoundError extends Data.TaggedError(
  "StorageObjectNotFoundError",
)<{ readonly key: string }> {}

/* ============================================================
 * 1. DEFINITION
 * ============================================================ */

export class StorageService extends Context.Service<
  StorageService,
  {
    putJsonIfAbsent: (
      key: string,
      value: unknown,
      requestHash: string,
    ) => Effect.Effect<
      void,
      StoragePutError | StorageObjectConflictError
    >;

    getJson: (
      key: string,
    ) => Effect.Effect<unknown, StorageGetError | StorageObjectNotFoundError>;
  }
>()("rag/StorageService") {}

/* ============================================================
 * 2. IMPLEMENTATION
 * ============================================================ */
export function storageServiceLive(bucket: R2Bucket) {
  // ============================================
  // Store a JSON document without replacing an object from another request
  // ============================================
  function putJsonIfAbsent(
    key: string,
    value: unknown,
    requestHash: string,
  ) {
    return Effect.tryPromise({
      try: async () => {
        const storedObject = await bucket.put(key, JSON.stringify(value), {
          onlyIf: { etagDoesNotMatch: "*" },
          httpMetadata: { contentType: "application/json" },
          customMetadata: { requestHash },
        });

        if (storedObject !== null) {
          return "stored" as const;
        }

        const existingObject = await bucket.head(key);

        if (existingObject === null) {
          return "missing-after-conflict" as const;
        }

        return existingObject.customMetadata?.requestHash === requestHash
          ? ("already-stored" as const)
          : ("conflict" as const);
      },
      catch: (error) => new StoragePutError({ key, cause: String(error) }),
    }).pipe(
      Effect.flatMap(
        (
          result,
        ): Effect.Effect<
          void,
          StoragePutError | StorageObjectConflictError
        > => {
          if (result === "conflict") {
            return Effect.fail(new StorageObjectConflictError({ key }));
          }

          if (result === "missing-after-conflict") {
            return Effect.fail(
              new StoragePutError({
                key,
                cause:
                  "The conditional write failed but the object was not found.",
              }),
            );
          }

          return Effect.void;
        },
      ),
      Effect.tapError((error) =>
        Effect.logError("R2 operation failed", error).pipe(
          Effect.annotateLogs({
            method: "StorageService.putJsonIfAbsent",
            key,
          }),
        ),
      ),
    );
  }

  // ============================================
  // Read a JSON document. The caller re-validates it with a Schema.
  // ============================================
  function getJson(key: string) {
    return Effect.tryPromise({
      try: () => bucket.get(key),
      catch: (error) => new StorageGetError({ key, cause: String(error) }),
    }).pipe(
      Effect.flatMap(
        (
          objectBody,
        ): Effect.Effect<
          unknown,
          StorageGetError | StorageObjectNotFoundError
        > =>
          objectBody === null
            ? Effect.fail(new StorageObjectNotFoundError({ key }))
            : Effect.tryPromise({
                // R2ObjectBody.json<T>() is unconstrained, so an inferred T
                // would silently follow the annotation above. Pin it.
                try: () => objectBody.json<unknown>(),
                catch: (error) =>
                  new StorageGetError({ key, cause: String(error) }),
              }),
      ),
      Effect.tapError((error) =>
        Effect.logError("R2 operation failed", error).pipe(
          Effect.annotateLogs({ method: "StorageService.getJson", key }),
        ),
      ),
    );
  }

  return Layer.succeed(
    StorageService,
    StorageService.of({ putJsonIfAbsent, getJson }),
  );
}
