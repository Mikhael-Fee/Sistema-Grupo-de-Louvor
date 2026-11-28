import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound } from 'lucide-react';
import { repository } from '../lib/backend';
import { FormError } from './ui';
import './presence.css';

/** New password + confirmation. Used in Meu perfil and on the forced change after a temporary password. */
export function ChangePasswordForm({
  submitLabel = 'Salvar nova senha',
  onDone,
}: {
  submitLabel?: string;
  onDone(): void | Promise<void>;
}) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (password.length < 8) return setError('Use pelo menos 8 caracteres.');
    if (password !== confirmation) return setError('As senhas precisam ser iguais.');
    setBusy(true);
    setError(null);
    try {
      await repository.changeMyPassword(password);
      setPassword('');
      setConfirmation('');
      await onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível trocar a senha.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="password-form" onSubmit={submit}>
      <label className="field">
        Nova senha
        <input
          type="password"
          required
          minLength={8}
          maxLength={72}
          autoComplete="new-password"
          value={password}
          disabled={busy}
          onChange={event => setPassword(event.target.value)}
        />
      </label>
      <label className="field">
        Confirmar nova senha
        <input
          type="password"
          required
          minLength={8}
          maxLength={72}
          autoComplete="new-password"
          value={confirmation}
          disabled={busy}
          onChange={event => setConfirmation(event.target.value)}
        />
      </label>
      <FormError error={error} />
      <button className="button button-primary" disabled={busy}>
        <KeyRound size={16} /> {busy ? 'Salvando…' : submitLabel}
      </button>
    </form>
  );
}

/** Meu perfil › Ajustes: which e-mail this account signs in with, and changing the password. */
export default function PasswordCard() {
  const [email, setEmail] = useState('');
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    void repository
      .currentEmail()
      .then(setEmail)
      .catch(() => {});
  }, []);
  return (
    <section className="card unavailability-card password-card" aria-labelledby="password-title">
      <h2 id="password-title">
        <KeyRound size={19} /> Login e senha
      </h2>
      <p className="muted">
        Você entra no Candeia com o e-mail <strong className="password-email">{email || '…'}</strong>
      </p>
      {done && <p className="success-message">Senha trocada. Use a nova senha no próximo login.</p>}
      {open ? (
        <ChangePasswordForm
          onDone={() => {
            setOpen(false);
            setDone(true);
          }}
        />
      ) : (
        <button
          type="button"
          className="button button-secondary"
          onClick={() => {
            setDone(false);
            setOpen(true);
          }}
        >
          Trocar senha
        </button>
      )}
    </section>
  );
}
