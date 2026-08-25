import type {
  PDFDocumentProxy,
  TextItem,
} from "pdfjs-dist/types/src/display/api";

import type { PdfPage } from "@/server/document/schemas";

export type ExtractionFailure =
  | "passwordProtected"
  | "invalidPdf"
  | "noSelectableText"
  | "workerFailed";

export type ExtractionResult =
  | { readonly ok: true; readonly pages: ReadonlyArray<PdfPage> }
  | { readonly ok: false; readonly failure: ExtractionFailure };

async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.default;
  return pdfjs;
}

export async function extractPdfPages(
  file: File,
  options: {
    readonly onProgress: (pagesDone: number, pagesTotal: number) => void;
    readonly signal: AbortSignal;
  },
): Promise<ExtractionResult> {
  let pdfjs: typeof import("pdfjs-dist");
  try {
    pdfjs = await loadPdfjs();
  } catch {
    return { ok: false, failure: "workerFailed" };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());

  const loadingTask = pdfjs.getDocument({ data: bytes });

  let pdf: PDFDocumentProxy;
  try {
    pdf = await loadingTask.promise;
  } catch (cause) {
    await loadingTask.destroy();
    return { ok: false, failure: classifyLoadError(cause) };
  }

  try {
    const pages: Array<PdfPage> = [];
    const pagesTotal = pdf.numPages;
    options.onProgress(0, pagesTotal);

    for (let pageNumber = 1; pageNumber <= pagesTotal; pageNumber++) {
      if (options.signal.aborted)
        throw new DOMException("Aborted", "AbortError");

      const pdfPageProxy = await pdf.getPage(pageNumber);
      const textContent = await pdfPageProxy.getTextContent();
      const text = textContent.items
        .filter((item): item is TextItem => "str" in item)
        .map((item) => (item.hasEOL ? `${item.str}\n` : `${item.str} `))
        .join("")
        .replace(/[^\S\n]+/g, " ")
        .replace(/ ?\n ?/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();

      pages.push({ page: pageNumber, text });
      options.onProgress(pageNumber, pagesTotal);
    }

    if (pages.every((page) => page.text.length === 0)) {
      return { ok: false, failure: "noSelectableText" };
    }

    return { ok: true, pages };
  } finally {
    await loadingTask.destroy();
  }
}

function classifyLoadError(cause: unknown): ExtractionFailure {
  const errorName =
    typeof cause === "object" && cause !== null && "name" in cause
      ? cause.name
      : undefined;

  if (errorName === "PasswordException") return "passwordProtected";
  if (errorName === "InvalidPDFException") return "invalidPdf";
  return "workerFailed";
}
