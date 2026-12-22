import type { Member } from "../shared/types";
import { initials } from "./util";

export type ToastAction = { label: string; onClick: () => void };

export function Avatar({ member, online, size = 28 }: { member: Member; online?: boolean; size?: number }) {
  return (
    <span
      className={`avatar${online ? " online" : ""}`}
      style={{ background: member.avatarColor, width: size, height: size, fontSize: size * 0.45 }}
      title={`${member.displayName}${online ? " (online)" : ""}`}
    >
      {initials(member.displayName)}
    </span>
  );
}

export function Toast({ message, action, onAction }: { message: string | null; action?: ToastAction | null; onAction?: () => void }) {
  return message ? (
    <div className="toast" role="status">
      {message}
      {action && (
        <button className="toast-action" onClick={onAction}>
          {action.label}
        </button>
      )}
    </div>
  ) : null;
}
