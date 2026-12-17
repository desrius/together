import { useEffect, useState } from "react";
import type { MyTask } from "../shared/types";
import { api } from "./api";
import { addDays, formatDue, todayIso } from "./util";

type Props = { onOpen: (spaceId: string, noteId: string) => void; refreshKey: number; notify: (message: string) => void };

const SECTIONS = ["Überfällig", "Heute", "Diese Woche", "Später", "Ohne Datum"] as const;

function section(task: MyTask): (typeof SECTIONS)[number] {
  if (!task.dueDate) return "Ohne Datum";
  const today = todayIso();
  if (task.dueDate < today) return "Überfällig";
  if (task.dueDate === today) return "Heute";
  return task.dueDate <= addDays(today, 7) ? "Diese Woche" : "Später";
}

export function TasksView({ onOpen, refreshKey, notify }: Props) {
  const [tasks, setTasks] = useState<MyTask[] | null>(null);

  async function load() {
    try {
      setTasks(await api<MyTask[]>("GET", "/api/tasks/mine"));
    } catch (error) {
      notify(error instanceof Error ? error.message : "Aufgaben konnten nicht geladen werden");
    }
  }

  useEffect(() => {
    void load();
  }, [refreshKey]);

  async function complete(task: MyTask) {
    setTasks((current) => current?.filter((item) => item.id !== task.id) ?? null);
    try {
      await api("PATCH", `/api/tasks/${task.id}`, { done: true });
    } catch (error) {
      notify(error instanceof Error ? error.message : "Aufgabe konnte nicht abgeschlossen werden");
      await load();
    }
  }

  return (
    <div className="view">
      <header className="view-header">
        <h1>Meine Aufgaben</h1>
      </header>
      {tasks === null && <p className="muted">Lädt…</p>}
      {tasks?.length === 0 && <p className="empty">Alles erledigt. Dir ist nichts zugewiesen.</p>}
      {SECTIONS.map((name) => {
        const items = tasks?.filter((task) => section(task) === name) ?? [];
        if (!items.length) return null;
        return (
          <section key={name}>
            <h3 className={name === "Überfällig" ? "danger-text" : ""}>{name}</h3>
            <ul className="task-list">
              {items.map((task) => (
                <li key={task.id}>
                  <input type="checkbox" aria-label={`${task.text} erledigen`} onChange={() => void complete(task)} />
                  <button className="task-main plain" onClick={() => onOpen(task.spaceId, task.noteId)}>
                    <span>{task.text}</span>
                    <small className="muted">
                      {task.spaceName} · {task.noteTitle || "Ohne Titel"}
                      {task.dueDate && ` · ${formatDue(task.dueDate)}`}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
