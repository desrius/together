import { useEffect, useState } from "react";
import { LIMITS, type Invitation, type Space } from "../shared/types";
import { api } from "./api";
import { Avatar } from "./ui";

type Props = {
  spaces: Space[];
  currentId: string | null;
  meId: string;
  onSelect: (spaceId: string) => void;
  onChanged: () => Promise<void>;
  notify: (message: string) => void;
};

export function SpacesView({ spaces, currentId, meId, onSelect, onChanged, notify }: Props) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const current = spaces.find((space) => space.id === currentId);
  const isOwner = current?.role === "owner" && current.kind === "shared";

  async function guarded(action: () => Promise<unknown>, failure: string) {
    try {
      await action();
      await onChanged();
    } catch (error) {
      notify(error instanceof Error ? error.message : failure);
    }
  }

  async function loadInvitations() {
    if (!current || !isOwner) return setInvitations([]);
    try {
      setInvitations(await api<Invitation[]>("GET", `/api/spaces/${current.id}/invitations`));
    } catch {
      setInvitations([]);
    }
  }

  useEffect(() => {
    setLink(null);
    void loadInvitations();
  }, [currentId, isOwner]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    await guarded(async () => {
      const space = await api<Space>("POST", "/api/spaces", { name });
      setName("");
      onSelect(space.id);
    }, "Space konnte nicht erstellt werden");
  }

  async function invite(event: React.FormEvent) {
    event.preventDefault();
    if (!current) return;
    try {
      const result = await api<{ link: string }>("POST", `/api/spaces/${current.id}/invitations`, { email });
      setEmail("");
      setLink(result.link);
      await loadInvitations();
      if (navigator.share) void navigator.share({ title: `Einladung zu ${current.name}`, url: result.link }).catch(() => undefined);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Einladung fehlgeschlagen");
    }
  }

  return (
    <div className="view">
      <header className="view-header">
        <h1>Spaces</h1>
      </header>
      <ul className="note-list">
        {spaces.map((space) => (
          <li key={space.id}>
            <button className={`note-row${space.id === currentId ? " selected" : ""}`} onClick={() => onSelect(space.id)}>
              <strong>{space.name}</strong>
              <span className="muted small">
                {space.kind === "private" ? "Privat" : `${space.members.length} Mitglieder`}
                {space.openTasks > 0 && ` · ${space.openTasks} offene Aufgaben für dich`}
              </span>
            </button>
          </li>
        ))}
      </ul>

      <form className="inline-form" onSubmit={create}>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Neuer geteilter Space" maxLength={LIMITS.spaceName} />
        <button className="primary" type="submit">
          Erstellen
        </button>
      </form>

      {current && (
        <section className="panel">
          <h2>{current.name}</h2>
          {isOwner && (
            <form
              className="inline-form"
              onSubmit={(event) => {
                event.preventDefault();
                const next = prompt("Neuer Name", current.name)?.trim();
                if (next) void guarded(() => api("PATCH", `/api/spaces/${current.id}`, { name: next }), "Umbenennen fehlgeschlagen");
              }}
            >
              <button type="submit">Umbenennen</button>
            </form>
          )}
          <h3>Mitglieder</h3>
          <ul className="member-list">
            {current.members.map((member) => (
              <li key={member.userId}>
                <Avatar member={member} />
                <span>
                  {member.displayName}
                  {member.role === "owner" && <small className="muted"> · Besitzer</small>}
                </span>
                {member.role !== "owner" && (isOwner || member.userId === meId) && (
                  <button
                    className="ghost danger"
                    onClick={() => {
                      if (confirm(member.userId === meId ? "Space verlassen?" : `${member.displayName} entfernen?`)) {
                        void guarded(() => api("DELETE", `/api/spaces/${current.id}/members/${member.userId}`), "Entfernen fehlgeschlagen");
                      }
                    }}
                  >
                    {member.userId === meId ? "Verlassen" : "Entfernen"}
                  </button>
                )}
              </li>
            ))}
          </ul>

          {isOwner && (
            <>
              <h3>Einladen</h3>
              <p className="muted small">
                Bis zu {LIMITS.membersPerSpace - 1} Personen. Der Link ist {LIMITS.invitationDays} Tage gültig und wird nur hier angezeigt.
              </p>
              <form className="inline-form" onSubmit={invite}>
                <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="E-Mail-Adresse" />
                <button className="primary" type="submit">
                  Link erstellen
                </button>
              </form>
              {link && (
                <div className="banner">
                  <input readOnly value={link} onFocus={(event) => event.currentTarget.select()} aria-label="Einladungslink" />
                  <button onClick={() => void navigator.clipboard?.writeText(link).then(() => notify("Link kopiert"))}>Kopieren</button>
                </div>
              )}
              <ul className="member-list">
                {invitations.map((invitation) => (
                  <li key={invitation.id}>
                    <span>{invitation.email}</span>
                    <small className="muted">ausstehend</small>
                    <button
                      className="ghost danger"
                      onClick={() => void guarded(() => api("DELETE", `/api/invitations/${invitation.id}`).then(loadInvitations), "Widerrufen fehlgeschlagen")}
                    >
                      Widerrufen
                    </button>
                  </li>
                ))}
              </ul>
              <div className="sheet-actions">
                <button
                  className="danger"
                  onClick={() => {
                    if (confirm(`„${current.name}“ mit allen Notizen löschen?`)) {
                      void guarded(() => api("DELETE", `/api/spaces/${current.id}`), "Löschen fehlgeschlagen");
                    }
                  }}
                >
                  Space löschen
                </button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
