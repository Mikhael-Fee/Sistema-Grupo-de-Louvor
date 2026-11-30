import { expect, test } from '@playwright/test';
import { loginAs, setupMockMinistry, showServiceTab } from './fixtures';
import { PENDING_CHORDS_CONTENT } from '../src/lib/suggestions';

test('cifras pendentes aparecem na biblioteca e no culto onde a música já entrou', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  const mock = await setupMockMinistry(page);
  const pending = mock.data.songs[4];
  pending.content = PENDING_CHORDS_CONTENT;
  const service = mock.data.services.find(item => item.repertoire.some(entry => entry.songId === pending.id))!;
  await mock.login();
  await page.goto('/musicas');
  const card = page.getByRole('region', { name: /Cifras pendentes/ });
  await expect(card).toBeVisible();
  await expect(card.getByRole('link', { name: new RegExp(`^${pending.title}`) })).toBeVisible();
  await expect(card.getByRole('link', { name: /^No culto de/ })).toHaveAttribute('href', `/cultos/${service.id}`);
  await card.getByRole('button', { name: 'Adicionar cifra', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Editar música', exact: true })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Fechar', exact: true }).click();

  await page.goto(`/cultos/${service.id}`);
  await showServiceTab(page, 'Repertório');
  await expect(page.getByText(/Uma música deste repertório ainda está sem cifra/)).toBeVisible();
  await expect(page.locator('.culto-song-pending')).toHaveCount(1);
});

test('sem músicas pendentes a biblioteca não mostra o aviso', async ({ page }) => {
  await loginAs(page);
  await page.goto('/musicas');
  await expect(page.locator('.songs-row').first()).toBeVisible();
  await expect(page.getByRole('region', { name: /Cifras pendentes/ })).toHaveCount(0);
});

test('biblioteca no celular mostra uma música por linha compacta', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  const mock = await loginAs(page);
  await page.goto('/musicas');
  const rows = page.locator('.songs-row');
  await expect(rows).toHaveCount(mock.data.songs.length);
  const heights = await rows.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().height));
  for (const height of heights) expect(height).toBeLessThanOrEqual(92);
});

test('página da música agrupa editar, Cifra Club e histórico', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  const mock = await loginAs(page);
  const song = mock.data.songs[0];
  await page.goto(`/musicas/${song.id}`);
  const actions = page.getByRole('group', { name: 'Ações da música', exact: true });
  await expect(actions.getByRole('button', { name: 'Editar música', exact: true })).toBeVisible();
  await expect(actions.getByRole('link', { name: 'Abrir Cifra Club', exact: true })).toBeVisible();
  await actions.getByRole('link', { name: 'Histórico', exact: true }).click();
  await expect(page.locator('#historico')).toBeInViewport();
  // The key note only appears after changing the key.
  await expect(page.getByText('A troca de tom altera apenas sua visualização.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Aumentar um semitom', exact: true }).click();
  await expect(page.getByRole('button', { name: `Restaurar tom ${song.churchKey}`, exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('editor de música ocupa a tela do celular e o Salvar fica sempre visível', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await loginAs(page);
  await page.goto('/musicas');
  await page.getByRole('button', { name: 'Nova música', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const box = await dialog.boundingBox();
  expect(box).toMatchObject({ x: 0, y: 0, width: 390, height: 740 });
  const save = dialog.getByRole('button', { name: 'Salvar música', exact: true });
  await expect(save).toBeInViewport();
  await dialog.evaluate(element => element.scrollTo({ top: 400 }));
  await expect(save).toBeInViewport();
  await expect(dialog.getByRole('heading', { name: 'Nova música', exact: true })).toBeInViewport();
});

test('repertório do culto vira um documento com logo, marca d’água e as cifras no tom do culto', async ({ page }) => {
  const mock = await loginAs(page);
  const service = mock.data.services[0];
  service.repertoire[0].key = 'A';
  await page.goto(`/cultos/${service.id}`);
  await page.getByRole('button', { name: 'Mais opções do culto', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Repertório em PDF', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/cultos/${service.id}/imprimir$`));
  const doc = page.getByRole('article', { name: `Repertório de ${service.type}` });
  await expect(doc.getByRole('heading', { level: 1, name: service.type })).toBeVisible();
  await expect(doc.locator('.print-brand')).toContainText('Candeia');
  await expect(page.locator('.print-watermark')).toContainText('Candeia');
  await expect(doc.locator('.print-song')).toHaveCount(service.repertoire.length);
  const first = doc.locator('.print-song').first();
  await expect(first.locator('.print-key')).toHaveText('Tom A');
  await expect(first.locator('.song-chord').first()).toBeVisible();
  await page.getByRole('button', { name: 'Somente letra', exact: true }).click();
  await expect(first.locator('.song-chord')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Imprimir ou salvar PDF', exact: true })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-toolbar')).toBeHidden();
  await expect(page.locator('.print-watermark')).toBeVisible();
});
