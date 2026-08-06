import { Schema } from "effect";

export const MAX_FILE_BYTES = 50 * 1024 * 1024;

function megabytes(bytes: number) {
  return (bytes / (1024 * 1024)).toFixed(1);
}

/**
 * The one field on the homepage form. Every message here is the exact copy the
 * user sees in the field error slot under the dropzone.
 *
 * These are checks on the File itself, so they all run before the file is ever
 * opened. Anything that needs the PDF parsed (a password, a damaged file, no
 * text layer) cannot live here and belongs to the extraction step instead.
 */
const fileField = Schema.NullOr(Schema.instanceOf(File)).check(
  Schema.makeFilter(
    (file) => (file === null ? "Please upload a PDF file" : undefined),
    undefined,
    // Stop here when there is no file. The checks below all assume one exists.
    true,
  ),
  Schema.makeFilter((file) =>
    file === null || file.type === "application/pdf"
      ? undefined
      : `${file.name} is not a PDF. Choose a file ending in .pdf.`,
  ),
  Schema.makeFilter((file) =>
    file === null || file.size > 0 ? undefined : `${file.name} is empty.`,
  ),
  Schema.makeFilter((file) =>
    file === null || file.size <= MAX_FILE_BYTES
      ? undefined
      : `${file.name} is ${megabytes(file.size)} MB. The limit is ${megabytes(MAX_FILE_BYTES)} MB.`,
  ),
);

export const uploadFormSchema = Schema.Struct({ file: fileField });

export const uploadFormStandardSchema =
  Schema.toStandardSchemaV1(uploadFormSchema);

export type UploadFormValues = typeof uploadFormSchema.Type;

/** Dropping several files at once is the only way to get more than one. */
export const MULTIPLE_FILES_MESSAGE = "Drop one file at a time.";
