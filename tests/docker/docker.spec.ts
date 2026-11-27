// 起動したコンテナ（tests/docker/run.sh）で、ユニット一覧の表示とレッスンの完了の記録を確認する
import { expect, test } from '@playwright/test';
import { answer, icon, mainButton, openLesson, press } from '../helpers/lesson.ts';

test('コンテナでユニット一覧を表示し、レッスンの完了を記録できる', async ({ page }) => {
  await page.goto('/math/');
  await expect(page.getByRole('region', { name: '三角関数' })).toBeVisible();

  await openLesson(page, '/math/trig/graph/');
  await press(page, '次へ');
  await answer(page, [2]);
  await press(page, '結果を見る');
  await expect(mainButton(page)).toBeEnabled();
  await expect(page.getByText('保存に失敗しました')).toBeHidden();
  await press(page, '閉じる');

  const row = page.getByRole('link', { name: /三角関数の周期/ });
  await expect(icon(row, 'check')).toHaveCount(1);
});
