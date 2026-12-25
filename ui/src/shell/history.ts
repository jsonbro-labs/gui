/** What was open before, read again whenever it changes. */
import { useEffect } from "react";
import { create } from "zustand";
import type { HistoryReply } from "../protocol";
import { message, read, toast, useStore } from "../store";

const useLists = create<{ history: HistoryReply | null; rev: number }>(() => ({ history: null, rev: -1 }));

export function useHistory() {
  const rev = useStore((s) => s.state?.history ?? -1);
  const { history } = useLists();
  useEffect(() => {
    if (rev < 0 || useLists.getState().rev === rev) return;
    useLists.setState({ rev });
    read<HistoryReply>({ command: "history" }).then(
      (history) => useLists.setState({ history }),
      (error) => toast(message(error), true),
    );
  }, [rev]);
  return { history };
}
