import { useState, type FormEvent } from 'react';
import { ArrowRight, ShieldCheck, CalendarDays, Guitar, LoaderCircle } from 'lucide-react';
import { useMinistry } from '../context/MinistryContext';
import { authError, supabase } from '../lib/backend';
import { FormError } from '../components/ui';
import Brand from '../components/Brand';

export default function LoginPage() {
  const { error: contextError } = useMinistry();
  const [tab, setTab] = useState<'login' | 'signup' | 'reset'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (tab === 'signup') {
        const { error: failure } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { name: name.trim() }, emailRedirectTo: window.location.origin },
        });
        if (failure) throw failure;
        setMessage('Cadastro enviado. Confirme seu e-mail e aguarde a aprovação de um administrador.');
      } else if (tab === 'reset') {
        const { error: failure } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/redefinir-senha`,
        });
        if (failure) throw failure;
        setMessage('Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.');
      } else {
        const { error: failure } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (failure) throw failure;
      }
    } catch (e) {
      setError(authError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-page">
      <section className="login-story">
        <a href="/" className="brand">
          <Brand />
        </a>
        <div className="login-story-main">
          <span className="label-pill">JUNTOS, EM UM SÓ PROPÓSITO</span>
          <h1>
            Uma chama.
            <br />
            Muitas vozes.
          </h1>
          <p>Prepare o repertório, reúna a equipe e tenha tudo à mão para o próximo culto.</p>
          <div className="login-features">
            <span>
              <CalendarDays size={21} />
              Cultos e escalas
            </span>
            <span>
              <Guitar size={21} />
              Letras, cifras e tons
            </span>
            <span>
              <ShieldCheck size={21} />
              Acesso para sua equipe
            </span>
          </div>
        </div>
        <p className="login-footer">Um lugar para preparar o que fazemos juntos.</p>
      </section>
      <section className="login-form-panel">
        <div className="login-form-inner">
          <span className="eyebrow">BEM-VINDO AO CANDEIA</span>
          <h2>{tab === 'signup' ? 'Faça parte da equipe' : tab === 'reset' ? 'Recupere seu acesso' : 'Entre no ministério'}</h2>
          {!supabase && <p className="muted">O ministério estará disponível quando a conexão for configurada.</p>}
          {supabase && (
            <>
              <div className="segmented">
                <button
                  className={tab === 'login' ? 'active' : ''}
                  onClick={() => {
                    setTab('login');
                    setError('');
                    setMessage('');
                  }}
                >
                  Entrar
                </button>
                <button
                  className={tab === 'signup' ? 'active' : ''}
                  onClick={() => {
                    setTab('signup');
                    setError('');
                    setMessage('');
                  }}
                >
                  Criar conta
                </button>
              </div>
              {tab === 'signup' && <p className="login-approval-note">Após confirmar seu e-mail, aguarde a aprovação do administrador.</p>}
              <form onSubmit={submit} className="login-form">
                {tab === 'signup' && (
                  <label className="field">
                    Seu nome
                    <input required maxLength={100} value={name} onChange={e => setName(e.target.value)} autoComplete="name" />
                  </label>
                )}
                <label className="field">
                  E-mail
                  <input required type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" />
                </label>
                {tab !== 'reset' && (
                  <label className="field">
                    Senha
                    <input
                      required
                      type="password"
                      minLength={8}
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
                    />
                  </label>
                )}
                <FormError error={error || contextError} />
                {message && (
                  <p className="success-message" role="status">
                    {message}
                  </p>
                )}
                <button disabled={busy} className="button button-primary" type="submit">
                  {busy ? <LoaderCircle size={18} className="spin" /> : <ArrowRight size={18} />}
                  {tab === 'signup' ? 'Criar minha conta' : tab === 'reset' ? 'Enviar link de recuperação' : 'Entrar no ministério'}
                </button>
                {tab === 'login' && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      setTab('reset');
                      setError('');
                      setMessage('');
                    }}
                  >
                    Esqueci minha senha
                  </button>
                )}
              </form>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
