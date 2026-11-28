import { useState } from 'react';
import { Check, Copy, KeyRound, MailCheck, MailWarning, Shuffle } from 'lucide-react';
import { repository } from '../lib/backend';
import { generateTemporaryPassword, lastAccessLabel, temporaryPasswordMessage, validTemporaryPassword } from '../lib/account-access';
import type { AccountInfo } from '../types';
import { FormError } from './ui';

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Login details of one account inside the admin "Editar acesso" modal:
 * the e-mail used to sign in, e-mail confirmation and a temporary password.
 */
export default function AccountAccessPanel({
  name,
  account,
  isSelf,
  onChanged,
}: {
  name: string;
  account: AccountInfo;
  isSelf: boolean;
  onChanged(next: AccountInfo): void;
}) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'confirm' | 'password' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState<'email' | 'message' | null>(null);

  async function copyAndFlag(text: string, what: 'email' | 'message') {
    if (await copy(text)) {
      setCopied(what);
      window.setTimeout(() => setCopied(current => (current === what ? null : current)), 2500);
    }
  }

  async function confirmEmail() {
    setBusy('confirm');
    setError(null);
    setNotice(null);
    try {
      await repository.confirmAccountEmail(account.id);
      onChanged({ ...account, emailConfirmed: true });
      setNotice('E-mail confirmado. A pessoa já pode entrar com a senha que criou no cadastro.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível confirmar o e-mail.');
    } finally {
      setBusy(null);
    }
  }

  async function savePassword() {
    const invalid = validTemporaryPassword(password);
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy('password');
    setError(null);
    setNotice(null);
    try {
      await repository.setTemporaryPassword(account.id, password);
      onChanged({ ...account, emailConfirmed: true, mustChangePassword: true });
      setMessage(temporaryPasswordMessage(name, account.email, password, window.location.origin));
      setPassword('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível definir a senha temporária.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="admin-access" aria-label="Acesso ao app">
      <h3>Acesso ao app</h3>
      <div className="admin-access-email">
        <div>
          <small className="muted">E-mail de login</small>
          <strong>{account.email || 'Sem e-mail'}</strong>
        </div>
        {account.email && (
          <button
            type="button"
            className="icon-button"
            aria-label={`Copiar e-mail de ${name}`}
            onClick={() => void copyAndFlag(account.email, 'email')}
          >
            {copied === 'email' ? <Check size={16} /> : <Copy size={16} />}
          </button>
        )}
      </div>
      <ul className="admin-access-facts">
        <li className={account.emailConfirmed ? 'admin-access-ok' : 'admin-access-warn'}>
          {account.emailConfirmed ? <MailCheck size={15} /> : <MailWarning size={15} />}
          {account.emailConfirmed ? 'E-mail confirmado' : 'E-mail ainda não confirmado: a pessoa não consegue entrar'}
        </li>
        <li>Último acesso: {lastAccessLabel(account.lastSignInAt)}</li>
        {account.mustChangePassword && <li className="admin-access-warn">Com senha temporária: vai criar a própria senha ao entrar</li>}
      </ul>
      {!account.emailConfirmed && (
        <button type="button" className="button button-secondary" disabled={!!busy} onClick={() => void confirmEmail()}>
          <MailCheck size={16} /> {busy === 'confirm' ? 'Confirmando…' : 'Confirmar e-mail agora'}
        </button>
      )}
      {isSelf ? (
        <p className="muted admin-access-note">Para trocar a sua própria senha, use Meu perfil › Ajustes.</p>
      ) : (
        <div className="admin-access-password">
          <label className="field" htmlFor="admin-temp-password">
            Senha temporária
          </label>
          <div className="admin-access-password-row">
            <input
              id="admin-temp-password"
              type="text"
              autoComplete="off"
              spellCheck={false}
              maxLength={72}
              placeholder="Mínimo de 8 caracteres"
              value={password}
              disabled={!!busy}
              onChange={event => setPassword(event.target.value)}
            />
            <button
              type="button"
              className="icon-button"
              aria-label="Gerar senha"
              title="Gerar senha"
              disabled={!!busy}
              onClick={() => setPassword(generateTemporaryPassword())}
            >
              <Shuffle size={16} />
            </button>
          </div>
          <small className="muted">
            A pessoa entra com esta senha e o app pede para ela criar uma nova. Quem estiver conectado com a senha antiga sai do app.
          </small>
          <button type="button" className="button button-secondary" disabled={!!busy || !password} onClick={() => void savePassword()}>
            <KeyRound size={16} /> {busy === 'password' ? 'Salvando…' : 'Definir senha temporária'}
          </button>
        </div>
      )}
      <FormError error={error} />
      {notice && <p className="success-message">{notice}</p>}
      {message && (
        <div className="admin-access-message">
          <p className="success-message">Senha temporária definida. Envie esta mensagem para a pessoa:</p>
          <pre>{message}</pre>
          <button type="button" className="button button-primary" onClick={() => void copyAndFlag(message, 'message')}>
            {copied === 'message' ? <Check size={16} /> : <Copy size={16} />} {copied === 'message' ? 'Copiada' : 'Copiar mensagem'}
          </button>
        </div>
      )}
    </section>
  );
}
