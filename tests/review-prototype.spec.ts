import { expect, test } from '@playwright/test';
import { editRepertoire, loginAs, setupMockMinistry, showServiceTab } from './fixtures';

test.use({ trace: 'off', screenshot: 'off', viewport: { width: 390, height: 844 } });

test('com o acesso vencido e sem sinal, a cópia salva continua aberta', async ({ page }) => {
  test.setTimeout(90_000);
  const mock = await setupMockMinistry(page, 'musician');
  await mock.login();
  await expect(page.getByRole('link', { name: 'Abrir culto', exact: true })).toBeVisible();
  await page.route(/\/(auth|rest|storage)\/v1\//, route => route.abort('internetdisconnected'));
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (!/auth-token$/.test(key)) continue;
      const session = JSON.parse(localStorage.getItem(key)!);
      session.expires_at = Math.floor(Date.now() / 1000) - 60;
      localStorage.setItem(key, JSON.stringify(session));
    }
  });
  await page.reload();
  await expect(page.getByText(/Mostrando os dados salvos/)).toBeVisible({ timeout: 10_000 });
  // Supabase gives up renewing after about 25 seconds; the services must stay on screen.
  await page.waitForTimeout(35_000);
  await expect(page.getByRole('link', { name: 'Abrir culto', exact: true })).toBeVisible();
});

test('salvou mas a lista não recarregou: avisa que salvou', async ({ page }) => {
  const mock = await loginAs(page);
  await page.goto('/cultos');
  await page.getByRole('button', { name: 'Novo culto', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Data', { exact: true }).fill('2099-03-01');
  await dialog.getByLabel('Horário', { exact: true }).fill('18:00');
  await dialog.getByRole('button', { name: 'Ceia', exact: true }).click();
  await page.route(/\/rest\/v1\/(services|assignments|repertoire)/, route => route.abort('internetdisconnected'));
  await dialog.getByRole('button', { name: 'Salvar culto', exact: true }).click();
  // The library retries a failed read for about 7 seconds before giving up.
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(page.getByText(/^Salvo\. A lista/)).toBeVisible();
  expect(mock.data.services.filter(service => service.date === '2099-03-01')).toHaveLength(1);
});

test('não apaga a música que outro líder acabou de incluir', async ({ page }) => {
  const mock = await loginAs(page, 'leader');
  const service = mock.data.services[0];
  await page.goto(`/cultos/${service.id}`);
  await editRepertoire(page);
  const extra = mock.data.songs.find(song => !service.repertoire.some(item => item.songId === song.id))!;
  mock.data.services[0].repertoire.push({ id: crypto.randomUUID(), songId: extra.id, key: 'C', notes: '' });
  const total = mock.data.services[0].repertoire.length;
  await page
    .getByRole('button', { name: /^Remover .* do repertório$/ })
    .first()
    .click();
  await expect(page.getByText(/Outra pessoa alterou este culto/)).toBeVisible();
  await expect(page.getByText(extra.title).first()).toBeVisible();
  expect(mock.data.services[0].repertoire).toHaveLength(total);
});

test('remover música pode ser desfeito com tom, observação e posição', async ({ page }) => {
  const mock = await loginAs(page);
  const before = structuredClone(mock.data.services[0].repertoire);
  await page.goto(`/cultos/${mock.data.services[0].id}`);
  await editRepertoire(page);
  await page
    .getByRole('button', { name: /^Remover .* do repertório$/ })
    .first()
    .click();
  await expect(page.getByText(/saiu do repertório/)).toBeVisible();
  expect(mock.data.services[0].repertoire).toHaveLength(before.length - 1);
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.getByText(/saiu do repertório/)).toHaveCount(0);
  expect(mock.data.services[0].repertoire.map(item => [item.id, item.key, item.notes])).toEqual(
    before.map(item => [item.id, item.key, item.notes]),
  );
});

test('Enter na busca não salva o culto, e Cancelar pergunta antes de descartar', async ({ page }) => {
  const mock = await loginAs(page);
  const total = mock.data.services.length;
  await page.getByRole('link', { name: 'Novo culto' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Ceia', exact: true }).click();
  await dialog.getByRole('button', { name: 'Selecionar equipe', exact: true }).click();
  await dialog.getByRole('searchbox', { name: 'Buscar pessoas' }).fill('ana');
  await page.keyboard.press('Enter');
  await dialog.getByRole('button', { name: 'Selecionar músicas', exact: true }).click();
  await dialog.getByPlaceholder(/trecho da letra/).fill('casa');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  expect(mock.data.services).toHaveLength(total);
  await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await dialog.getByRole('button', { name: 'Continuar editando' }).click();
  await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await dialog.getByRole('button', { name: 'Descartar', exact: true }).click();
  await expect(dialog).toBeHidden();
});

test('no culto, meu tom fica no topo e vale para as próximas músicas', async ({ page }) => {
  const mock = await loginAs(page, 'musician');
  const service = mock.data.services[0];
  const [first, second] = service.repertoire;
  const other = (key: string) => (key === 'A' ? 'D' : 'A');
  await page.evaluate(value => localStorage.setItem('candeia.personal.v1', JSON.stringify(value)), {
    [first.songId]: { key: other(first.key) },
    [second.songId]: { key: other(second.key) },
  });
  await page.goto(`/musicas/${first.songId}?service=${service.id}&item=${first.id}`);
  const viewKey = page.getByLabel('Tom da visualização');
  await expect(viewKey).toHaveValue(first.key);
  await page.getByRole('button', { name: `Meu tom ${other(first.key)}` }).click();
  await expect(viewKey).toHaveValue(other(first.key));
  await page.getByRole('link', { name: 'Próxima música do repertório' }).click();
  await expect(viewKey).toHaveValue(other(second.key));
  await page.getByRole('button', { name: `Culto ${second.key}` }).click();
  await expect(viewKey).toHaveValue(second.key);
});

test('quem recusou aparece marcado no Início, e o admin vê quem espera aprovação', async ({ page }) => {
  const mock = await setupMockMinistry(page, 'admin');
  mock.data.unavailability ??= [];
  mock.data.services[0].assignments[1].status = 'declined';
  await mock.login();
  await expect(page.locator('.home-team-person').getByText('Não poderá')).toHaveCount(1);
  await page.getByRole('link', { name: /aguardando aprovação para entrar/ }).click();
  await page.getByRole('button', { name: 'Aprovar Novo membro' }).click();
  const dialog = page.getByRole('dialog', { name: 'Aprovar acesso' });
  await expect(dialog.getByText(/Quem é esta pessoa na equipe/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Salvar acesso' }).click();
  await expect(dialog).toBeHidden();
  expect(mock.profiles.find(profile => profile.name === 'Novo membro')?.approved).toBe(true);
});

test('o erro de uma tela mantém o menu e some ao sair dela', async ({ page }) => {
  const mock = await setupMockMinistry(page, 'musician');
  // @ts-expect-error a damaged record, to make only the song screen fail
  mock.data.songs[0].content = 12345;
  await mock.login();
  await page.goto(`/musicas/${mock.data.songs[0].id}`);
  await expect(page.getByRole('heading', { name: 'Não foi possível abrir esta tela' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Navegação no celular' }).getByRole('link', { name: 'Início' }).click();
  await expect(page.getByRole('heading', { name: /^Olá/ })).toBeVisible();
});

test('a equipe do culto não fica vazia sem confirmação', async ({ page }) => {
  const mock = await loginAs(page);
  const total = mock.data.services[0].assignments.length;
  await page.goto(`/cultos/${mock.data.services[0].id}`);
  await showServiceTab(page, 'Equipe');
  await page.getByRole('button', { name: 'Editar equipe', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Limpar seleção' }).click();
  await dialog.getByRole('button', { name: 'Salvar equipe' }).click();
  await expect(dialog.getByText(/Ninguém está selecionado/)).toBeVisible();
  expect(mock.data.services[0].assignments).toHaveLength(total);
});

test('mudar o horário avisa o líder e pede nova confirmação à equipe', async ({ page }) => {
  const mock = await setupMockMinistry(page, 'leader');
  const service = mock.data.services[0];
  service.assignments.forEach(assignment => (assignment.status = 'confirmed'));
  await mock.login();
  await page.goto(`/cultos/${service.id}`);
  await page.getByRole('button', { name: 'Mais opções do culto', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Editar culto', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const warning = dialog.getByText(/a equipe já escalada recebe um pedido para confirmar de novo/);
  await expect(warning).toHaveCount(0);
  await dialog.getByLabel('Horário', { exact: true }).fill('17:15');
  await expect(warning).toBeVisible();
  await dialog.getByRole('button', { name: 'Salvar culto', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('A data ou o horário deste culto mudou. Confirme de novo.')).toBeVisible();
  await page.getByRole('button', { name: 'Confirmar presença', exact: true }).click();
  await expect(page.getByText(/Confirme de novo/)).toHaveCount(0);
});
