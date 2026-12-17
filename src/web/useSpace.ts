import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, ServerMessage, SpaceSnapshot } from "../shared/types";
import { ApiError, api, socketUrl } from "./api";

export type Presence = { userId: string; noteId: string | null }[];
export type Locks = { noteId: string; userId: string }[];

type Options = { onNotification: () => void; onGone: () => void };

const HIDDEN_DISCONNECT_MS = 60_000;

/** Loads a space snapshot and keeps it fresh through the space's WebSocket room. */
export function useSpace(spaceId: string | null, options: Options) {
  const [data, setData] = useState<SpaceSnapshot | null>(null);
  const [presence, setPresence] = useState<Presence>([]);
  const [locks, setLocks] = useState<Locks>([]);
  const [online, setOnline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const socket = useRef<WebSocket | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const reload = useCallback(async () => {
    if (!spaceId) return;
    try {
      setData(await api<SpaceSnapshot>("GET", `/api/spaces/${spaceId}`));
      setError(null);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 404) optionsRef.current.onGone();
      else setError(caught instanceof Error ? caught.message : "Fehler beim Laden");
    }
  }, [spaceId]);

  const reloadTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const scheduleReload = useCallback(() => {
    clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(() => void reload(), 120);
  }, [reload]);

  const send = useCallback((message: ClientMessage) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(message));
  }, []);

  useEffect(() => {
    setData(null);
    setPresence([]);
    setLocks([]);
    if (!spaceId) return;
    void reload();

    let closed = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let hiddenTimer: ReturnType<typeof setTimeout> | undefined;

    const connect = async () => {
      if (closed || socket.current) return;
      try {
        const ws = new WebSocket(await socketUrl(spaceId));
        socket.current = ws;
        ws.onopen = () => {
          attempt = 0;
          setOnline(true);
          void reload();
          heartbeat = setInterval(() => ws.send(JSON.stringify({ type: "ping" })), 25_000);
        };
        ws.onmessage = (event) => {
          let message: ServerMessage;
          try {
            message = JSON.parse(event.data as string);
          } catch {
            return;
          }
          if (message.type === "changed") scheduleReload();
          else if (message.type === "presence") setPresence(message.users);
          else if (message.type === "locks") setLocks(message.locks);
          else if (message.type === "notification") optionsRef.current.onNotification();
          else if (message.type === "member.removed" || message.type === "space.deleted") optionsRef.current.onGone();
        };
        ws.onclose = (event) => {
          clearInterval(heartbeat);
          socket.current = null;
          setOnline(false);
          setPresence([]);
          if (closed || event.code === 4403 || document.hidden) return;
          const delay = Math.min(30_000, 1000 * 2 ** attempt++) + Math.random() * 500;
          retryTimer = setTimeout(() => void connect(), delay);
        };
        ws.onerror = () => ws.close();
      } catch {
        socket.current = null;
        retryTimer = setTimeout(() => void connect(), Math.min(30_000, 1000 * 2 ** attempt++));
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        hiddenTimer = setTimeout(() => socket.current?.close(), HIDDEN_DISCONNECT_MS);
      } else {
        clearTimeout(hiddenTimer);
        void reload();
        void connect();
      }
    };
    const onOnline = () => {
      void reload();
      void connect();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    void connect();

    return () => {
      closed = true;
      clearTimeout(retryTimer);
      clearTimeout(hiddenTimer);
      clearTimeout(reloadTimer.current);
      clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      socket.current?.close();
      socket.current = null;
    };
  }, [spaceId, reload, scheduleReload]);

  return { data, setData, reload, presence, locks, online, error, send };
}
