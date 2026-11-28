import { expect, test, type Page } from '@playwright/test';
import { setupMockMinistry } from './fixtures';

test.use({ trace: 'off', screenshot: 'off' });
const SHOTS = process.env.ADMIN_ACCOUNT_SHOTS;
async function shot(page: Page, name: string, fullPage = true) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage });
}

test('admin vê o e-mail de login, confirma o e-mail e define uma senha temporária', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const mock = await setupMockMinistry(page, 'admin');
  await mock.login();
  await page.goto('/administracao');

  const lucas = page.locator('.admin-user-row').filter({ hasText: 'Lucas' });
  await expect(lucas).toContainText('lucas.baixo@example.invalid');
  await expect(lucas).toContainText('E-mail não confirmado');
  await expect(page.locator('.admin-user-row').filter({ hasText: 'Ana Clara' })).toContainText('02/11/2026');

  // Search also finds by e-mail.
  await page.getByPlaceholder('Buscar por nome ou e-mail…').fill('baixo@');
  await expect(page.locator('.admin-user-row')).toHaveCount(1);
  await shot(page, 'admin-lista');
  await page.getByPlaceholder('Buscar por nome ou e-mail…').fill('');

  await lucas.getByRole('button', { name: 'Editar acesso de Lucas' }).click();
  const panel = page.getByRole('region', { name: 'Acesso ao app' });
  await expect(panel).toContainText('lucas.baixo@example.invalid');
  await expect(panel).toContainText('Nunca entrou');
  await panel.getByRole('button', { name: 'Confirmar e-mail agora' }).click();
  await expect(panel).toContainText('E-mail confirmado');
  expect(mock.accounts!.find(account => account.email.startsWith('lucas'))!.email_confirmed).toBe(true);

  await panel.getByRole('button', { name: 'Gerar senha' }).click();
  const generated = await panel.getByLabel('Senha temporária').inputValue();
  expect(generated).toMatch(/^Louvor-[a-z2-9]{4}-[a-z2-9]{4}$/);
  await panel.getByRole('button', { name: 'Definir senha temporária' }).click();
  await expect(panel.locator('pre')).toContainText(`Senha temporária: ${generated}`);
  await expect(panel.locator('pre')).toContainText('E-mail: lucas.baixo@example.invalid');
  await shot(page, 'admin-senha-temporaria');
  await panel.getByRole('button', { name: 'Copiar mensagem' }).click();
  await expect(panel.getByRole('button', { name: 'Copiada' })).toBeVisible();
  expect(mock.temporaryPasswords.get('20000000-0000-4000-8000-000000000003')).toBe(generated);
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await expect(lucas).toContainText('Senha temporária');

  // Own account: no temporary password from here.
  await page
    .locator('.admin-user-row')
    .filter({ hasText: 'Mikhael' })
    .getByRole('button', { name: /^Editar acesso/ })
    .click();
  await expect(page.getByRole('region', { name: 'Acesso ao app' })).toContainText('Meu perfil › Ajustes');
  await expect(page.getByRole('button', { name: 'Definir senha temporária' })).toHaveCount(0);
});

test('quem entra com senha temporária cria a própria senha antes de usar o app', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const mock = await setupMockMinistry(page, 'musician');
  mock.profiles[0].mustChangePassword = true;
  await page.goto('/');
  await page.getByLabel('E-mail', { exact: true }).fill('fixture@example.invalid');
  await page.getByLabel('Senha', { exact: true }).fill('local-fixture-password');
  await page.getByRole('button', { name: 'Entrar no ministério', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Crie sua senha' })).toBeVisible();
  await shot(page, 'celular-crie-sua-senha', false);
  await page.getByLabel('Nova senha', { exact: true }).fill('MinhaSenha-2026');
  await page.getByLabel('Confirmar nova senha').fill('OutraSenha-2026');
  await page.getByRole('button', { name: 'Salvar e entrar' }).click();
  await expect(page.getByText('As senhas precisam ser iguais.')).toBeVisible();
  await page.getByLabel('Confirmar nova senha').fill('MinhaSenha-2026');
  await page.getByRole('button', { name: 'Salvar e entrar' }).click();
  await expect(page.getByRole('heading', { name: /^Olá,/ })).toBeVisible();
  expect(mock.profiles[0].mustChangePassword).toBe(false);
  expect(mock.calls.some(call => call.method === 'PUT' && call.path === '/auth/v1/user')).toBe(true);

  // Meu perfil › Ajustes shows the login e-mail and lets the member change the password.
  await page.goto('/perfil?aba=ajustes');
  const card = page.getByRole('region', { name: 'Login e senha' });
  await expect(card).toContainText('fixture@example.invalid');
  await card.getByRole('button', { name: 'Trocar senha' }).click();
  await shot(page, 'celular-perfil-senha');
  await card.getByLabel('Nova senha', { exact: true }).fill('NovaSenha-2027');
  await card.getByLabel('Confirmar nova senha').fill('NovaSenha-2027');
  await card.getByRole('button', { name: 'Salvar nova senha' }).click();
  await expect(card).toContainText('Senha trocada');
});

test('sem o arquivo 013 a Administração continua funcionando e avisa o que rodar', async ({ page }) => {
  const mock = await setupMockMinistry(page, 'admin');
  mock.accounts = null;
  await mock.login();
  await page.goto('/administracao');
  await expect(page.getByText('rode o arquivo 013_admin_account_access.sql')).toBeVisible();
  await expect(page.locator('.admin-user-row')).toHaveCount(4);
  await page.locator('.admin-user-row').filter({ hasText: 'Lucas' }).getByRole('button', { name: 'Editar acesso de Lucas' }).click();
  await expect(page.getByRole('region', { name: 'Acesso ao app' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Salvar acesso' })).toBeVisible();
});
