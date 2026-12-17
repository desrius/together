import { AuthenticationError, createAuthVerifier } from "@desrius/auth-server";
import { ZodError, type ZodTypeAny, type z } from "zod";
import {
  createCommentSchema,
  createNoteSchema,
  createSpaceSchema,
  createTaskSchema,
  inviteSchema,
  markReadSchema,
  updateNoteSchema,
  updateSpaceSchema,
  updateTaskSchema,
  type RoomEvent
} from "../shared/types";
import * as service from "./service";
import { HttpError, type User } from "./service";

export { SpaceRoom } from "./room";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  SPACE_ROOM: DurableObjectNamespace;
  AUTH_URL: string;
  PUBLIC_ORIGIN: string;
}

const MAX_BODY_BYTES = 128 * 1024;
const verifiers = new Map<string, ReturnType<typeof createAuthVerifier>>();

const securityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "Cache-Control": "no-store"
};

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: securityHeaders });
}

function verifier(env: Env) {
  const issuer = env.AUTH_URL.replace(/\/+$/, "");
  const existing = verifiers.get(issuer);
  if (existing) return existing;
  const created = createAuthVerifier({ authUrl: issuer });
  verifiers.set(issuer, created);
  return created;
}

async function authenticate(request: Request, env: Env, url: URL): Promise<User> {
  const queryToken = url.pathname.endsWith("/ws") ? url.searchParams.get("token") : null;
  const verified = queryToken
    ? await verifier(env).verify(queryToken)
    : await verifier(env).request(request);
  return { id: verified.id, email: verified.email, name: verified.name };
}

async function parseBody<T extends ZodTypeAny>(request: Request, schema: T): Promise<z.infer<T>> {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, "payload_too_large");
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, "invalid_json");
  }
  return schema.parse(data);
}

function room(env: Env, spaceId: string) {
  return env.SPACE_ROOM.get(env.SPACE_ROOM.idFromName(spaceId));
}

function emit(env: Env, ctx: ExecutionContext, spaceId: string, event: RoomEvent) {
  ctx.waitUntil(
    room(env, spaceId)
      .fetch("https://room/broadcast", { method: "POST", body: JSON.stringify(event) })
      .then(() => undefined)
      .catch(() => undefined)
  );
}

function emitNotifications(env: Env, ctx: ExecutionContext, spaceId: string, userIds: string[]) {
  for (const userId of userIds) emit(env, ctx, spaceId, { type: "notification", userId });
}

type Handler = (args: { request: Request; user: User; params: string[]; url: URL; env: Env; ctx: ExecutionContext }) => Promise<Response>;

const routes: { method: string; pattern: RegExp; handler: Handler }[] = [];
function route(method: string, path: string, handler: Handler) {
  routes.push({ method, pattern: new RegExp(`^${path.replace(/:[a-zA-Z]+/g, "([^/]+)")}$`), handler });
}

route("GET", "/api/me", async ({ user, env }) => {
  await service.ensureProfile(env.DB, user);
  return json({ user });
});

route("GET", "/api/spaces", async ({ user, env }) => json(await service.listSpaces(env.DB, user.id)));

route("POST", "/api/spaces", async ({ request, user, env }) => {
  const { name } = await parseBody(request, createSpaceSchema);
  return json(await service.createSpace(env.DB, user.id, name), 201);
});

route("GET", "/api/spaces/:id", async ({ params, user, env }) => json(await service.getSnapshot(env.DB, user.id, params[0])));

route("PATCH", "/api/spaces/:id", async ({ request, params, user, env, ctx }) => {
  const patch = await parseBody(request, updateSpaceSchema);
  const space = await service.updateSpace(env.DB, user.id, params[0], patch);
  emit(env, ctx, params[0], { type: "changed", scope: "space", by: user.id });
  return json(space);
});

route("DELETE", "/api/spaces/:id", async ({ params, user, env, ctx }) => {
  await service.deleteSpace(env.DB, user.id, params[0]);
  emit(env, ctx, params[0], { type: "space.deleted" });
  return json({ ok: true });
});

route("GET", "/api/spaces/:id/ws", async ({ request, params, user, env }) => {
  if (request.headers.get("Upgrade") !== "websocket") return json({ error: { code: "upgrade_required" } }, 426);
  const origin = request.headers.get("Origin");
  const allowed = new Set([env.PUBLIC_ORIGIN, "http://localhost:8787", "http://localhost:5173"]);
  if (origin && !allowed.has(origin)) return json({ error: { code: "forbidden_origin" } }, 403);
  await service.requireMember(env.DB, params[0], user.id);
  const forwarded = new Request("https://room/ws", { headers: { Upgrade: "websocket", "x-user-id": user.id } });
  return room(env, params[0]).fetch(forwarded);
});

route("POST", "/api/spaces/:id/notes", async ({ request, params, user, env, ctx }) => {
  const input = await parseBody(request, createNoteSchema);
  const note = await service.createNote(env.DB, user.id, params[0], input);
  emit(env, ctx, params[0], { type: "changed", scope: "notes", noteId: note.id, by: user.id });
  return json(note, 201);
});

route("PATCH", "/api/notes/:id", async ({ request, params, user, env, ctx }) => {
  const patch = await parseBody(request, updateNoteSchema);
  const { note, spaceId } = await service.updateNote(env.DB, user.id, params[0], patch);
  emit(env, ctx, spaceId, { type: "changed", scope: "notes", noteId: note.id, by: user.id });
  return json(note);
});

route("DELETE", "/api/notes/:id", async ({ params, user, env, ctx }) => {
  const spaceId = await service.deleteNote(env.DB, user.id, params[0]);
  emit(env, ctx, spaceId, { type: "changed", scope: "notes", noteId: params[0], by: user.id });
  return json({ ok: true });
});

route("POST", "/api/notes/:id/tasks", async ({ request, params, user, env, ctx }) => {
  const input = await parseBody(request, createTaskSchema);
  const { task, spaceId, notified } = await service.createTask(env.DB, user.id, params[0], input);
  emit(env, ctx, spaceId, { type: "changed", scope: "tasks", noteId: params[0], by: user.id });
  emitNotifications(env, ctx, spaceId, notified);
  return json(task, 201);
});

route("GET", "/api/tasks/mine", async ({ user, env }) => json(await service.myTasks(env.DB, user.id)));

route("PATCH", "/api/tasks/:id", async ({ request, params, user, env, ctx }) => {
  const patch = await parseBody(request, updateTaskSchema);
  const { task, spaceId, notified } = await service.updateTask(env.DB, user.id, params[0], patch);
  emit(env, ctx, spaceId, { type: "changed", scope: "tasks", noteId: task.noteId, by: user.id });
  emitNotifications(env, ctx, spaceId, notified);
  return json(task);
});

route("DELETE", "/api/tasks/:id", async ({ params, user, env, ctx }) => {
  const spaceId = await service.deleteTask(env.DB, user.id, params[0]);
  emit(env, ctx, spaceId, { type: "changed", scope: "tasks", by: user.id });
  return json({ ok: true });
});

route("POST", "/api/notes/:id/comments", async ({ request, params, user, env, ctx }) => {
  const { body } = await parseBody(request, createCommentSchema);
  const { comment, spaceId, notified } = await service.createComment(env.DB, user.id, params[0], body);
  emit(env, ctx, spaceId, { type: "changed", scope: "comments", noteId: params[0], by: user.id });
  emitNotifications(env, ctx, spaceId, notified);
  return json(comment, 201);
});

route("GET", "/api/search", async ({ url, user, env }) => {
  const query = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
  return json(query ? await service.search(env.DB, user.id, query) : []);
});

route("GET", "/api/notifications", async ({ user, env }) => json(await service.listNotifications(env.DB, user.id)));

route("POST", "/api/notifications/read", async ({ request, user, env }) => {
  const { ids } = await parseBody(request, markReadSchema);
  await service.markNotificationsRead(env.DB, user.id, ids);
  return json({ ok: true });
});

route("GET", "/api/spaces/:id/invitations", async ({ params, user, env }) =>
  json(await service.listInvitations(env.DB, user.id, params[0]))
);

route("POST", "/api/spaces/:id/invitations", async ({ request, params, user, env }) => {
  const { email } = await parseBody(request, inviteSchema);
  const { invitation, token } = await service.createInvitation(env.DB, user, params[0], email);
  return json({ invitation, link: `${env.PUBLIC_ORIGIN}/join/${token}` }, 201);
});

route("DELETE", "/api/invitations/:id", async ({ params, user, env }) => {
  await service.revokeInvitation(env.DB, user.id, params[0]);
  return json({ ok: true });
});

route("GET", "/api/invitations/:token", async ({ params, env }) => json(await service.previewInvitation(env.DB, params[0])));

route("POST", "/api/invitations/:token/accept", async ({ params, user, env, ctx }) => {
  await service.ensureProfile(env.DB, user);
  const spaceId = await service.acceptInvitation(env.DB, user, params[0]);
  emit(env, ctx, spaceId, { type: "changed", scope: "members", by: user.id });
  return json({ spaceId });
});

route("DELETE", "/api/spaces/:id/members/:userId", async ({ params, user, env, ctx }) => {
  await service.removeMember(env.DB, user.id, params[0], params[1]);
  emit(env, ctx, params[0], { type: "member.removed", userId: params[1] });
  emit(env, ctx, params[0], { type: "changed", scope: "members", by: user.id });
  return json({ ok: true });
});

async function handleApi(request: Request, env: Env, ctx: ExecutionContext, url: URL) {
  const candidates = routes.filter((entry) => entry.pattern.test(url.pathname));
  if (!candidates.length) return json({ error: { code: "not_found" } }, 404);
  const match = candidates.find((entry) => entry.method === request.method);
  if (!match) return json({ error: { code: "method_not_allowed" } }, 405);

  try {
    const user = await authenticate(request, env, url);
    const params = (url.pathname.match(match.pattern) ?? []).slice(1).map(decodeURIComponent);
    return await match.handler({ request, user, params, url, env, ctx });
  } catch (error) {
    if (error instanceof AuthenticationError) return json({ error: { code: "unauthorized", message: error.message } }, 401);
    if (error instanceof HttpError) {
      const extra = "current" in error ? { current: (error as HttpError & { current: unknown }).current } : {};
      return json({ error: { code: error.code, message: error.message, ...extra } }, error.status);
    }
    if (error instanceof ZodError) return json({ error: { code: "invalid_request", message: "Ungültige Eingabe" } }, 400);
    console.error(error);
    return json({ error: { code: "internal_error" } }, 500);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return handleApi(request, env, ctx, url);
    return env.ASSETS.fetch(request);
  }
} satisfies ExportedHandler<Env>;
