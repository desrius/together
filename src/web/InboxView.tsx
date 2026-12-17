import { useEffect, useState } from "react";
import type { AppNotification } from "../shared/types";
import { api } from "./api";
import { relativeTime } from "./util";

type Props = {
  refreshKey: number;
  onOpen: (spaceId: string, noteId: string) => void;
  onRead: () => void;
  notify: (message: string) => void;
};

const TEXT: Record<AppNotification["type"], string> = {
  mention: "hat dich erwähnt",
  assignment: "hat dir eine Aufgabe zugewiesen",
  task_done: "hat eine Aufgabe erledigt"
};

export function InboxView({ refreshKey, onOpen, onRead, notify }: Props) {
  const [items, setItems] = useState<AppNotification[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<AppNotification[]>("GET", "/api/notifications")
      .then(async (list) => {
        if (cancelled) return;
        setItems(list);
        if (list.some((item) => !item.read)) {
          await api("POST", "/api/notifications/read", {});
          onRead();
        }
      })
      .catch((error) => notify(error instanceof Error ? error.message : "Posteingang konnte nicht geladen werden"));
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  return (
    <div className="view">
      <header className="view-header">
        <h1>Posteingang</h1>
      </header>
      {items === null && <p className="muted">Lädt…</p>}
      {items?.length === 0 && <p className="empty">Noch keine Benachrichtigungen. Erwähnungen und zugewiesene Aufgaben erscheinen hier.</p>}
      <ul className="note-list">
        {items?.map((item) => (
          <li key={item.id}>
            <button className={`note-row${item.read ? "" : " unread"}`} onClick={() => onOpen(item.spaceId, item.noteId)}>
              <strong>
                {item.actorName} {TEXT[item.type]}
              </strong>
              <span className="preview">{item.text}</span>
              <span className="muted small">{relativeTime(item.createdAt)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
