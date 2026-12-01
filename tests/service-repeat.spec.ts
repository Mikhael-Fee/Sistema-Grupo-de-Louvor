import { expect, test } from '@playwright/test';
import { loginAs } from './fixtures';

for (const width of [1280, 360]) {
  test(`novo culto em ${width}px repete toda semana sem copiar equipe nem músicas`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    const mock = await loginAs(page);
    await page.goto('/cultos');
    await page.getByRole('button', { name: 'Novo culto', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Data', { exact: true }).fill('2099-03-01');
    await dialog.getByLabel('Horário', { exact: true }).fill('18:00');
    await dialog.getByRole('button', { name: 'Ceia', exact: true }).click();
    await expect(dialog.getByRole('combobox', { name: 'Tipo de culto', exact: true })).toHaveValue('Ceia');
    await expect(dialog.getByLabel('Prévia do culto')).toContainText('Ceia');
    await dialog.getByRole('button', { name: 'Selecionar equipe', exact: true }).click();
    await dialog.getByRole('checkbox', { name: 'Selecionar Ana Clara', exact: true }).check();
    await dialog.getByRole('button', { name: 'Aplicar equipe (1)', exact: true }).click();
    await dialog.getByRole('switch', { name: /Repetir toda semana/ }).check();
    await dialog.getByLabel('Quantas semanas repetir').selectOption('2');
    await expect(dialog.getByRole('list', { name: 'Datas que também serão criadas' }).getByRole('listitem')).toHaveText([
      '8 mar',
      '15 mar',
    ]);
    await dialog.getByRole('button', { name: 'Salvar 3 cultos', exact: true }).click();
    await expect(dialog).toBeHidden();
    const created = mock.data.services.filter(service => service.type === 'Ceia' && service.date.startsWith('2099-03'));
    expect(created.map(service => service.date).sort()).toEqual(['2099-03-01', '2099-03-08', '2099-03-15']);
    const first = created.find(service => service.date === '2099-03-01')!;
    expect(first.assignments).toHaveLength(1);
    for (const copy of created.filter(service => service !== first)) {
      expect(copy.time).toBe('18:00');
      expect(copy.assignments).toHaveLength(0);
      expect(copy.repertoire).toHaveLength(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test('editar culto não oferece repetir', async ({ page }) => {
  await loginAs(page);
  await page.goto('/cultos');
  await page
    .getByRole('button', { name: /^Editar / })
    .first()
    .click();
  await expect(page.getByRole('dialog').getByRole('switch', { name: /É um evento/ })).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('switch', { name: /Repetir toda semana/ })).toHaveCount(0);
});
