import { beforeEach, describe, expect, it } from "vitest";
import { createNoteSchema, LIMITS, updateNoteSchema } from "../src/shared/types";
import * as service from "../src/worker/service";
import { HttpError, type User } from "../src/worker/service";
import { createTestDb } from "./d1";

const anna: User = { id: "u-anna", email: "anna@example.com", name: "Anna" };
const ben: User = { id: "u-ben", email: "ben@example.com", name: "Ben" };
const eve: User = { id: "u-eve", email: "eve@example.com", name: "Eve" };

let db: D1Database;

async function rejects(promise: Promise<unknown>, status: number, code?: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught
  );
  expect(error).toBeInstanceOf(HttpError);
  expect((error as HttpError).status).toBe(status);
  if (code) expect((error as HttpError).code).toBe(code);
}

async function sharedSpaceWithBen() {
  const space = await service.createSpace(db, anna.id, "Familie");
  const { token } = await service.createInvitation(db, anna, space.id, ben.email);
  await service.acceptInvitation(db, ben, token);
  return space;
}

beforeEach(async () => {
  db = createTestDb();
  for (const user of [anna, ben, eve]) await service.ensureProfile(db, user);
});

describe("spaces", () => {
  it("creates a private space once per user", async () => {
    await service.ensureProfile(db, anna);
    const spaces = await service.listSpaces(db, anna.id);
    expect(spaces.filter((space) => space.kind === "private")).toHaveLength(1);
  });

  it("limits owned shared spaces", async () => {
    for (let index = 0; index < LIMITS.ownedSpaces; index++) await service.createSpace(db, anna.id, `Space ${index}`);
    await rejects(service.createSpace(db, anna.id, "Zu viel"), 409, "space_limit");
  });

  it("hides spaces from non-members and restricts deletion to owners", async () => {
    const space = await sharedSpaceWithBen();
    await rejects(service.getSnapshot(db, eve.id, space.id), 404);
    await rejects(service.deleteSpace(db, ben.id, space.id), 403);
    await service.deleteSpace(db, anna.id, space.id);
    await rejects(service.getSnapshot(db, anna.id, space.id), 404);
  });

  it("does not delete or share the private space", async () => {
    const [privateSpace] = await service.listSpaces(db, anna.id);
    await rejects(service.deleteSpace(db, anna.id, privateSpace.id), 409, "private_space");
    await rejects(service.createInvitation(db, anna, privateSpace.id, ben.email), 409, "private_space");
  });
});

describe("notes", () => {
  it("trims labels and rejects duplicate labels", () => {
    expect(createNoteSchema.parse({ labels: ["  Reise  "] }).labels).toEqual(["Reise"]);
    expect(() => updateNoteSchema.parse({ baseVersion: 1, labels: ["Reise", "reise"] })).toThrow();
  });

  it("creates notes with labels and updates them", async () => {
    const space = await service.createSpace(db, anna.id, "Reisen");
    const note = await service.createNote(db, anna.id, space.id, {
      title: "Packliste",
      body: "",
      color: "yellow",
      labels: ["Reise", "Sommer"]
    });
    expect(note.labels).toEqual(["Reise", "Sommer"]);

    const { note: updated } = await service.updateNote(db, anna.id, note.id, {
      baseVersion: note.version,
      labels: ["Reise"]
    });
    expect(updated.labels).toEqual(["Reise"]);
  });

  it("rejects stale writes with the current version", async () => {
    const space = await sharedSpaceWithBen();
    const note = await service.createNote(db, anna.id, space.id, { title: "Einkauf", body: "", color: "yellow" });
    await service.updateNote(db, ben.id, note.id, { baseVersion: 1, title: "Einkauf Samstag" });
    await rejects(service.updateNote(db, anna.id, note.id, { baseVersion: 1, body: "Milch" }), 409, "version_conflict");
  });

  it("blocks access for non-members", async () => {
    const space = await service.createSpace(db, anna.id, "Privat geteilt");
    const note = await service.createNote(db, anna.id, space.id, { title: "x", body: "", color: "blue" });
    await rejects(service.updateNote(db, eve.id, note.id, { baseVersion: 1, title: "hack" }), 404);
    await rejects(service.deleteNote(db, eve.id, note.id), 404);
    await rejects(service.createNote(db, eve.id, space.id, { title: "", body: "", color: "blue" }), 404);
  });

  it("searches only accessible spaces and escapes wildcards", async () => {
    const space = await service.createSpace(db, anna.id, "Geheim");
    await service.createNote(db, anna.id, space.id, { title: "Urlaub 100%", body: "", color: "white" });
    expect(await service.search(db, anna.id, "Urlaub")).toHaveLength(1);
    expect(await service.search(db, anna.id, "100%")).toHaveLength(1);
    expect(await service.search(db, anna.id, "%")).toHaveLength(1);
    expect(await service.search(db, anna.id, "Urlaub 200%")).toHaveLength(0);
    expect(await service.search(db, eve.id, "Urlaub")).toHaveLength(0);
  });
});

describe("tasks and notifications", () => {
  it("assigns tasks only to members and notifies the assignee", async () => {
    const space = await sharedSpaceWithBen();
    const note = await service.createNote(db, anna.id, space.id, { title: "Haushalt", body: "", color: "green" });
    await rejects(service.createTask(db, anna.id, note.id, { text: "Regal", assigneeId: eve.id }), 400, "invalid_assignee");

    const { notified } = await service.createTask(db, anna.id, note.id, { text: "Regal reparieren", assigneeId: ben.id });
    expect(notified).toEqual([ben.id]);
    expect((await service.myTasks(db, ben.id)).map((task) => task.text)).toEqual(["Regal reparieren"]);
    expect(await service.listNotifications(db, ben.id)).toMatchObject([{ type: "assignment", actorName: "Anna", read: false }]);
  });

  it("does not notify when assigning to yourself and lets the creator know about completion", async () => {
    const space = await sharedSpaceWithBen();
    const note = await service.createNote(db, anna.id, space.id, { title: "Liste", body: "", color: "pink" });
    const own = await service.createTask(db, anna.id, note.id, { text: "Selbst", assigneeId: anna.id });
    expect(own.notified).toEqual([]);

    const task = await service.createTask(db, anna.id, note.id, { text: "Brot", assigneeId: ben.id });
    const done = await service.updateTask(db, ben.id, task.task.id, { done: true });
    expect(done.notified).toEqual([anna.id]);
    expect((await service.myTasks(db, ben.id)).map((item) => item.text)).toEqual([]);
  });

  it("enforces the task limit per note", async () => {
    const space = await service.createSpace(db, anna.id, "Limits");
    const note = await service.createNote(db, anna.id, space.id, { title: "", body: "", color: "white" });
    for (let index = 0; index < LIMITS.tasksPerNote; index++) {
      await service.createTask(db, anna.id, note.id, { text: `t${index}` });
    }
    await rejects(service.createTask(db, anna.id, note.id, { text: "one more" }), 409, "task_limit");
  });

  it("creates mention notifications only for members", async () => {
    const space = await sharedSpaceWithBen();
    const note = await service.createNote(db, anna.id, space.id, { title: "Plan", body: "", color: "blue" });
    const { notified } = await service.createComment(db, anna.id, note.id, "@Ben bitte bis Freitag, @Eve ignoriert");
    expect(notified).toEqual([ben.id]);
    await service.markNotificationsRead(db, ben.id);
    expect((await service.listNotifications(db, ben.id))[0].read).toBe(true);
  });
});

describe("invitations and members", () => {
  it("accepts a valid token once and shows the space to the new member", async () => {
    const space = await service.createSpace(db, anna.id, "Familie");
    const { token } = await service.createInvitation(db, anna, space.id, ben.email);
    expect(await service.previewInvitation(db, token)).toMatchObject({ spaceName: "Familie", inviterName: "Anna" });
    await service.acceptInvitation(db, ben, token);
    expect((await service.getSnapshot(db, ben.id, space.id)).space.members).toHaveLength(2);
    await rejects(service.acceptInvitation(db, eve, token), 404, "invalid_invitation");
  });

  it("rejects revoked and expired invitations", async () => {
    const space = await service.createSpace(db, anna.id, "Familie");
    const revoked = await service.createInvitation(db, anna, space.id, ben.email);
    await service.revokeInvitation(db, anna.id, revoked.invitation.id);
    await rejects(service.acceptInvitation(db, ben, revoked.token), 404, "invalid_invitation");

    const expired = await service.createInvitation(db, anna, space.id, ben.email);
    await db.prepare("UPDATE invitations SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?1").bind(expired.invitation.id).run();
    await rejects(service.acceptInvitation(db, ben, expired.token), 404, "invalid_invitation");
  });

  it("only owners invite and the member limit includes pending invitations", async () => {
    const space = await sharedSpaceWithBen();
    await rejects(service.createInvitation(db, ben, space.id, "x@example.com"), 403);
    await service.createInvitation(db, anna, space.id, "c@example.com");
    await service.createInvitation(db, anna, space.id, "d@example.com");
    await rejects(service.createInvitation(db, anna, space.id, "e@example.com"), 409, "member_limit");
  });

  it("lets members leave, owners remove, and unassigns removed members", async () => {
    const space = await sharedSpaceWithBen();
    const note = await service.createNote(db, anna.id, space.id, { title: "n", body: "", color: "white" });
    const { task } = await service.createTask(db, anna.id, note.id, { text: "t", assigneeId: ben.id });

    await rejects(service.removeMember(db, ben.id, space.id, anna.id), 403);
    await service.removeMember(db, ben.id, space.id, ben.id);
    await rejects(service.getSnapshot(db, ben.id, space.id), 404);
    const snapshot = await service.getSnapshot(db, anna.id, space.id);
    expect(snapshot.tasks.find((item) => item.id === task.id)?.assigneeId).toBeNull();
    await rejects(service.removeMember(db, anna.id, space.id, anna.id), 409, "owner_cannot_leave");
  });
});
