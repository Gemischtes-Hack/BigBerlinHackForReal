import { Component, Fragment, type ReactNode } from 'react';

interface State {
  failed: boolean;
  attempt: number;
}

/**
 * The last line before a blank page: an error a view does not catch itself (a map, a lazy
 * chunk that did not arrive) leaves the shell and its navigation standing with a way back.
 */
export class RouteBoundary extends Component<{ children: ReactNode; resetKey: string }, State> {
  override state: State = { failed: false, attempt: 0 };
  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }
  override componentDidCatch(error: Error) {
    console.error('[view] stopped:', error);
  }
  // another view starts without the last one's error
  override componentDidUpdate(previous: { resetKey: string }) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState(({ attempt }) => ({ failed: false, attempt: attempt + 1 }));
  }
  override render() {
    if (!this.state.failed) return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
    return (
      <div className="route-error" role="alert" data-testid="route-error">
        <p>
          <strong>This view stopped.</strong> Saved tours and the downloaded model are still on this device.
        </p>
        <div className="route-error-actions">
          <button type="button" className="button" onClick={() => this.setState(({ attempt }) => ({ failed: false, attempt: attempt + 1 }))}>
            Reload view
          </button>
          <button type="button" className="segment" onClick={() => window.location.reload()}>
            Reload page
          </button>
        </div>
      </div>
    );
  }
}
