import { Component, useState, type ReactNode } from 'react';
import { useMinistry } from '../context/MinistryContext';

function AppRecovery({ inside, details }: { inside?: boolean; details: string }) {
  const { busy } = useMinistry();
  const [copied, setCopied] = useState(false);
  const content = (
    <section className="card" role="alert" aria-busy={busy || undefined}>
      <h1>Não foi possível abrir esta tela</h1>
      <p>
        Se houver uma nova versão, o Candeia atualizará automaticamente quando as operações em andamento terminarem. Seus rascunhos
        continuam nesta aba.
      </p>
      <div className="form-actions">
        <button className="button button-primary" disabled={busy} onClick={() => window.location.reload()}>
          {busy ? 'Aguardando a operação terminar…' : 'Reabrir o Candeia'}
        </button>
        {/* A full load, so a screen that keeps failing is really left behind. */}
        <button className="button button-secondary" disabled={busy} onClick={() => window.location.assign('/')}>
          Voltar ao Início
        </button>
        <button
          className="button button-ghost"
          onClick={() =>
            void navigator.clipboard
              ?.writeText(details)
              .then(() => setCopied(true))
              .catch(() => undefined)
          }
        >
          {copied ? 'Detalhes copiados' : 'Copiar detalhes do erro'}
        </button>
      </div>
    </section>
  );
  return inside ? content : <main className="standalone-page">{content}</main>;
}

/**
 * A stale lazy chunk must not unmount Auth, pending saves or the updater. With `screen`
 * (the current address) it wraps each screen: the menu stays usable, and going elsewhere clears the error.
 */
export default class AppErrorBoundary extends Component<{ children: ReactNode; screen?: string }, { details: string | null }> {
  state: { details: string | null } = { details: null };
  static getDerivedStateFromError(cause: unknown) {
    const text = cause instanceof Error ? `${cause.name}: ${cause.message}\n${cause.stack || ''}` : String(cause);
    return { details: `${window.location.pathname}\n${text}`.slice(0, 2000) };
  }
  componentDidUpdate(previous: { screen?: string }) {
    if (this.state.details !== null && previous.screen !== this.props.screen) this.setState({ details: null });
  }
  render() {
    return this.state.details !== null ? (
      <AppRecovery inside={this.props.screen !== undefined} details={this.state.details} />
    ) : (
      this.props.children
    );
  }
}
