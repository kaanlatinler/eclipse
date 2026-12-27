import { Component, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  /** What to show instead. `retry` draws the part again. */
  fallback: (retry: () => void) => ReactNode;
  /** Another value is another chance, such as when the person goes somewhere else. */
  resetKey?: unknown;
  children: ReactNode;
}

/** Keeps a mistake in one part of the interface from taking everything with it. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidUpdate(before: ErrorBoundaryProps): void {
    if (this.state.failed && before.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  // React itself writes the error to the console.
  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return this.props.fallback(() => {
      this.setState({ failed: false });
    });
  }
}
