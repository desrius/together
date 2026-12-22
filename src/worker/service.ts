import {
  LIMITS,
  type AppNotification,
  type Comment,
  type Invitation,
  type InvitationPreview,
  type Member,
  type MyTask,
  type Note,
  type Space,
  type SpaceSnapshot,
  type Task
} from "../shared/types";

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message = code) {
    super(message);
  }
}

export type User = { id: string; email: string; name: string };

type Row = Record<string, unknown>;

const AVATAR_COLORS = ["#e8a87c", "#85c1b3", "#9db4e8", "#c59be8", "#e88f9b", "#b5cf7a"];
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function avatarColor(userId: string) {
  let hash = 0;
  for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

const mapNote = (row: Row): Note => ({
  id: row.id as string,
  spaceId: row.space_id as string,
  title: row.title as string,
  body: row.body as string,
  color: row.color as Note["color"],
  labels: JSON.parse(row.labels as string) as string[],
  pinned: row.pinned === 1,
  archived: row.archived === 1,
  boardX: (row.board_x as number | null) ?? null,
  boardY: (row.board_y as number | null) ?? null,
  boardSize: row.board_size as Note["boardSize"],
  version: row.version as number,
  updatedBy: row.updated_by as string,
  updatedAt: row.updated_at as string,
  createdAt: row.created_at as string
});

const mapTask = (row: Row): Task => ({
  id: row.id as string,
  noteId: row.note_id as string,
  spaceId: row.space_id as string,
  text: row.text as string,
  position: row.position as number,
  done: row.done === 1,
  assigneeId: (row.assignee_id as string | null) ?? null,
  dueDate: (row.due_date as string | null) ?? null,
  version: row.version as number
});

export async function ensureProfile(db: D1Database, user: User) {
  const created = now();
  await db
    .prepare(
      `INSERT INTO profiles (user_id, display_name, email, avatar_color, created_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT(user_id) DO UPDATE SET display_name = ?2, email = ?3`
    )
    .bind(user.id, user.name, user.email.toLowerCase(), avatarColor(user.id), created)
    .run();

  const existing = await db
    .prepare("SELECT id FROM spaces WHERE owner_id = ?1 AND kind = 'private'")
    .bind(user.id)
    .first();
  if (existing) return;

  const spaceId = id();
  await db.batch([
    db
      .prepare("INSERT INTO spaces (id, owner_id, name, kind, view, created_at, updated_at) VALUES (?1, ?2, 'Meine Notizen', 'private', 'list', ?3, ?3)")
      .bind(spaceId, user.id, created),
    db
      .prepare("INSERT INTO space_members (space_id, user_id, role, joined_at) VALUES (?1, ?2, 'owner', ?3)")
      .bind(spaceId, user.id, created)
  ]);
}

export async function requireMember(db: D1Database, spaceId: string, userId: string) {
  const row = await db
    .prepare("SELECT role FROM space_members WHERE space_id = ?1 AND user_id = ?2")
    .bind(spaceId, userId)
    .first<{ role: "owner" | "member" }>();
  if (!row) throw new HttpError(404, "not_found");
  return row.role;
}

async function requireOwner(db: D1Database, spaceId: string, userId: string) {
  const role = await requireMember(db, spaceId, userId);
  if (role !== "owner") throw new HttpError(403, "forbidden");
}

async function loadMembers(db: D1Database, spaceIds: string[]) {
  const byspace = new Map<string, Member[]>();
  if (!spaceIds.length) return byspace;
  const placeholders = spaceIds.map(() => "?").join(",");
  const { results } = await db
    .prepare(
      `SELECT m.space_id, m.user_id, m.role, p.display_name, p.avatar_color
       FROM space_members m LEFT JOIN profiles p ON p.user_id = m.user_id
       WHERE m.space_id IN (${placeholders}) ORDER BY m.joined_at`
    )
    .bind(...spaceIds)
    .all<Row>();
  for (const row of results) {
    const list = byspace.get(row.space_id as string) ?? [];
    list.push({
      userId: row.user_id as string,
      displayName: (row.display_name as string | null) ?? "Unbekannt",
      avatarColor: (row.avatar_color as string | null) ?? "#999999",
      role: row.role as Member["role"]
    });
    byspace.set(row.space_id as string, list);
  }
  return byspace;
}

function mapSpace(row: Row, members: Member[]): Space {
  return {
    id: row.id as string,
    name: row.name as string,
    kind: row.kind as Space["kind"],
    view: row.view as Space["view"],
    ownerId: row.owner_id as string,
    role: row.role as Space["role"],
    members,
    openTasks: (row.open_tasks as number | undefined) ?? 0,
    updatedAt: row.updated_at as string
  };
}

const SPACE_SELECT = `SELECT s.*, m.role,
  (SELECT COUNT(*) FROM tasks t WHERE t.space_id = s.id AND t.done = 0 AND t.assignee_id = ?1) AS open_tasks
  FROM spaces s JOIN space_members m ON m.space_id = s.id AND m.user_id = ?1`;

export async function listSpaces(db: D1Database, userId: string): Promise<Space[]> {
  const { results } = await db
    .prepare(`${SPACE_SELECT} ORDER BY s.kind = 'private' DESC, s.created_at`)
    .bind(userId)
    .all<Row>();
  const members = await loadMembers(db, results.map((row) => row.id as string));
  return results.map((row) => mapSpace(row, members.get(row.id as string) ?? []));
}

async function getSpace(db: D1Database, spaceId: string, userId: string): Promise<Space> {
  const row = await db.prepare(`${SPACE_SELECT} WHERE s.id = ?2`).bind(userId, spaceId).first<Row>();
  if (!row) throw new HttpError(404, "not_found");
  const members = await loadMembers(db, [spaceId]);
  return mapSpace(row, members.get(spaceId) ?? []);
}

export async function createSpace(db: D1Database, userId: string, name: string) {
  const spaceId = id();
  const created = now();
  // Atomic limit check: the insert only happens while the owner is below the limit.
  const inserted = await db
    .prepare(
      `INSERT INTO spaces (id, owner_id, name, kind, view, created_at, updated_at)
       SELECT ?1, ?2, ?3, 'shared', 'list', ?4, ?4
       WHERE (SELECT COUNT(*) FROM spaces WHERE owner_id = ?2 AND kind = 'shared') < ?5`
    )
    .bind(spaceId, userId, name, created, LIMITS.ownedSpaces)
    .run();
  if (!inserted.meta.changes) throw new HttpError(409, "space_limit", `Maximal ${LIMITS.ownedSpaces} eigene Spaces`);
  await db
    .prepare("INSERT INTO space_members (space_id, user_id, role, joined_at) VALUES (?1, ?2, 'owner', ?3)")
    .bind(spaceId, userId, created)
    .run();
  return getSpace(db, spaceId, userId);
}

export async function updateSpace(
  db: D1Database,
  userId: string,
  spaceId: string,
  patch: { name?: string; view?: "list" | "board" }
) {
  const role = await requireMember(db, spaceId, userId);
  if (patch.name !== undefined && role !== "owner") throw new HttpError(403, "forbidden");
  await db
    .prepare("UPDATE spaces SET name = COALESCE(?1, name), view = COALESCE(?2, view), updated_at = ?3 WHERE id = ?4")
    .bind(patch.name ?? null, patch.view ?? null, now(), spaceId)
    .run();
  return getSpace(db, spaceId, userId);
}

export async function deleteSpace(db: D1Database, userId: string, spaceId: string) {
  await requireOwner(db, spaceId, userId);
  const space = await db.prepare("SELECT kind FROM spaces WHERE id = ?1").bind(spaceId).first<{ kind: string }>();
  if (space?.kind === "private") throw new HttpError(409, "private_space", "Der private Space kann nicht gelöscht werden");
  await db.prepare("DELETE FROM spaces WHERE id = ?1").bind(spaceId).run();
}

export async function getSnapshot(db: D1Database, userId: string, spaceId: string): Promise<SpaceSnapshot> {
  await requireMember(db, spaceId, userId);
  const [space, notes, tasks, comments] = await Promise.all([
    getSpace(db, spaceId, userId),
    db.prepare("SELECT * FROM notes WHERE space_id = ?1 ORDER BY pinned DESC, updated_at DESC").bind(spaceId).all<Row>(),
    db.prepare("SELECT * FROM tasks WHERE space_id = ?1 ORDER BY note_id, position").bind(spaceId).all<Row>(),
    db
      .prepare(
        `SELECT id, note_id, author_id, body, created_at FROM comments WHERE space_id = ?1 ORDER BY created_at LIMIT 1000`
      )
      .bind(spaceId)
      .all<Row>()
  ]);
  return {
    space,
    notes: notes.results.map(mapNote),
    tasks: tasks.results.map(mapTask),
    comments: comments.results.map(
      (row): Comment => ({
        id: row.id as string,
        noteId: row.note_id as string,
        authorId: row.author_id as string,
        body: row.body as string,
        createdAt: row.created_at as string
      })
    )
  };
}

async function loadNote(db: D1Database, noteId: string, userId: string) {
  const row = await db.prepare("SELECT * FROM notes WHERE id = ?1").bind(noteId).first<Row>();
  if (!row) throw new HttpError(404, "not_found");
  await requireMember(db, row.space_id as string, userId);
  return row;
}

export async function createNote(
  db: D1Database,
  userId: string,
  spaceId: string,
  input: { title: string; body: string; color: Note["color"]; labels?: string[] }
) {
  await requireMember(db, spaceId, userId);
  const noteId = id();
  const created = now();
  await db
    .prepare(
      `INSERT INTO notes (id, space_id, title, body, color, labels, created_by, updated_by, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, ?8, ?8)`
    )
    .bind(noteId, spaceId, input.title, input.body, input.color, JSON.stringify(input.labels ?? []), userId, created)
    .run();
  const row = await db.prepare("SELECT * FROM notes WHERE id = ?1").bind(noteId).first<Row>();
  return mapNote(row!);
}

export type NoteUpdate = {
  baseVersion: number;
  title?: string;
  body?: string;
  color?: Note["color"];
  labels?: string[];
  pinned?: boolean;
  archived?: boolean;
  boardX?: number;
  boardY?: number;
  boardSize?: Note["boardSize"];
};

export async function updateNote(db: D1Database, userId: string, noteId: string, patch: NoteUpdate) {
  const current = await loadNote(db, noteId, userId);
  const result = await db
    .prepare(
      `UPDATE notes SET
         title = COALESCE(?1, title), body = COALESCE(?2, body), color = COALESCE(?3, color),
         labels = COALESCE(?4, labels), pinned = COALESCE(?5, pinned), archived = COALESCE(?6, archived),
         board_x = COALESCE(?7, board_x), board_y = COALESCE(?8, board_y), board_size = COALESCE(?9, board_size),
         version = version + 1, updated_by = ?10, updated_at = ?11
       WHERE id = ?12 AND version = ?13`
    )
    .bind(
      patch.title ?? null,
      patch.body ?? null,
      patch.color ?? null,
      patch.labels === undefined ? null : JSON.stringify(patch.labels),
      patch.pinned === undefined ? null : Number(patch.pinned),
      patch.archived === undefined ? null : Number(patch.archived),
      patch.boardX ?? null,
      patch.boardY ?? null,
      patch.boardSize ?? null,
      userId,
      now(),
      noteId,
      patch.baseVersion
    )
    .run();
  const row = await db.prepare("SELECT * FROM notes WHERE id = ?1").bind(noteId).first<Row>();
  if (!result.meta.changes) {
    throw Object.assign(new HttpError(409, "version_conflict", "Die Notiz wurde zwischenzeitlich geändert"), {
      current: mapNote(row!)
    });
  }
  return { note: mapNote(row!), spaceId: current.space_id as string };
}

export async function deleteNote(db: D1Database, userId: string, noteId: string) {
  const row = await loadNote(db, noteId, userId);
  await db.prepare("DELETE FROM notes WHERE id = ?1").bind(noteId).run();
  return row.space_id as string;
}

async function requireAssignee(db: D1Database, spaceId: string, assigneeId: string | null | undefined) {
  if (!assigneeId) return;
  const member = await db
    .prepare("SELECT 1 AS ok FROM space_members WHERE space_id = ?1 AND user_id = ?2")
    .bind(spaceId, assigneeId)
    .first();
  if (!member) throw new HttpError(400, "invalid_assignee", "Nur Mitglieder können zugewiesen werden");
}

async function addNotification(
  db: D1Database,
  input: { userId: string; type: AppNotification["type"]; spaceId: string; noteId: string; actorId: string; text: string }
) {
  if (input.userId === input.actorId) return false;
  await db
    .prepare(
      "INSERT INTO notifications (id, user_id, type, space_id, note_id, actor_id, text, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)"
    )
    .bind(id(), input.userId, input.type, input.spaceId, input.noteId, input.actorId, input.text.slice(0, 200), now())
    .run();
  return true;
}

export async function createTask(
  db: D1Database,
  userId: string,
  noteId: string,
  input: { text: string; assigneeId?: string | null; dueDate?: string | null }
) {
  const note = await loadNote(db, noteId, userId);
  const spaceId = note.space_id as string;
  await requireAssignee(db, spaceId, input.assigneeId);
  const taskId = id();
  const inserted = await db
    .prepare(
      `INSERT INTO tasks (id, note_id, space_id, text, position, assignee_id, due_date, updated_at)
       SELECT ?1, ?2, ?3, ?4, COALESCE((SELECT MAX(position) FROM tasks WHERE note_id = ?2), 0) + 1, ?5, ?6, ?7
       WHERE (SELECT COUNT(*) FROM tasks WHERE note_id = ?2) < ?8`
    )
    .bind(taskId, noteId, spaceId, input.text, input.assigneeId ?? null, input.dueDate ?? null, now(), LIMITS.tasksPerNote)
    .run();
  if (!inserted.meta.changes) throw new HttpError(409, "task_limit", `Maximal ${LIMITS.tasksPerNote} Aufgaben pro Notiz`);
  const notified: string[] = [];
  if (input.assigneeId && (await addNotification(db, { userId: input.assigneeId, type: "assignment", spaceId, noteId, actorId: userId, text: input.text }))) {
    notified.push(input.assigneeId);
  }
  const row = await db.prepare("SELECT * FROM tasks WHERE id = ?1").bind(taskId).first<Row>();
  return { task: mapTask(row!), spaceId, notified };
}

export async function updateTask(
  db: D1Database,
  userId: string,
  taskId: string,
  patch: { text?: string; done?: boolean; assigneeId?: string | null; dueDate?: string | null }
) {
  const existing = await db.prepare("SELECT * FROM tasks WHERE id = ?1").bind(taskId).first<Row>();
  if (!existing) throw new HttpError(404, "not_found");
  const spaceId = existing.space_id as string;
  await requireMember(db, spaceId, userId);
  if (patch.assigneeId !== undefined) await requireAssignee(db, spaceId, patch.assigneeId);

  const done = patch.done === undefined ? existing.done : Number(patch.done);
  const assignee = patch.assigneeId === undefined ? existing.assignee_id : patch.assigneeId;
  const due = patch.dueDate === undefined ? existing.due_date : patch.dueDate;
  const completing = patch.done === true && existing.done === 0;
  await db
    .prepare(
      `UPDATE tasks SET text = ?1, done = ?2, assignee_id = ?3, due_date = ?4,
         completed_by = ?5, completed_at = ?6, version = version + 1, updated_at = ?7 WHERE id = ?8`
    )
    .bind(
      patch.text ?? existing.text,
      done,
      assignee,
      due,
      done === 1 ? (completing ? userId : existing.completed_by ?? userId) : null,
      done === 1 ? (completing ? now() : existing.completed_at ?? now()) : null,
      now(),
      taskId
    )
    .run();

  const notified: string[] = [];
  const text = (patch.text ?? existing.text) as string;
  const noteId = existing.note_id as string;
  if (patch.assigneeId && patch.assigneeId !== existing.assignee_id) {
    if (await addNotification(db, { userId: patch.assigneeId, type: "assignment", spaceId, noteId, actorId: userId, text })) {
      notified.push(patch.assigneeId);
    }
  }
  if (completing) {
    const note = await db.prepare("SELECT created_by FROM notes WHERE id = ?1").bind(noteId).first<{ created_by: string }>();
    if (note && (await addNotification(db, { userId: note.created_by, type: "task_done", spaceId, noteId, actorId: userId, text }))) {
      notified.push(note.created_by);
    }
  }
  const row = await db.prepare("SELECT * FROM tasks WHERE id = ?1").bind(taskId).first<Row>();
  return { task: mapTask(row!), spaceId, notified };
}

export async function deleteTask(db: D1Database, userId: string, taskId: string) {
  const existing = await db.prepare("SELECT space_id FROM tasks WHERE id = ?1").bind(taskId).first<{ space_id: string }>();
  if (!existing) throw new HttpError(404, "not_found");
  await requireMember(db, existing.space_id, userId);
  await db.prepare("DELETE FROM tasks WHERE id = ?1").bind(taskId).run();
  return existing.space_id;
}

export async function createComment(db: D1Database, userId: string, noteId: string, body: string) {
  const note = await loadNote(db, noteId, userId);
  const spaceId = note.space_id as string;
  const commentId = id();
  const created = now();
  await db
    .prepare("INSERT INTO comments (id, space_id, note_id, author_id, body, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
    .bind(commentId, spaceId, noteId, userId, body, created)
    .run();

  const members = (await loadMembers(db, [spaceId])).get(spaceId) ?? [];
  const lower = body.toLowerCase();
  const notified: string[] = [];
  for (const member of members) {
    if (member.userId === userId) continue;
    if (lower.includes(`@${member.displayName.toLowerCase()}`)) {
      if (await addNotification(db, { userId: member.userId, type: "mention", spaceId, noteId, actorId: userId, text: body })) {
        notified.push(member.userId);
      }
    }
  }
  const comment: Comment = { id: commentId, noteId, authorId: userId, body, createdAt: created };
  return { comment, spaceId, notified };
}

export async function myTasks(db: D1Database, userId: string): Promise<MyTask[]> {
  const { results } = await db
    .prepare(
      `SELECT t.*, n.title AS note_title, s.name AS space_name FROM tasks t
       JOIN notes n ON n.id = t.note_id JOIN spaces s ON s.id = t.space_id
       JOIN space_members m ON m.space_id = t.space_id AND m.user_id = ?1
       WHERE t.assignee_id = ?1 AND t.done = 0 AND n.archived = 0
       ORDER BY t.due_date IS NULL, t.due_date, t.updated_at DESC LIMIT 500`
    )
    .bind(userId)
    .all<Row>();
  return results.map((row) => ({ ...mapTask(row), noteTitle: row.note_title as string, spaceName: row.space_name as string }));
}

export async function search(db: D1Database, userId: string, query: string) {
  const escaped = query.replace(/[\\%_]/g, (char) => `\\${char}`);
  const pattern = `%${escaped}%`;
  const { results } = await db
    .prepare(
      `SELECT n.id, n.space_id, n.title, n.body, s.name AS space_name FROM notes n
       JOIN space_members m ON m.space_id = n.space_id AND m.user_id = ?1
       JOIN spaces s ON s.id = n.space_id
       WHERE n.archived = 0 AND (n.title LIKE ?2 ESCAPE '\\' OR n.body LIKE ?2 ESCAPE '\\')
       ORDER BY n.updated_at DESC LIMIT 50`
    )
    .bind(userId, pattern)
    .all<Row>();
  return results.map((row) => ({
    noteId: row.id as string,
    spaceId: row.space_id as string,
    spaceName: row.space_name as string,
    title: row.title as string,
    snippet: (row.body as string).slice(0, 120)
  }));
}

export async function listNotifications(db: D1Database, userId: string): Promise<AppNotification[]> {
  const { results } = await db
    .prepare(
      `SELECT n.*, COALESCE(p.display_name, 'Jemand') AS actor_name FROM notifications n
       LEFT JOIN profiles p ON p.user_id = n.actor_id
       WHERE n.user_id = ?1 ORDER BY n.created_at DESC LIMIT 100`
    )
    .bind(userId)
    .all<Row>();
  return results.map((row) => ({
    id: row.id as string,
    type: row.type as AppNotification["type"],
    spaceId: row.space_id as string,
    noteId: row.note_id as string,
    actorId: row.actor_id as string,
    actorName: row.actor_name as string,
    text: row.text as string,
    read: row.read_at !== null,
    createdAt: row.created_at as string
  }));
}

export async function markNotificationsRead(db: D1Database, userId: string, ids?: string[]) {
  if (ids?.length) {
    const placeholders = ids.map((_, index) => `?${index + 2}`).join(",");
    await db
      .prepare(`UPDATE notifications SET read_at = ?1 WHERE user_id = ?${ids.length + 2} AND read_at IS NULL AND id IN (${placeholders})`)
      .bind(now(), ...ids, userId)
      .run();
    return;
  }
  await db.prepare("UPDATE notifications SET read_at = ?1 WHERE user_id = ?2 AND read_at IS NULL").bind(now(), userId).run();
}

export async function createInvitation(db: D1Database, user: User, spaceId: string, email: string) {
  await requireOwner(db, spaceId, user.id);
  const space = await db.prepare("SELECT kind FROM spaces WHERE id = ?1").bind(spaceId).first<{ kind: string }>();
  if (space?.kind === "private") throw new HttpError(409, "private_space", "Private Spaces können nicht geteilt werden");

  const taken = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM space_members WHERE space_id = ?1)
            + (SELECT COUNT(*) FROM invitations WHERE space_id = ?1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?2) AS total`
    )
    .bind(spaceId, now())
    .first<{ total: number }>();
  if ((taken?.total ?? 0) >= LIMITS.membersPerSpace) {
    throw new HttpError(409, "member_limit", `Maximal ${LIMITS.membersPerSpace} Mitglieder pro Space`);
  }

  const recent = await db
    .prepare("SELECT COUNT(*) AS total FROM invitations WHERE invited_by = ?1 AND created_at > ?2")
    .bind(user.id, new Date(Date.now() - 60 * 60 * 1000).toISOString())
    .first<{ total: number }>();
  if ((recent?.total ?? 0) >= 10) throw new HttpError(429, "rate_limited", "Zu viele Einladungen, bitte später erneut versuchen");

  const token = randomToken();
  const invitationId = id();
  const expiresAt = new Date(Date.now() + LIMITS.invitationDays * 86_400_000).toISOString();
  await db
    .prepare(
      "INSERT INTO invitations (id, space_id, email, token_hash, invited_by, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)"
    )
    .bind(invitationId, spaceId, email, await sha256(token), user.id, expiresAt, now())
    .run();
  return { invitation: { id: invitationId, email, expiresAt, createdAt: now() } satisfies Invitation, token };
}

export async function listInvitations(db: D1Database, userId: string, spaceId: string): Promise<Invitation[]> {
  await requireOwner(db, spaceId, userId);
  const { results } = await db
    .prepare(
      "SELECT id, email, expires_at, created_at FROM invitations WHERE space_id = ?1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?2 ORDER BY created_at"
    )
    .bind(spaceId, now())
    .all<Row>();
  return results.map((row) => ({
    id: row.id as string,
    email: row.email as string,
    expiresAt: row.expires_at as string,
    createdAt: row.created_at as string
  }));
}

export async function revokeInvitation(db: D1Database, userId: string, invitationId: string) {
  const row = await db.prepare("SELECT space_id FROM invitations WHERE id = ?1").bind(invitationId).first<{ space_id: string }>();
  if (!row) throw new HttpError(404, "not_found");
  await requireOwner(db, row.space_id, userId);
  await db.prepare("UPDATE invitations SET revoked_at = ?1 WHERE id = ?2").bind(now(), invitationId).run();
}

async function findOpenInvitation(db: D1Database, token: string) {
  const row = await db
    .prepare(
      `SELECT i.*, s.name AS space_name, COALESCE(p.display_name, 'Jemand') AS inviter_name FROM invitations i
       JOIN spaces s ON s.id = i.space_id LEFT JOIN profiles p ON p.user_id = i.invited_by
       WHERE i.token_hash = ?1`
    )
    .bind(await sha256(token))
    .first<Row>();
  if (!row || row.accepted_at || row.revoked_at || (row.expires_at as string) <= now()) {
    throw new HttpError(404, "invalid_invitation", "Einladung ungültig oder abgelaufen");
  }
  return row;
}

export async function previewInvitation(db: D1Database, token: string): Promise<InvitationPreview> {
  const row = await findOpenInvitation(db, token);
  return { spaceName: row.space_name as string, inviterName: row.inviter_name as string, expiresAt: row.expires_at as string };
}

export async function acceptInvitation(db: D1Database, user: User, token: string) {
  const row = await findOpenInvitation(db, token);
  const spaceId = row.space_id as string;
  const joined = await db
    .prepare(
      `INSERT OR IGNORE INTO space_members (space_id, user_id, role, joined_at)
       SELECT ?1, ?2, 'member', ?3 WHERE (SELECT COUNT(*) FROM space_members WHERE space_id = ?1) < ?4`
    )
    .bind(spaceId, user.id, now(), LIMITS.membersPerSpace)
    .run();
  const isMember = await db
    .prepare("SELECT 1 AS ok FROM space_members WHERE space_id = ?1 AND user_id = ?2")
    .bind(spaceId, user.id)
    .first();
  if (!isMember) throw new HttpError(409, "member_limit", "Der Space ist bereits voll");
  if (joined.meta.changes) {
    await db.prepare("UPDATE invitations SET accepted_at = ?1 WHERE id = ?2").bind(now(), row.id as string).run();
  }
  return spaceId;
}

export async function removeMember(db: D1Database, actorId: string, spaceId: string, targetId: string) {
  const role = await requireMember(db, spaceId, actorId);
  if (actorId !== targetId && role !== "owner") throw new HttpError(403, "forbidden");
  const target = await db
    .prepare("SELECT role FROM space_members WHERE space_id = ?1 AND user_id = ?2")
    .bind(spaceId, targetId)
    .first<{ role: string }>();
  if (!target) throw new HttpError(404, "not_found");
  if (target.role === "owner") throw new HttpError(409, "owner_cannot_leave", "Der Besitzer kann den Space nur löschen");
  await db.batch([
    db.prepare("DELETE FROM space_members WHERE space_id = ?1 AND user_id = ?2").bind(spaceId, targetId),
    db.prepare("UPDATE tasks SET assignee_id = NULL WHERE space_id = ?1 AND assignee_id = ?2").bind(spaceId, targetId)
  ]);
}
