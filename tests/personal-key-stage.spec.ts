import { expect, test } from '@playwright/test';
import { setupMockMinistry } from './fixtures';

test.use({ trace: 'off', screenshot: 'off' });

test('tom pessoal e capotraste ficam só no aparelho e não mudam o tom da igreja', async ({ page }) => {
  const mock = await setupMockMinistry(page, 'musician');
  const song = mock.data.songs[0];
  song.originalKey = 'A';
  song.churchKey = 'A';
  song.content = '[A]Santo, [D]santo é o [E]Senhor';
  await mock.login();
  await page.goto(`/musicas/${song.id}`);
  const sheet = page.locator('.song-sheet');
  await expect(sheet).toContainText('A');

  await page.getByRole('button', { name: /Capo/ }).click();
  await page.getByRole('button', { name: 'Capo na 2ª casa, formas de G' }).click();
  await expect(page.locator('.song-reader-context')).toContainText('Capo 2 · formas de G');
  await expect(sheet.locator('.song-chord').first()).toHaveText('G');

  await page.getByRole('button', { name: 'Diminuir um semitom' }).click();
  await page.getByRole('button', { name: 'Diminuir um semitom' }).click();
  await expect(page.getByText('Só você vê em G. O tom da igreja continua A.')).toBeVisible();
  await page.getByRole('button', { name: 'Ler sempre em G neste aparelho' }).click();
  await expect(page.getByText(/Seu tom para esta música é G/)).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('Tom da visualização')).toHaveValue('G');
  await expect(page.locator('.song-reader-context')).toContainText('Capo 2 · formas de F');
  await expect(page.locator('.song-meta')).toContainText('Tom na igreja A');
  expect(mock.data.songs[0].churchKey).toBe('A');

  await page.getByRole('button', { name: 'Esquecer meu tom' }).click();
  await expect(page.getByLabel('Tom da visualização')).toHaveValue('A');
});

test('no culto abre no tom do culto e oferece o meu tom', async ({ page }) => {
  const mock = await setupMockMinistry(page, 'musician');
  const service = mock.data.services[0];
  const item = service.repertoire[0];
  item.key = 'C';
  await page.addInitScript(
    ([songId]) => localStorage.setItem('candeia.personal.v1', JSON.stringify({ [songId]: { key: 'D' } })),
    [item.songId],
  );
  await mock.login();
  await page.goto(`/musicas/${item.songId}?service=${service.id}&item=${item.id}`);
  await expect(page.getByLabel('Tom da visualização')).toHaveValue('C');
  await page.getByRole('button', { name: 'Ver no meu tom (D)' }).click();
  await expect(page.getByLabel('Tom da visualização')).toHaveValue('D');
  await expect(page.getByText(/O tom do culto é C/)).toBeVisible();
});

test('modo palco: pedal desce a tela e, no fim, passa para a próxima música', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 700 });
  const mock = await setupMockMinistry(page, 'musician');
  const service = mock.data.services[0];
  const [first, second] = service.repertoire.map(item => mock.data.songs.find(song => song.id === item.songId)!);
  first.content = Array.from({ length: 40 }, (_, index) => `[G]Linha ${index + 1}`).join('\n');
  await mock.login();
  await page.goto(`/musicas/${first.id}?service=${service.id}&item=${service.repertoire[0].id}`);
  await page.getByRole('button', { name: 'Entrar no modo leitura' }).click();
  const reader = page.getByRole('dialog', { name: `Leitura de ${first.title}` });
  await expect(reader).toBeVisible();
  await page.locator('.song-sheet').click();
  await page.keyboard.press('PageDown');
  await expect.poll(() => reader.evaluate(element => element.scrollTop)).toBeGreaterThan(100);
  for (let press = 0; press < 12; press += 1) {
    if (await page.getByRole('dialog', { name: `Leitura de ${second.title}` }).isVisible()) break;
    await page.keyboard.press('PageDown');
    await page.waitForTimeout(450);
  }
  await expect(page.getByRole('dialog', { name: `Leitura de ${second.title}` })).toBeVisible();
  await page.keyboard.press('PageUp');
  await expect(page.getByRole('dialog', { name: `Leitura de ${first.title}` })).toBeVisible();
});
