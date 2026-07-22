-- Per-meeting knowledge base / context documents.
-- Content is merged into the <user_context> block of the summary prompt
-- and into live Q&A prompts for the meeting.
CREATE TABLE IF NOT EXISTS meeting_context_docs (
    id TEXT PRIMARY KEY NOT NULL,
    meeting_id TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    source_type TEXT NOT NULL DEFAULT 'manual', -- 'manual' | 'file_import'
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_meeting_context_docs_meeting_id
    ON meeting_context_docs(meeting_id);
