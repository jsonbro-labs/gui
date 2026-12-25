import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

type Rest = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "title">;

/** A button with words on it. */
export function Button({
  look = "plain",
  small,
  Icon,
  keys,
  children,
  tip,
  ...rest
}: Rest & { look?: "plain" | "primary" | "ghost" | "danger"; small?: boolean; Icon?: LucideIcon; keys?: string; children: ReactNode; tip?: string }) {
  return (
    <button type="button" className={`btn ${look}${small ? " sm" : ""}`} title={tip} {...rest}>
      {Icon && <Icon size={small ? 13 : 14} aria-hidden />}
      <span className="btn-text">{children}</span>
      {keys && <kbd aria-hidden>{keys}</kbd>}
    </button>
  );
}

/** A button with only a picture on it. Its name is the tooltip too. */
export function IconButton({
  Icon,
  name,
  keys,
  on,
  size = 16,
  danger,
  ...rest
}: Rest & { Icon: LucideIcon; name: string; keys?: string; on?: boolean; size?: number; danger?: boolean }) {
  return (
    <button
      type="button"
      className={`icon-btn${on ? " on" : ""}${danger ? " danger" : ""}`}
      title={keys ? `${name} (${keys})` : name}
      aria-label={name}
      aria-pressed={on}
      {...rest}
    >
      <Icon size={size} aria-hidden />
    </button>
  );
}
