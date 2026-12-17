import type { Member } from "../shared/types";
import { initials } from "./util";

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

export function Toast({ message }: { message: string | null }) {
  return message ? (
    <div className="toast" role="status">
      {message}
    </div>
  ) : null;
}
