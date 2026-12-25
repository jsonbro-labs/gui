import { Component, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "../ds/Button";
import { Empty } from "../ds/Empty";

/** Keeps a part that breaks from taking the window with it. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <Empty Icon={TriangleAlert} title="This part of the window failed" actions={<Button onClick={() => this.setState({ error: null })}>Try again</Button>}>
        {error.message}
      </Empty>
    );
  }
}
