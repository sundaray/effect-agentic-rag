ALTER TABLE conversations
ADD COLUMN title TEXT NOT NULL DEFAULT 'New chat';

ALTER TABLE conversations
ADD COLUMN title_source TEXT NOT NULL DEFAULT 'automatic'
CHECK (title_source IN ('automatic', 'manual'));

UPDATE conversations
SET title = COALESCE(
  (
    SELECT CASE
      WHEN length(content) > 100 THEN rtrim(substr(content, 1, 99)) || '…'
      ELSE content
    END
    FROM messages
    WHERE messages.conversation_id = conversations.id
      AND messages.role = 'user'
    ORDER BY messages.created_at, messages.id
    LIMIT 1
  ),
  'New chat'
);

CREATE INDEX conversations_doc_updated_idx
ON conversations(doc_id, updated_at DESC, id);
