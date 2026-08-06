-- Make document creation resumable and queue consumption lease-based.
-- Legacy queued/processing rows return to pending so a queue delivery can
-- claim them under the new state model.
CREATE TABLE documents_next (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  request_hash TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  filename TEXT NOT NULL,
  pipeline_version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
  processing_token TEXT,
  lease_expires_at INTEGER,
  attempt_count INTEGER NOT NULL DEFAULT 0
    CHECK (attempt_count >= 0),
  chunk_count INTEGER,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (
    (status = 'processing' AND processing_token IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR
    (status <> 'processing' AND processing_token IS NULL AND lease_expires_at IS NULL)
  )
);

INSERT INTO documents_next (
  id,
  idempotency_key,
  request_hash,
  r2_key,
  filename,
  pipeline_version,
  status,
  processing_token,
  lease_expires_at,
  attempt_count,
  chunk_count,
  error,
  created_at,
  updated_at
)
SELECT
  id,
  'legacy:' || id,
  'legacy',
  'pages/' || id || '.json',
  filename,
  1,
  CASE
    WHEN status = 'ready' THEN 'ready'
    WHEN status = 'failed' THEN 'failed'
    ELSE 'pending'
  END,
  NULL,
  NULL,
  0,
  CASE WHEN status = 'ready' THEN chunk_count ELSE NULL END,
  CASE WHEN status = 'failed' THEN error ELSE NULL END,
  created_at,
  updated_at
FROM documents;

DROP TABLE documents;
ALTER TABLE documents_next RENAME TO documents;
