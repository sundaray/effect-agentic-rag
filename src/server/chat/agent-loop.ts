import { Effect, Stream } from "effect";
import {
  LanguageModel,
  Prompt,
  Response,
} from "effect/unstable/ai";
import type { AiError } from "effect/unstable/ai";

import {
  makeSearchDocumentToolkit,
  searchDocumentTool,
} from "@/server/chat/tools/search-document";
import type { SearchDocumentError } from "@/server/chat/tools/search-document";
import { RetrievalService } from "@/server/retrieval/service";

const MAX_AGENT_STEPS = 3;

type SearchTools = {
  readonly search_document: typeof searchDocumentTool;
};

type AgentError = AiError.AiError | SearchDocumentError;

type AgentRequirements =
  | LanguageModel.LanguageModel
  | RetrievalService;

export function runAgentLoop(
  docId: string,
  prompt: Prompt.Prompt,
): Stream.Stream<
  Response.StreamPart<SearchTools>,
  AgentError,
  AgentRequirements
> {
  const toolkit = makeSearchDocumentToolkit(docId);

  function loop(
    currentPrompt: Prompt.Prompt,
    step: number,
  ): Stream.Stream<
    Response.StreamPart<SearchTools>,
    AgentError,
    AgentRequirements
  > {
    return Stream.suspend(() => {
      const responseParts: Array<Response.AnyPart> = [];

      const turn = (
        step === MAX_AGENT_STEPS - 1
          ? LanguageModel.streamText({
              prompt: currentPrompt,
              toolChoice: "none",
            })
          : LanguageModel.streamText({
              prompt: currentPrompt,
              toolkit,
              toolChoice: step === 0 ? "required" : "auto",
            })
      ).pipe(
        Stream.tap((part) =>
          Effect.sync(() => {
            responseParts.push(part);
          }),
        ),
      );

      const continuation = Stream.suspend(() => {
        if (step >= MAX_AGENT_STEPS - 1) {
          return Stream.empty;
        }

        if (!responseParts.some((part) => part.type === "tool-call")) {
          return Stream.empty;
        }

        return loop(
          Prompt.concat(
            currentPrompt,
            Prompt.fromResponseParts(responseParts),
          ),
          step + 1,
        );
      });

      return turn.pipe(Stream.concat(continuation));
    });
  }

  return loop(prompt, 0);
}
