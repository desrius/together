import { useEffect, useState } from "react";
import type { InvitationPreview } from "../shared/types";
import { api } from "./api";

export function JoinView({ token, onJoined }: { token: string; onJoined: (spaceId: string) => void }) {
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<InvitationPreview>("GET", `/api/invitations/${encodeURIComponent(token)}`)
      .then(setPreview)
      .catch((caught) => setError(caught instanceof Error ? caught.message : "Einladung ungültig"));
  }, [token]);

  async function accept() {
    setBusy(true);
    try {
      const { spaceId } = await api<{ spaceId: string }>("POST", `/api/invitations/${encodeURIComponent(token)}/accept`);
      onJoined(spaceId);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Beitritt fehlgeschlagen");
      setBusy(false);
    }
  }

  return (
    <div className="view join">
      {error && <p className="banner">{error}</p>}
      {!error && !preview && <p className="muted">Einladung wird geprüft…</p>}
      {preview && (
        <>
          <h1>Einladung zu „{preview.spaceName}“</h1>
          <p>{preview.inviterName} lädt dich ein, gemeinsam Notizen und Aufgaben zu teilen.</p>
          <button className="primary" disabled={busy} onClick={() => void accept()}>
            Beitreten
          </button>
        </>
      )}
      <p>
        <a href="/">Zur App</a>
      </p>
    </div>
  );
}
