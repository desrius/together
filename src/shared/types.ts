import { z } from "zod";

export const LIMITS = {
  ownedSpaces: 5,
  membersPerSpace: 4,
  noteTitle: 200,
  noteBody: 20_000,
  tasksPerNote: 200,
  taskText: 500,
  noteLabels: 8,
  labelLength: 24,
  comment: 2_000,
  spaceName: 60,
  invitationDays: 7
} as const;

export const NOTE_COLORS = ["yellow", "pink", "blue", "green", "purple", "white"] as const;
export const BOARD_SIZES = ["small", "medium", "large"] as const;

export type NoteColor = (typeof NOTE_COLORS)[number];
export type BoardSize = (typeof BOARD_SIZES)[number];

const noteLabelsSchema = z
  .array(z.string().trim().min(1).max(LIMITS.labelLength))
  .max(LIMITS.noteLabels)
  .refine((labels) => new Set(labels.map((label) => label.toLowerCase())).size === labels.length, "Labels must be unique");

export type Member = { userId: string; displayName: string; avatarColor: string; role: "owner" | "member" };

export type Space = {
  id: string;
  name: string;
  kind: "private" | "shared";
  view: "list" | "board";
  ownerId: string;
  role: "owner" | "member";
  members: Member[];
  openTasks: number;
  updatedAt: string;
};

export type Task = {
  id: string;
  noteId: string;
  spaceId: string;
  text: string;
  position: number;
  done: boolean;
  assigneeId: string | null;
  dueDate: string | null;
  version: number;
};

export type Note = {
  id: string;
  spaceId: string;
  title: string;
  body: string;
  color: NoteColor;
  labels: string[];
  pinned: boolean;
  archived: boolean;
  boardX: number | null;
  boardY: number | null;
  boardSize: BoardSize;
  version: number;
  updatedBy: string;
  updatedAt: string;
  createdAt: string;
};

export type Comment = { id: string; noteId: string; authorId: string; body: string; createdAt: string };

export type AppNotification = {
  id: string;
  type: "mention" | "assignment" | "task_done";
  spaceId: string;
  noteId: string;
  actorId: string;
  actorName: string;
  text: string;
  read: boolean;
  createdAt: string;
};

export type SpaceSnapshot = { space: Space; notes: Note[]; tasks: Task[]; comments: Comment[] };

export type MyTask = Task & { noteTitle: string; spaceName: string };

export type Invitation = { id: string; email: string; expiresAt: string; createdAt: string };

export type InvitationPreview = { spaceName: string; inviterName: string; expiresAt: string };

export const spaceNameSchema = z.string().trim().min(1).max(LIMITS.spaceName);
export const createSpaceSchema = z.object({ name: spaceNameSchema });
export const updateSpaceSchema = z.object({ name: spaceNameSchema.optional(), view: z.enum(["list", "board"]).optional() });

export const createNoteSchema = z.object({
  title: z.string().max(LIMITS.noteTitle).default(""),
  body: z.string().max(LIMITS.noteBody).default(""),
  color: z.enum(NOTE_COLORS).default("yellow"),
  labels: noteLabelsSchema.default([])
});

export const updateNoteSchema = z.object({
  baseVersion: z.number().int().positive(),
  title: z.string().max(LIMITS.noteTitle).optional(),
  body: z.string().max(LIMITS.noteBody).optional(),
  color: z.enum(NOTE_COLORS).optional(),
  labels: noteLabelsSchema.optional(),
  pinned: z.boolean().optional(),
  archived: z.boolean().optional(),
  boardX: z.number().finite().min(-10_000).max(10_000).optional(),
  boardY: z.number().finite().min(-10_000).max(10_000).optional(),
  boardSize: z.enum(BOARD_SIZES).optional()
});

export const createTaskSchema = z.object({
  text: z.string().trim().min(1).max(LIMITS.taskText),
  assigneeId: z.string().nullable().optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()
});

export const updateTaskSchema = z.object({
  text: z.string().trim().min(1).max(LIMITS.taskText).optional(),
  done: z.boolean().optional(),
  assigneeId: z.string().nullable().optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()
});

export const createCommentSchema = z.object({ body: z.string().trim().min(1).max(LIMITS.comment) });
export const inviteSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254) });
export const markReadSchema = z.object({ ids: z.array(z.string()).max(200).optional() });

/** Events broadcast by the space room after a successful write. */
export type RoomEvent =
  | { type: "changed"; scope: "notes" | "tasks" | "comments" | "space" | "members"; noteId?: string; by: string }
  | { type: "member.removed"; userId: string }
  | { type: "space.deleted" }
  | { type: "notification"; userId: string };

export type ServerMessage =
  | RoomEvent
  | { type: "presence"; users: { userId: string; noteId: string | null }[] }
  | { type: "locks"; locks: { noteId: string; userId: string }[] };

export type ClientMessage =
  | { type: "presence"; noteId: string | null }
  | { type: "lock.acquire"; noteId: string }
  | { type: "lock.release"; noteId: string }
  | { type: "ping" };

export const clientMessageSchema = z.union([
  z.object({ type: z.literal("presence"), noteId: z.string().max(40).nullable() }),
  z.object({ type: z.literal("lock.acquire"), noteId: z.string().max(40) }),
  z.object({ type: z.literal("lock.release"), noteId: z.string().max(40) }),
  z.object({ type: z.literal("ping") })
]);
