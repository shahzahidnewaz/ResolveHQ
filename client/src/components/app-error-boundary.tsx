import { Component, type ReactNode } from 'react';
import { ErrorScreen } from './error-screen.tsx';
import { Button } from './ui/button.tsx';

/** Last resort for errors thrown outside the router, which would otherwise leave a blank page. */
export class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <ErrorScreen
        title="Something went wrong"
        message="ResolveHQ hit an unexpected problem. Reloading usually fixes it."
        details={this.state.error.stack}
      >
        <Button onClick={() => window.location.reload()}>Reload page</Button>
      </ErrorScreen>
    );
  }
}
