import { useEffect, useMemo, useRef, useState } from "react";
import type { Note, Space, SpaceSnapshot, Task } from "../shared/types";
import { api } from "./api";
import { Avatar } from "./ui";
import { relativeTime } from "./util";
import type { Presence } from "./useSpace";

type SearchHit = { noteId: string; spaceId: string; spaceName: string; title: string; snippet: string };

type Props = {
  snapshot: SpaceSnapshot;
  presence: Presence;
  online: boolean;
  reload: () => Promise<void>;
  onOpen: (spaceId: string, noteId: string) => void;
  notify: (message: string) => void;
};

const CARD_WIDTH = { small: 150, medium: 210, large: 290 } as const;
const CARD_HEIGHT = 170;
const NEXT_SIZE = { small: "medium", medium: "large", large: "small" } as const;

function progress(tasks: Task[]) {
  return tasks.length ? `${tasks.filter((task) => task.done).length}/${tasks.length}` : null;
}

export function NotesView({ snapshot, presence, online, reload, onOpen, notify }: Props) {
  const { space, notes, tasks } = snapshot;
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [selectedLabel, setSelectedLabel] = useState("");

  useEffect(() => {
    setSelectedLabel("");
  }, [space.id, showArchived]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setHits(null);
      return;
    }
    const timer = setTimeout(() => {
      api<SearchHit[]>("GET", `/api/search?q=${encodeURIComponent(trimmed)}`)
        .then(setHits)
        .catch(() => setHits([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const visible = useMemo(
    () =>
      notes
        .filter((note) => note.archived === showArchived)
        .filter((note) => !selectedLabel || note.labels.includes(selectedLabel))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt)),
    [notes, showArchived, selectedLabel]
  );
  const labels = useMemo(
    () => [...new Set(notes.filter((note) => note.archived === showArchived).flatMap((note) => note.labels))].sort((a, b) => a.localeCompare(b)),
    [notes, showArchived]
  );
  useEffect(() => {
    if (selectedLabel && !labels.includes(selectedLabel)) setSelectedLabel("");
  }, [labels, selectedLabel]);
  const tasksByNote = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const task of tasks) map.set(task.noteId, [...(map.get(task.noteId) ?? []), task]);
    return map;
  }, [tasks]);

  async function createNote() {
    try {
      const note = await api<Note>("POST", `/api/spaces/${space.id}/notes`, {});
      await reload();
      onOpen(space.id, note.id);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Notiz konnte nicht erstellt werden");
    }
  }

  async function setView(view: "list" | "board") {
    try {
      await api("PATCH", `/api/spaces/${space.id}`, { view });
      await reload();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Ansicht konnte nicht geändert werden");
    }
  }

  const onlineIds = new Set(presence.map((entry) => entry.userId));

  return (
    <div className="view">
      <header className="view-header">
        <div>
          <h1>{space.name}</h1>
          <span className="muted small">
            <span className={`dot ${online ? "on" : "off"}`} /> {online ? "Live" : "Offline"}
          </span>
        </div>
        <span className="avatars">
          {space.members.map((member) => (
            <Avatar key={member.userId} member={member} online={onlineIds.has(member.userId)} />
          ))}
        </span>
      </header>

      <div className="toolbar">
        <input type="search" placeholder="Alle Notizen durchsuchen" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Suche" />
        <div className="segmented" role="group" aria-label="Ansicht">
          <button aria-pressed={space.view === "list"} onClick={() => void setView("list")}>
            Liste
          </button>
          <button aria-pressed={space.view === "board"} onClick={() => void setView("board")}>
            Board
          </button>
        </div>
      </div>

      {!hits && labels.length > 0 && (
        <div className="label-filters" role="group" aria-label="Nach Label filtern">
          <button className={`filter-chip${selectedLabel ? "" : " active"}`} aria-pressed={!selectedLabel} onClick={() => setSelectedLabel("")}>
            Alle
          </button>
          {labels.map((label) => (
            <button
              key={label}
              className={`filter-chip${selectedLabel === label ? " active" : ""}`}
              aria-pressed={selectedLabel === label}
              onClick={() => setSelectedLabel((current) => (current === label ? "" : label))}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {hits ? (
        <ul className="note-list">
          {hits.length === 0 && <li className="empty">Keine Treffer.</li>}
          {hits.map((hit) => (
            <li key={hit.noteId}>
              <button className="note-row" onClick={() => onOpen(hit.spaceId, hit.noteId)}>
                <strong>{hit.title || "Ohne Titel"}</strong>
                <span className="muted small">{hit.spaceName}</span>
                <span className="preview">{hit.snippet}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : space.view === "board" ? (
        <Board space={space} notes={visible} tasksByNote={tasksByNote} reload={reload} onOpen={onOpen} notify={notify} />
      ) : (
        <ul className="note-list">
          {visible.length === 0 && (
            <li className="empty">
              {showArchived
                ? "Keine archivierten Notizen."
                : selectedLabel
                  ? `Keine Notizen mit Label „${selectedLabel}“.`
                  : "Noch keine Notizen. Tippe auf +, um die erste zu schreiben."}
            </li>
          )}
          {visible.map((note) => {
            const noteTasks = tasksByNote.get(note.id) ?? [];
            return (
              <li key={note.id}>
                <button className={`note-row note-${note.color}`} onClick={() => onOpen(space.id, note.id)}>
                  <strong>
                    {note.pinned && "★ "}
                    {note.title || "Ohne Titel"}
                  </strong>
                  <span className="preview">{note.body.split("\n")[0]}</span>
                  {note.labels.length > 0 && (
                    <span className="note-labels">
                      {note.labels.map((label) => (
                        <span className="note-label" key={label}>
                          {label}
                        </span>
                      ))}
                    </span>
                  )}
                  <span className="muted small">
                    {progress(noteTasks) && <>☑ {progress(noteTasks)} · </>}
                    {relativeTime(note.updatedAt)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <button className="link archive-toggle" onClick={() => setShowArchived((value) => !value)}>
        {showArchived ? "Aktive Notizen anzeigen" : "Archiv anzeigen"}
      </button>
      <button className="fab" onClick={() => void createNote()} aria-label="Neue Notiz">
        +
      </button>
    </div>
  );
}

function Board({
  space,
  notes,
  tasksByNote,
  reload,
  onOpen,
  notify
}: {
  space: Space;
  notes: Note[];
  tasksByNote: Map<string, Task[]>;
  reload: () => Promise<void>;
  onOpen: (spaceId: string, noteId: string) => void;
  notify: (message: string) => void;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const [overrides, setOverrides] = useState<Record<string, { x: number; y: number }>>({});
  const drag = useRef<{ id: string; startX: number; startY: number; x0: number; y0: number } | null>(null);

  const positions = notes.map((note, index) => ({
    note,
    x: overrides[note.id]?.x ?? note.boardX ?? 12 + (index % 3) * 224,
    y: overrides[note.id]?.y ?? note.boardY ?? 12 + Math.floor(index / 3) * (CARD_HEIGHT + 12)
  }));
  const height = Math.max(480, ...positions.map((entry) => entry.y + CARD_HEIGHT + 80));

  async function move(note: Note, fields: Record<string, unknown>) {
    try {
      await api("PATCH", `/api/notes/${note.id}`, { baseVersion: note.version, ...fields });
    } catch (error) {
      notify(error instanceof Error ? error.message : "Verschieben fehlgeschlagen");
    }
    await reload();
    setOverrides((current) => {
      const { [note.id]: _removed, ...rest } = current;
      return rest;
    });
  }

  async function tidy() {
    const width = surface.current?.clientWidth ?? 360;
    const columns = Math.max(1, Math.floor((width - 12) / 222));
    await Promise.all(
      notes.map((note, index) =>
        api("PATCH", `/api/notes/${note.id}`, {
          baseVersion: note.version,
          boardX: 12 + (index % columns) * 222,
          boardY: 12 + Math.floor(index / columns) * (CARD_HEIGHT + 12)
        }).catch(() => undefined)
      )
    );
    await reload();
  }

  return (
    <>
      <button className="link" onClick={() => void tidy()}>
        Aufräumen
      </button>
      <div className="board" ref={surface}>
        <div className="board-surface" style={{ height }}>
          {positions.map(({ note, x, y }) => {
            const noteTasks = tasksByNote.get(note.id) ?? [];
            return (
              <article
                key={note.id}
                className={`card note-${note.color}`}
                style={{ left: x, top: y, width: CARD_WIDTH[note.boardSize], height: CARD_HEIGHT }}
              >
                <button className="card-open" onClick={() => onOpen(space.id, note.id)}>
                  <strong>{note.title || "Ohne Titel"}</strong>
                  <span className="preview">{note.body}</span>
                  {note.labels.length > 0 && (
                    <span className="note-labels">
                      {note.labels.map((label) => (
                        <span className="note-label" key={label}>
                          {label}
                        </span>
                      ))}
                    </span>
                  )}
                  {noteTasks.length > 0 && (
                    <span className="small">
                      ☑ {noteTasks.filter((task) => task.done).length}/{noteTasks.length}
                    </span>
                  )}
                </button>
                <button className="card-size" aria-label="Größe ändern" onClick={() => void move(note, { boardSize: NEXT_SIZE[note.boardSize] })}>
                  ⤢
                </button>
                <span
                  className="card-handle"
                  role="button"
                  aria-label="Verschieben"
                  onPointerDown={(event) => {
                    event.currentTarget.setPointerCapture(event.pointerId);
                    drag.current = { id: note.id, startX: event.clientX, startY: event.clientY, x0: x, y0: y };
                  }}
                  onPointerMove={(event) => {
                    const current = drag.current;
                    if (!current || current.id !== note.id) return;
                    setOverrides((existing) => ({
                      ...existing,
                      [note.id]: {
                        x: Math.max(0, current.x0 + event.clientX - current.startX),
                        y: Math.max(0, current.y0 + event.clientY - current.startY)
                      }
                    }));
                  }}
                  onPointerUp={() => {
                    const current = drag.current;
                    drag.current = null;
                    const final = overrides[note.id];
                    if (current && final) void move(note, { boardX: Math.round(final.x), boardY: Math.round(final.y) });
                  }}
                  onPointerCancel={() => {
                    drag.current = null;
                    setOverrides((existing) => {
                      const { [note.id]: _removed, ...rest } = existing;
                      return rest;
                    });
                  }}
                >
                  ⠿
                </span>
              </article>
            );
          })}
        </div>
      </div>
    </>
  );
}
