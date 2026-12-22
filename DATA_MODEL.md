# Data Model (D1)

IDs are ULIDs (text), timestamps are ISO-8601 UTC text. `user_id` is the platform user id (`sub` claim).
Use numbered SQL migrations in `packages/database/migrations/`.

```sql
CREATE TABLE profiles (
  user_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  email TEXT NOT NULL,
  avatar_color TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE spaces (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('private','shared')),
  view TEXT NOT NULL DEFAULT 'list' CHECK (view IN ('list','board')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_spaces_owner ON spaces(owner_id);

CREATE TABLE space_members (
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','member')),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (space_id, user_id)
);
CREATE INDEX idx_members_user ON space_members(user_id);

CREATE TABLE invitations (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  invited_by TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'yellow',
  labels TEXT NOT NULL DEFAULT '[]',
  pinned INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  board_x REAL,
  board_y REAL,
  board_size TEXT NOT NULL DEFAULT 'medium' CHECK (board_size IN ('small','medium','large')),
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_notes_space ON notes(space_id, archived, updated_at DESC);

-- Checklist items are rows so they can be assigned, queried and completed individually.
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  space_id TEXT NOT NULL,
  text TEXT NOT NULL,
  position REAL NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  assignee_id TEXT,
  due_date TEXT,
  completed_by TEXT,
  completed_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_tasks_assignee ON tasks(assignee_id, done, due_date);
CREATE INDEX idx_tasks_note ON tasks(note_id, position);

CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL,
  note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  edited_at TEXT
);
CREATE TABLE comment_mentions (
  comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  PRIMARY KEY (comment_id, user_id)
);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('mention','assignment','invitation','task_done')),
  space_id TEXT,
  note_id TEXT,
  task_id TEXT,
  comment_id TEXT,
  actor_id TEXT NOT NULL,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_notifications_user ON notifications(user_id, read_at, created_at DESC);

CREATE VIRTUAL TABLE notes_fts USING fts5(title, body, content='notes', content_rowid='rowid');
```

## Design notes

- Checklist items are stored in `tasks`; the note body keeps a placeholder reference per item so list rendering and editing stay in sync. Decide the exact serialization in phase 2 and record it in DECISIONS.md.
- `version` columns support optimistic concurrency: updates carry `baseVersion`; a stale write returns the current row so the client can merge or retry.
- Deleting a space cascades to all children. Soft-delete (`archived`) only for notes.
- Limits (spaces per owner, members per space) are checked in transactions before insert.
- Presence, locks and cursors are never stored.
- FTS5 external-content tables need triggers (or manual upserts) to stay in sync with `notes`; D1 supports FTS5, verify in phase 1.
