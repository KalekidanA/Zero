// Error boundary (PLAN.md 9, Phase 6). Nothing is reported anywhere — Zero has no telemetry.
// Saved data is untouched: the store keeps saving independently of what React renders.
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props { children: ReactNode; label: string; onReset?: () => void }
interface State { error: Error | null }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`Zero: ${this.props.label} crashed`, error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div role="alert" className="m-4 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900">
        <p className="font-semibold">Something went wrong in {this.props.label}.</p>
        <p className="mt-1">Your saved data is safe. Try again, or reload Zero. If it keeps happening, note what you tapped in BUGS.md.</p>
        <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words rounded bg-white/70 p-2 text-xs">{error.message}</pre>
        <div className="mt-3 flex gap-2">
          <button className="rounded-md bg-red-700 px-3 py-2 font-medium text-white" onClick={() => { this.setState({ error: null }); this.props.onReset?.(); }}>Try again</button>
          <button className="rounded-md border border-red-300 bg-white px-3 py-2 font-medium" onClick={() => location.reload()}>Reload</button>
        </div>
      </div>
    );
  }
}
