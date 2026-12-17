import { DurableObject } from "cloudflare:workers";
import { clientMessageSchema, type RoomEvent, type ServerMessage } from "../shared/types";

type Attachment = { userId: string; noteId: string | null; lockNoteId: string | null; lockUntil: number };

const LOCK_TTL_MS = 45_000;
const MAX_MESSAGE_BYTES = 2_048;
const MAX_MESSAGES_PER_10S = 60;

/**
 * One room per space. It only relays events and tracks ephemeral presence and soft locks;
 * all durable data lives in D1. State is kept in WebSocket attachments so it survives hibernation.
 */
export class SpaceRoom extends DurableObject {
  private rates = new WeakMap<WebSocket, { windowStart: number; count: number }>();

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/broadcast" && request.method === "POST") {
      this.dispatch((await request.json()) as RoomEvent);
      return new Response(null, { status: 204 });
    }

    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected websocket", { status: 426 });
    const userId = request.headers.get("x-user-id");
    if (!userId) return new Response("Unauthorized", { status: 401 });

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ userId, noteId: null, lockNoteId: null, lockUntil: 0 } satisfies Attachment);
    this.broadcastState();
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > MAX_MESSAGE_BYTES || this.rateLimited(ws)) return;
    let parsed;
    try {
      parsed = clientMessageSchema.safeParse(JSON.parse(raw));
    } catch {
      return;
    }
    if (!parsed.success) return;

    const attachment = ws.deserializeAttachment() as Attachment;
    const message = parsed.data;
    switch (message.type) {
      case "ping":
        return;
      case "presence":
        attachment.noteId = message.noteId;
        break;
      case "lock.acquire": {
        const holder = this.lockHolder(message.noteId, ws);
        if (holder) return;
        attachment.lockNoteId = message.noteId;
        attachment.lockUntil = Date.now() + LOCK_TTL_MS;
        break;
      }
      case "lock.release":
        if (attachment.lockNoteId === message.noteId) {
          attachment.lockNoteId = null;
          attachment.lockUntil = 0;
        }
        break;
    }
    ws.serializeAttachment(attachment);
    this.broadcastState();
  }

  webSocketClose(ws: WebSocket) {
    ws.close();
    this.broadcastState();
  }

  webSocketError(ws: WebSocket) {
    ws.close();
    this.broadcastState();
  }

  private rateLimited(ws: WebSocket) {
    const time = Date.now();
    const entry = this.rates.get(ws);
    if (!entry || time - entry.windowStart > 10_000) {
      this.rates.set(ws, { windowStart: time, count: 1 });
      return false;
    }
    entry.count += 1;
    return entry.count > MAX_MESSAGES_PER_10S;
  }

  private lockHolder(noteId: string, except?: WebSocket) {
    const time = Date.now();
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === except) continue;
      const attachment = socket.deserializeAttachment() as Attachment | null;
      if (attachment?.lockNoteId === noteId && attachment.lockUntil > time) return attachment.userId;
    }
    return null;
  }

  private send(socket: WebSocket, message: ServerMessage) {
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // The socket is closing; the close handler cleans up.
    }
  }

  private broadcastState() {
    const time = Date.now();
    const users = new Map<string, string | null>();
    const locks: { noteId: string; userId: string }[] = [];
    const sockets = this.ctx.getWebSockets();
    for (const socket of sockets) {
      const attachment = socket.deserializeAttachment() as Attachment | null;
      if (!attachment) continue;
      users.set(attachment.userId, attachment.noteId ?? users.get(attachment.userId) ?? null);
      if (attachment.lockNoteId && attachment.lockUntil > time) {
        locks.push({ noteId: attachment.lockNoteId, userId: attachment.userId });
      }
    }
    const presence: ServerMessage = { type: "presence", users: [...users].map(([userId, noteId]) => ({ userId, noteId })) };
    const lockMessage: ServerMessage = { type: "locks", locks };
    for (const socket of sockets) {
      this.send(socket, presence);
      this.send(socket, lockMessage);
    }
  }

  private dispatch(event: RoomEvent) {
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as Attachment | null;
      if (event.type === "notification" && attachment?.userId !== event.userId) continue;
      if (event.type === "member.removed") {
        if (attachment?.userId === event.userId) {
          this.send(socket, event);
          socket.close(4403, "removed");
        }
        continue;
      }
      this.send(socket, event);
    }
    if (event.type === "member.removed") this.broadcastState();
  }
}
