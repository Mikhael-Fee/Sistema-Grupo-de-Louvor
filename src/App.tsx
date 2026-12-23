import { lazy, Suspense, useEffect, useState } from 'react';
import { NavLink, Navigate, Outlet, Route, Routes, Link, useLocation } from 'react-router-dom';
import {
  CalendarDays,
  Guitar,
  House,
  LogOut,
  Menu,
  Music2,
  Settings2,
  Tags,
  Users,
  X,
  WifiOff,
  LoaderCircle,
  ChartNoAxesCombined,
  UserRound,
  Lightbulb,
  KeyRound,
} from 'lucide-react';
import { useMinistry } from './context/MinistryContext';
import { ROLE_LABELS } from './types';
import LoginPage from './pages/LoginPage';
import PasswordPage from './pages/PasswordPage';
import { ChangePasswordForm } from './components/PasswordCard';
import HomePage from './pages/HomePage';
import { FormError } from './components/ui';
import AppErrorBoundary from './components/AppErrorBoundary';
import { waitingDecision } from './lib/suggestions';
import Brand from './components/Brand';
import ProfileAvatar from './components/ProfileAvatar';
import { getProfilePhoto } from './lib/avatars';
import './sidebar.css';

const SongsPage = lazy(() => import('./pages/SongsPage'));
const SongPage = lazy(() => import('./pages/SongPage'));
const ServicesPage = lazy(() => import('./pages/ServicesPage'));
const ServicePage = lazy(() => import('./pages/ServicePage'));
const PeoplePage = lazy(() => import('./pages/PeoplePage'));
const TagsPage = lazy(() => import('./pages/TagsPage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));
const CifraBrowserPage = lazy(() => import('./pages/CifraBrowserPage'));
const CifraMobileImportPage = lazy(() => import('./pages/CifraMobileImportPage'));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const SuggestionsPage = lazy(() => import('./pages/SuggestionsPage'));
const ServicePrintPage = lazy(() => import('./pages/ServicePrintPage'));

const links = [
  { path: '/', label: 'Início', icon: House },
  { path: '/cultos', label: 'Cultos', icon: CalendarDays },
  { path: '/musicas', label: 'Biblioteca', icon: Music2 },
  { path: '/pessoas', label: 'Equipe', icon: Users },
  { path: '/sugestoes', label: 'Sugestões', icon: Lightbulb },
  { path: '/etiquetas', label: 'Etiquetas', icon: Tags },
  { path: '/graficos', label: 'Gráficos', icon: ChartNoAxesCombined },
];
const extraSections = [
  { path: '/administracao', label: 'Administração' },
  { path: '/perfil', label: 'Meu perfil' },
  { path: '/importar-cifra', label: 'Biblioteca' },
];
/** Name of the current area, shown in the desktop top bar instead of repeating the logo. */
function sectionLabel(pathname: string): string {
  if (pathname === '/') return 'Início';
  return (
    [...links, ...extraSections].find(item => item.path !== '/' && (pathname === item.path || pathname.startsWith(`${item.path}/`)))
      ?.label || ''
  );
}
function savedLabel(iso: string) {
  const date = new Date(iso);
  return `${date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}
function Shell() {
  const { data, profile, signOut, error, offlineSavedAt, weakSignal, canPlan, pendingAccounts } = useMinistry();
  const waiting = canPlan ? waitingDecision(data.suggestions) : 0;
  // Everyone filters by tag in the library; only admins manage the tags themselves.
  const visibleLinks = links.filter(link => link.path !== '/etiquetas' || profile?.role === 'admin');
  const { pathname } = useLocation();
  const section = sectionLabel(pathname);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (!menu) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenu(false);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [menu]);
  const [actionError, setActionError] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  // Connectivity is advisory; shared data requires an online connection.
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  async function logout() {
    try {
      await signOut();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Não foi possível sair.');
    }
  }
  return (
    <div className="app-shell">
      <aside className={`sidebar ${menu ? 'sidebar-open' : ''}`} tabIndex={0} aria-label="Menu do ministério">
        <Link to="/" className="brand" onClick={() => setMenu(false)}>
          <Brand />
        </Link>
        <p className="nav-caption">SEU MINISTÉRIO</p>
        <nav aria-label="Navegação principal">
          {visibleLinks.map(({ path, label, icon: Icon }) => (
            <NavLink
              key={path}
              to={path}
              end={path === '/'}
              onClick={() => setMenu(false)}
              className={({ isActive }) => `nav-item ${isActive ? 'nav-active' : ''}`}
            >
              <Icon size={20} />
              <span>{label}</span>
              {path === '/sugestoes' && waiting > 0 && (
                <span className="nav-count" aria-label={`${waiting} esperando decisão`}>
                  {waiting}
                </span>
              )}
            </NavLink>
          ))}
          {profile?.role === 'admin' && (
            <NavLink
              to="/administracao"
              onClick={() => setMenu(false)}
              className={({ isActive }) => `nav-item ${isActive ? 'nav-active' : ''}`}
            >
              <Settings2 size={20} />
              <span>Administração</span>
              {pendingAccounts > 0 && (
                <span className="nav-count" aria-label={`${pendingAccounts} aguardando aprovação`}>
                  {pendingAccounts}
                </span>
              )}
            </NavLink>
          )}
          <NavLink to="/perfil" onClick={() => setMenu(false)} className={({ isActive }) => `nav-item ${isActive ? 'nav-active' : ''}`}>
            <UserRound size={20} />
            <span>Meu perfil</span>
          </NavLink>
        </nav>
        <div className="sidebar-bottom">
          <div className="ministry-card">
            <span className="ministry-icon">
              <Guitar size={23} />
            </span>
            <strong>Um só propósito.</strong>
            <p>
              Uma equipe. Muitas vozes.
              <br />
              Tudo para a glória de Deus.
            </p>
          </div>
          <button className="nav-item logout-button" onClick={() => void logout()}>
            <LogOut size={19} />
            <span>Sair</span>
          </button>
          <span className="version-label">CANDEIA · MINISTÉRIO DE LOUVOR</span>
        </div>
      </aside>
      {menu && <button className="sidebar-overlay" aria-label="Fechar menu" onClick={() => setMenu(false)} />}
      <div className="app-main">
        <header className="topbar">
          <button
            className="icon-button mobile-menu-button"
            aria-label={menu ? 'Fechar menu' : 'Abrir menu'}
            onClick={() => setMenu(!menu)}
          >
            {menu ? <X size={22} /> : <Menu size={22} />}
          </button>
          <div className="topbar-context">
            <span className="topbar-brand">
              <Brand compact />
            </span>
            {section && <span className="topbar-section">{section}</span>}
          </div>
          <AccountIdentity />
        </header>
        {offlineSavedAt ? (
          <div className="offline-banner" role="status">
            <WifiOff size={16} />
            {weakSignal
              ? `Internet fraca. Mostrando os dados salvos neste aparelho em ${savedLabel(offlineSavedAt)} enquanto o resto carrega.`
              : `Sem conexão. Mostrando os dados salvos neste aparelho em ${savedLabel(offlineSavedAt)}. Para editar, volte a ficar online.`}
          </div>
        ) : (
          !online && (
            <div className="offline-banner" role="status">
              <WifiOff size={16} />
              Sem conexão. Você pode consultar o que já está aberto; alterações precisam de internet.
            </div>
          )
        )}
        <main className="content">
          <FormError error={actionError || error} />
          <AppErrorBoundary screen={pathname}>
            <Outlet />
          </AppErrorBoundary>
        </main>
        <footer className="app-footer">
          Feito para servir, juntos.<span>Candeia</span>
        </footer>
      </div>
      <nav className="bottom-nav" aria-label="Navegação no celular">
        {links.slice(0, 4).map(({ path, label, icon: Icon }) => (
          <NavLink key={path} to={path} end={path === '/'}>
            <Icon size={21} />
            <span>{label === 'Biblioteca' ? 'Músicas' : label}</span>
          </NavLink>
        ))}
        <button
          onClick={() => setMenu(!menu)}
          aria-label={waiting + pendingAccounts ? `Mais opções, ${waiting + pendingAccounts} esperando você` : 'Mais opções'}
        >
          <span className="bottom-nav-icon">
            <Menu size={21} />
            {waiting + pendingAccounts > 0 && (
              <span className="nav-count" aria-hidden="true">
                {waiting + pendingAccounts}
              </span>
            )}
          </span>
          <span>Mais</span>
        </button>
      </nav>
    </div>
  );
}
function Access({ standalone = false }: { standalone?: boolean }) {
  const { profile, loading, error, refresh, signOut } = useMinistry();
  if (loading)
    return (
      <main className="loading-page">
        <LoaderCircle size={30} className="spin" />
        <p>Preparando seu ministério…</p>
      </main>
    );
  if (!profile) return <LoginPage />;
  if (!profile.approved)
    return (
      <main className="standalone-page">
        <section className="card">
          <span className="brand-icon">
            <Music2 size={24} />
          </span>
          <h1>Seu cadastro está em análise</h1>
          <p>Olá, {profile.name}. Um administrador precisa aprovar sua conta antes de liberar os dados do ministério.</p>
          <FormError error={error} />
          <div className="form-actions">
            <button className="button button-primary" onClick={() => void refresh()}>
              Verificar aprovação
            </button>
            <button className="button button-secondary" onClick={() => void signOut()}>
              Sair
            </button>
          </div>
        </section>
      </main>
    );
  if (profile.mustChangePassword)
    return (
      <main className="standalone-page">
        <section className="card">
          <span className="brand-icon">
            <KeyRound size={24} />
          </span>
          <h1>Crie sua senha</h1>
          <p>Olá, {profile.name}. Você entrou com uma senha temporária. Escolha agora uma senha só sua para continuar.</p>
          <ChangePasswordForm submitLabel="Salvar e entrar" onDone={refresh} />
          <div className="form-actions">
            <button className="button button-ghost" onClick={() => void signOut()}>
              Sair
            </button>
          </div>
        </section>
      </main>
    );
  return standalone ? <Outlet /> : <Shell />;
}
function AdminAccess() {
  const { profile } = useMinistry();
  return profile?.role === 'admin' ? <AdminPage /> : <Navigate to="/" replace />;
}
export default function App() {
  return (
    <Suspense
      fallback={
        <main className="loading-page">
          <LoaderCircle size={26} className="spin" />
          <p>Carregando…</p>
        </main>
      }
    >
      <Routes>
        <Route path="/consulta" element={<Navigate to="/" replace />} />
        <Route path="/redefinir-senha" element={<PasswordPage />} />
        <Route element={<Access standalone />}>
          <Route path="/conectar-cifra-club" element={<CifraBrowserPage />} />
          <Route path="/cultos/:id/imprimir" element={<ServicePrintPage />} />
        </Route>
        <Route element={<Access />}>
          <Route index element={<HomePage />} />
          <Route path="cultos" element={<ServicesPage />} />
          <Route path="cultos/:id" element={<ServicePage />} />
          <Route path="musicas" element={<SongsPage />} />
          <Route path="importar-cifra" element={<CifraMobileImportPage />} />
          <Route path="musicas/:id" element={<SongPage />} />
          <Route path="pessoas" element={<PeoplePage />} />
          <Route path="graficos" element={<AnalyticsPage />} />
          <Route path="perfil" element={<ProfilePage />} />
          <Route path="etiquetas" element={<TagsPage />} />
          <Route path="sugestoes" element={<SuggestionsPage />} />
          <Route path="administracao" element={<AdminAccess />} />
          <Route
            path="*"
            element={
              <section className="card">
                <h1>Página não encontrada</h1>
                <Link to="/" className="button button-primary">
                  Voltar ao início
                </Link>
              </section>
            }
          />
        </Route>
      </Routes>
    </Suspense>
  );
}

function AccountIdentity() {
  const { profile, data } = useMinistry();
  const identity = (
    <>
      <div className="profile-copy">
        <strong>{profile?.name}</strong>
        <span>{profile ? ROLE_LABELS[profile.role] : ''}</span>
      </div>
      <ProfileAvatar name={profile?.name || 'Visitante'} photoUrl={getProfilePhoto(profile, data)} decorative />
    </>
  );
  return (
    <Link className="topbar-profile topbar-profile-link" to="/perfil" aria-label="Meu perfil">
      {identity}
    </Link>
  );
}
