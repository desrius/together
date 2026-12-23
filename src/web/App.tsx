import { AppShell } from "@desrius/app-shell";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppNotification, Space } from "../shared/types";
import { api, auth } from "./api";
import { InboxView } from "./InboxView";
import { JoinView } from "./JoinView";
import { NoteEditor } from "./NoteEditor";
import { NotesView } from "./NotesView";
import { SpacesView } from "./SpacesView";
import { TasksView } from "./TasksView";
import { Toast, type ToastAction } from "./ui";
import { useSpace } from "./useSpace";

type Tab = "notes" | "tasks" | "inbox" | "spaces";
type Me = { id: string; name: string; email: string };

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "notes", label: "Notizen", icon: "📝" },
  { id: "tasks", label: "Aufgaben", icon: "☑" },
  { id: "inbox", label: "Inbox", icon: "🔔" },
  { id: "spaces", label: "Spaces", icon: "👥" }
];

const STORAGE_KEY = "together.space";

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [spaceId, setSpaceId] = useState<string | null>(() => localStorage.getItem(STORAGE_KEY));
  const [tab, setTab] = useState<Tab>("notes");
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [toastAction, setToastAction] = useState<ToastAction | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const unreadRef = useRef(0);
  const joinToken = location.pathname.startsWith("/join/") ? decodeURIComponent(location.pathname.slice(6)) : null;

  const notify = useCallback((message: string) => {
    setToast(message);
    setToastAction(null);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => {
      setToast(null);
      setToastAction(null);
    }, 3500);
  }, []);

  const notifyWithAction = useCallback((message: string, action: ToastAction) => {
    setToast(message);
    setToastAction(action);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => {
      setToast(null);
      setToastAction(null);
    }, 5000);
  }, []);

  const handleToastAction = useCallback(() => {
    const action = toastAction;
    clearTimeout(toastTimer.current);
    setToast(null);
    setToastAction(null);
    action?.onClick();
  }, [toastAction]);

  const loadSpaces = useCallback(async () => {
    const list = await api<Space[]>("GET", "/api/spaces");
    setSpaces(list);
    setSpaceId((current) => (current && list.some((space) => space.id === current) ? current : (list[0]?.id ?? null)));
    return list;
  }, []);

  const refreshUnread = useCallback(async (announce: boolean) => {
    try {
      const list = await api<AppNotification[]>("GET", "/api/notifications");
      const count = list.filter((item) => !item.read).length;
      if (announce && count > unreadRef.current) {
        const newest = list.find((item) => !item.read);
        notify(newest ? `${newest.actorName}: ${newest.text || "Neue Benachrichtigung"}` : "Neue Benachrichtigung");
        setRefreshKey((value) => value + 1);
      }
      unreadRef.current = count;
      setUnread(count);
    } catch {
      // The next poll retries.
    }
  }, [notify]);

  useEffect(() => {
    void (async () => {
      const { user } = await api<{ user: Me }>("GET", "/api/me");
      setMe(user);
      await loadSpaces();
      await refreshUnread(false);
    })().catch((error) => notify(error instanceof Error ? error.message : "Start fehlgeschlagen"));
    const poll = setInterval(() => void refreshUnread(true), 60_000);
    return () => clearInterval(poll);
  }, [loadSpaces, refreshUnread, notify]);

  useEffect(() => {
    if (spaceId) localStorage.setItem(STORAGE_KEY, spaceId);
  }, [spaceId]);

  const { data, reload, presence, locks, online, send, error } = useSpace(me && !joinToken ? spaceId : null, {
    onNotification: () => void refreshUnread(true),
    onGone: () => {
      setOpenNoteId(null);
      notify("Du hast keinen Zugriff mehr auf diesen Space.");
      void loadSpaces();
    }
  });

  const reloadAll = useCallback(async () => {
    await Promise.all([reload(), loadSpaces()]);
  }, [reload, loadSpaces]);

  function openNote(targetSpaceId: string, noteId: string) {
    setSpaceId(targetSpaceId);
    setTab("notes");
    setOpenNoteId(noteId);
  }

  const openedNote = openNoteId ? data?.notes.find((note) => note.id === openNoteId) : undefined;

  return (
    <AppShell
      appId="together"
      appName="Together"
      accountName={me?.name}
      accountAction={<button type="button" onClick={() => void auth.signOut().then(() => location.assign(auth.loginUrl()))}>Abmelden</button>}
    >
      <main className="together">
        {joinToken ? (
          <JoinView
            token={joinToken}
            onJoined={(joinedId) => {
              history.replaceState(null, "", "/");
              setSpaceId(joinedId);
              void loadSpaces();
              location.reload();
            }}
          />
        ) : (
          <>
            {error && <p className="banner">{error}</p>}
            {tab === "notes" && data && (
              <NotesView snapshot={data} presence={presence} online={online} reload={reloadAll} onOpen={openNote} notify={notify} />
            )}
            {tab === "notes" && !data && !error && <p className="muted view">Lädt…</p>}
            {tab === "tasks" && <TasksView onOpen={openNote} refreshKey={refreshKey} notify={notify} />}
            {tab === "inbox" && (
              <InboxView refreshKey={refreshKey} onOpen={openNote} onRead={() => { unreadRef.current = 0; setUnread(0); }} notify={notify} />
            )}
            {tab === "spaces" && me && (
              <SpacesView
                spaces={spaces}
                currentId={spaceId}
                meId={me.id}
                onSelect={(id) => {
                  setSpaceId(id);
                  setTab("notes");
                }}
                onChanged={async () => {
                  await loadSpaces();
                  await reload();
                }}
                notify={notify}
              />
            )}
          </>
        )}

        {openedNote && data && me && (
          <NoteEditor
            key={openedNote.id}
            note={openedNote}
            tasks={data.tasks.filter((task) => task.noteId === openedNote.id)}
            comments={data.comments.filter((comment) => comment.noteId === openedNote.id)}
            space={data.space}
            meId={me.id}
            locks={locks}
            presence={presence}
            send={send}
            reload={reloadAll}
            onClose={() => setOpenNoteId(null)}
            notify={notify}
            notifyWithAction={notifyWithAction}
          />
        )}

        <nav className="tabbar" aria-label="Hauptnavigation">
          {TABS.map((item) => (
            <button key={item.id} aria-current={tab === item.id ? "page" : undefined} onClick={() => setTab(item.id)}>
              <span aria-hidden="true">{item.icon}</span>
              <span>{item.label}</span>
              {item.id === "inbox" && unread > 0 && <b className="badge">{unread}</b>}
            </button>
          ))}
        </nav>
        <Toast message={toast} action={toastAction} onAction={handleToastAction} />
      </main>
    </AppShell>
  );
}
