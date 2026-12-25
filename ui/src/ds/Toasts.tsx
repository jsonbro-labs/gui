import { CircleAlert, CircleCheck, X } from "lucide-react";
import { IconButton } from "./Button";

/** Short messages about what was done. Failures stay until they are closed. */
export function Toasts({ list, onClose }: { list: { id: number; text: string; error: boolean }[]; onClose: (id: number) => void }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map(({ id, text, error }) => (
        <div key={id} className={`toast ${error ? "error" : ""}`}>
          {error ? <CircleAlert size={16} aria-hidden /> : <CircleCheck size={16} aria-hidden />}
          <div className="text">{text}</div>
          <IconButton Icon={X} name="Close this message" size={13} onClick={() => onClose(id)} />
        </div>
      ))}
    </div>
  );
}
