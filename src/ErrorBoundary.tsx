import { Component, type ReactNode } from 'react'

/** Shows the error instead of a blank screen if anything crashes while rendering. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="center">
        <div className="card narrow stack">
          <h2>Something went wrong</h2>
          <div className="error small">{this.state.error.message}</div>
          <button className="primary" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </div>
    )
  }
}
