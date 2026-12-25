import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/** What a place is for while there is nothing in it, and what to do about that. */
export function Empty({ Icon, title, children, actions }: { Icon: LucideIcon; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="empty">
      <Icon size={26} aria-hidden />
      <strong>{title}</strong>
      {children && <span>{children}</span>}
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}
