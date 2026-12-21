import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Catches unexpected renderer errors so the user gets a recovery screen instead of a blank white window. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[renderer] uncaught render error", error, info.componentStack);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex h-full w-full items-center justify-center bg-bg px-6 text-ink" data-testid="error-boundary">
        <div className="card w-full max-w-[460px] p-6" style={{ boxShadow: "var(--shadow-lg)" }}>
          <div className="text-[16px] font-semibold">Something went wrong in the UI</div>
          <div className="mt-2 text-[12.5px] leading-[1.55] text-dim">
            The interface hit an unexpected error. Your workspace files and database are safe.
          </div>
          <pre className="selectable mono mt-3 max-h-[140px] overflow-auto rounded border border-line bg-surface-2 px-3 py-2 text-[11px] text-err">
            {this.state.error.message || String(this.state.error)}
          </pre>
          <div className="mt-5 flex items-center justify-end gap-2">
            <button type="button" className="btn btn-sm" onClick={() => this.setState({ error: null })}>
              Try to recover
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => window.location.reload()}>
              Reload window
            </button>
          </div>
        </div>
      </div>
    );
  }
}
