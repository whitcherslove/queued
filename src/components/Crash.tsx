import { Component, type ErrorInfo, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { APP_VERSION } from '../lib/changelog';

/** If a screen breaks, show what broke (instead of a blank screen) and send it to us, so we can fix it. */
export default class Crash extends Component<{ children: ReactNode }, { error: Error | null; where: string }> {
  state = { error: null as Error | null, where: '' };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    const where = (info.componentStack ?? '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 8).join(' ← ');
    this.setState({ where });
    try {
      void supabase.from('client_errors').insert({
        message: String(error?.message ?? error).slice(0, 1000), stack: String(error?.stack ?? '').slice(0, 4000), component: where.slice(0, 2000),
        screen: localStorage.getItem('queued.lastSection') ?? null, version: APP_VERSION, agent: navigator.userAgent.slice(0, 300)
      }).then(() => undefined, () => undefined);
    } catch { /* never mind */ }
  }
  render() {
    const e = this.state.error;
    if (!e) return this.props.children;
    const details = `${e.message}\n${this.state.where}\n${(e.stack ?? '').split('\n').slice(0, 6).join('\n')}`;
    return (
      <main className="center-screen crash">
        <strong className="crash-title">This screen broke</strong>
        <p className="muted small">We’ve been told about it. Meanwhile, go back to Home — everything you’ve saved is safe.</p>
        <pre className="crash-text">{e.message}</pre>
        <div className="crash-row">
          <button className="btn primary" onClick={() => location.replace('/?open=home')}>Back to Home</button>
          <button className="btn" onClick={() => { void navigator.clipboard?.writeText(details); }}>Copy details</button>
        </div>
      </main>
    );
  }
}
