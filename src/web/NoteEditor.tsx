import { useEffect, useRef, useState } from "react";
import { LIMITS, NOTE_COLORS, type ClientMessage, type Comment, type Note, type Space, type Task } from "../shared/types";
import { ApiError, api } from "./api";
import { Avatar, type ToastAction } from "./ui";
import { COLOR_LABELS, formatDue, memberName, relativeTime } from "./util";
import type { Locks, Presence } from "./useSpace";

type Props = {
  note: Note;
  tasks: Task[];
  comments: Comment[];
  space: Space;
  meId: string;
  locks: Locks;
  presence: Presence;
  send: (message: ClientMessage) => void;
  reload: () => Promise<void>;
  onClose: () => void;
  notify: (message: string) => void;
  notifyWithAction: (message: string, action: ToastAction) => void;
};

type Fields = { title?: string; body?: string };

export function NoteEditor({ note, tasks, comments, space, meId, locks, presence, send, reload, onClose, notify, notifyWithAction }: Props) {
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [status, setStatus] = useState<"saved" | "saving" | "error">("saved");
  const [override, setOverride] = useState(false);
  const [newTask, setNewTask] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [comment, setComment] = useState("");
  const version = useRef(note.version);
  const dirty = useRef<Fields>({});
  const inFlight = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const lockedBy = locks.find((lock) => lock.noteId === note.id && lock.userId !== meId)?.userId;
  const readOnly = Boolean(lockedBy) && !override;
  const others = presence.filter((entry) => entry.userId !== meId && entry.noteId === note.id);

  useEffect(() => {
    version.current = Math.max(version.current, note.version);
    if (!Object.keys(dirty.current).length && inFlight.current === 0) {
      setTitle(note.title);
      setBody(note.body);
    }
  }, [note.version, note.title, note.body]);

  useEffect(() => {
    send({ type: "presence", noteId: note.id });
    send({ type: "lock.acquire", noteId: note.id });
    const refresh = setInterval(() => send({ type: "lock.acquire", noteId: note.id }), 20_000);
    return () => {
      clearInterval(refresh);
      send({ type: "lock.release", noteId: note.id });
      send({ type: "presence", noteId: null });
    };
  }, [note.id, send]);

  async function patchNote(fields: Record<string, unknown>) {
    const path = `/api/notes/${note.id}`;
    try {
      return await api<Note>("PATCH", path, { baseVersion: version.current, ...fields });
    } catch (error) {
      // Last write wins per field: retry once on top of the newer server version.
      if (error instanceof ApiError && error.code === "version_conflict") {
        version.current = (error.current as Note).version;
        return api<Note>("PATCH", path, { baseVersion: version.current, ...fields });
      }
      throw error;
    }
  }

  async function flush() {
    clearTimeout(timer.current);
    const fields = dirty.current;
    if (!Object.keys(fields).length) return;
    dirty.current = {};
    inFlight.current += 1;
    setStatus("saving");
    try {
      const saved = await patchNote(fields);
      version.current = saved.version;
      setStatus("saved");
    } catch {
      dirty.current = { ...fields, ...dirty.current };
      setStatus("error");
    } finally {
      inFlight.current -= 1;
    }
  }

  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => void flushRef.current(), []);

  function edit(fields: Fields) {
    dirty.current = { ...dirty.current, ...fields };
    setStatus("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 800);
  }

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      await reload();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Aktion fehlgeschlagen");
    }
  }

  async function setField(fields: Record<string, unknown>) {
    await run(async () => {
      const saved = await patchNote(fields);
      version.current = saved.version;
    });
  }

  async function close() {
    await flush();
    onClose();
  }

  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && void closeRef.current();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  async function addTask(event: React.FormEvent) {
    event.preventDefault();
    const text = newTask.trim();
    if (!text) return;
    setNewTask("");
    await run(() => api("POST", `/api/notes/${note.id}/tasks`, { text }));
  }

  async function addLabel(event: React.FormEvent) {
    event.preventDefault();
    const label = newLabel.trim();
    if (!label) return;
    if (note.labels.length >= LIMITS.noteLabels) {
      notify(`Maximal ${LIMITS.noteLabels} Labels pro Notiz`);
      return;
    }
    if (note.labels.some((existing) => existing.toLowerCase() === label.toLowerCase())) {
      notify("Dieses Label gibt es bereits");
      return;
    }
    await run(async () => {
      const saved = await patchNote({ labels: [...note.labels, label] });
      version.current = saved.version;
      setNewLabel("");
    });
  }

  async function removeLabel(label: string) {
    await run(async () => {
      const saved = await patchNote({ labels: note.labels.filter((item) => item !== label) });
      version.current = saved.version;
    });
  }

  async function addComment(event: React.FormEvent) {
    event.preventDefault();
    const text = comment.trim();
    if (!text) return;
    setComment("");
    await run(() => api("POST", `/api/notes/${note.id}/comments`, { body: text }));
  }

  async function remove() {
    if (!confirm("Notiz wirklich löschen?")) return;
    try {
      await api("DELETE", `/api/notes/${note.id}`);
      dirty.current = {};
      onClose();
      await reload();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Löschen fehlgeschlagen");
    }
  }

  async function undoArchive() {
    try {
      const saved = await patchNote({ archived: false });
      version.current = saved.version;
      await reload();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Notiz konnte nicht wiederhergestellt werden");
    }
  }

  async function toggleArchive() {
    try {
      const saved = await patchNote({ archived: !note.archived });
      version.current = saved.version;
      await reload();
      onClose();
      if (!note.archived) {
        notifyWithAction("Notiz archiviert", {
          label: "Rückgängig",
          onClick: () => void undoArchive()
        });
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Archivieren fehlgeschlagen");
    }
  }

  const doneCount = tasks.filter((task) => task.done).length;

  return (
    <div className="sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && void close()}>
      <section className={`sheet note-${note.color}`} role="dialog" aria-modal="true" aria-label="Notiz bearbeiten">
        <header className="sheet-header">
          <button className="ghost" onClick={() => void close()} aria-label="Schließen">
            ←
          </button>
          <span className={`save-state ${status}`}>
            {status === "saved" ? "Gespeichert" : status === "saving" ? "Speichert…" : "Nicht gespeichert"}
          </span>
          <span className="avatars">
            {others.map((entry) => {
              const member = space.members.find((item) => item.userId === entry.userId);
              return member ? <Avatar key={entry.userId} member={member} online /> : null;
            })}
          </span>
          <button className="ghost" onClick={() => void setField({ pinned: !note.pinned })} aria-pressed={note.pinned} title="Anheften">
            {note.pinned ? "★" : "☆"}
          </button>
        </header>

        {lockedBy && !override && (
          <div className="banner">
            {memberName(space.members, lockedBy)} bearbeitet gerade.{" "}
            <button className="link" onClick={() => setOverride(true)}>
              Trotzdem bearbeiten
            </button>
          </div>
        )}

        <div className="sheet-body">
          <textarea
            className="title-input"
            rows={1}
            placeholder="Titel"
            value={title}
            maxLength={200}
            readOnly={readOnly}
            onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
            onChange={(event) => {
              setTitle(event.target.value);
              edit({ title: event.target.value });
            }}
          />
          <textarea
            className="body-input"
            placeholder="Notiz schreiben…"
            value={body}
            maxLength={20_000}
            readOnly={readOnly}
            rows={6}
            onChange={(event) => {
              setBody(event.target.value);
              edit({ body: event.target.value });
            }}
          />

          <h3>
            Aufgaben {tasks.length > 0 && <small>{doneCount}/{tasks.length}</small>}
          </h3>
          <ul className="task-list">
            {tasks.map((task) => (
              <li key={task.id} className={task.done ? "done" : ""}>
                <input
                  type="checkbox"
                  checked={task.done}
                  aria-label={task.text}
                  onChange={(event) => void run(() => api("PATCH", `/api/tasks/${task.id}`, { done: event.target.checked }))}
                />
                <div className="task-main">
                  <span>{task.text}</span>
                  <div className="task-meta">
                    {space.kind === "shared" && (
                      <select
                        aria-label="Zugewiesen an"
                        value={task.assigneeId ?? ""}
                        onChange={(event) => void run(() => api("PATCH", `/api/tasks/${task.id}`, { assigneeId: event.target.value || null }))}
                      >
                        <option value="">Niemand</option>
                        {space.members.map((member) => (
                          <option key={member.userId} value={member.userId}>
                            {member.displayName}
                          </option>
                        ))}
                      </select>
                    )}
                    {space.kind === "private" && (
                      <button className="chip" onClick={() => void run(() => api("PATCH", `/api/tasks/${task.id}`, { assigneeId: task.assigneeId ? null : meId }))}>
                        {task.assigneeId ? "In „Meine Aufgaben“" : "Zu „Meine Aufgaben“"}
                      </button>
                    )}
                    <input
                      type="date"
                      aria-label="Fällig am"
                      value={task.dueDate ?? ""}
                      onChange={(event) => void run(() => api("PATCH", `/api/tasks/${task.id}`, { dueDate: event.target.value || null }))}
                    />
                    {task.dueDate && <small>{formatDue(task.dueDate)}</small>}
                  </div>
                </div>
                <button className="ghost danger" aria-label="Aufgabe löschen" onClick={() => void run(() => api("DELETE", `/api/tasks/${task.id}`))}>
                  ×
                </button>
              </li>
            ))}
          </ul>
          <form className="inline-form" onSubmit={addTask}>
            <input value={newTask} onChange={(event) => setNewTask(event.target.value)} placeholder="Aufgabe hinzufügen" maxLength={500} />
            <button className="primary" type="submit">
              +
            </button>
          </form>

          <h3>Kommentare</h3>
          <ul className="comment-list">
            {comments.map((item) => (
              <li key={item.id}>
                <strong>{memberName(space.members, item.authorId)}</strong> <small>{relativeTime(item.createdAt)}</small>
                <p>{item.body}</p>
              </li>
            ))}
          </ul>
          {space.kind === "shared" && (
            <div className="mention-row">
              {space.members
                .filter((member) => member.userId !== meId)
                .map((member) => (
                  <button key={member.userId} className="chip" type="button" onClick={() => setComment((value) => `${value}${value && !value.endsWith(" ") ? " " : ""}@${member.displayName} `)}>
                    @{member.displayName}
                  </button>
                ))}
            </div>
          )}
          <form className="inline-form" onSubmit={addComment}>
            <input value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Kommentar schreiben" maxLength={2000} />
            <button className="primary" type="submit">
              Senden
            </button>
          </form>

          <h3>Farbe</h3>
          <div className="color-row">
            {NOTE_COLORS.map((color) => (
              <button
                key={color}
                className={`swatch swatch-${color}${note.color === color ? " selected" : ""}`}
                aria-label={COLOR_LABELS[color]}
                aria-pressed={note.color === color}
                onClick={() => void setField({ color })}
              />
            ))}
          </div>

          <h3>Labels</h3>
          <div className="note-labels editor-labels">
            {note.labels.map((label) => (
              <button key={label} className="note-label" onClick={() => void removeLabel(label)} aria-label={`${label} entfernen`}>
                {label} <span aria-hidden="true">×</span>
              </button>
            ))}
            {note.labels.length === 0 && <span className="muted small">Noch keine Labels</span>}
          </div>
          <form className="inline-form" onSubmit={(event) => void addLabel(event)}>
            <input
              value={newLabel}
              onChange={(event) => setNewLabel(event.target.value)}
              placeholder="Label hinzufügen"
              maxLength={LIMITS.labelLength}
              aria-label="Neues Label"
            />
            <button className="primary" type="submit" disabled={!newLabel.trim() || note.labels.length >= LIMITS.noteLabels}>
              +
            </button>
          </form>

          <div className="sheet-actions">
            <button onClick={() => void toggleArchive()}>{note.archived ? "Wiederherstellen" : "Archivieren"}</button>
            <button className="danger" onClick={() => void remove()}>
              Löschen
            </button>
          </div>
          <p className="muted small">
            Zuletzt bearbeitet von {memberName(space.members, note.updatedBy)} · {relativeTime(note.updatedAt)}
          </p>
        </div>
      </section>
    </div>
  );
}
