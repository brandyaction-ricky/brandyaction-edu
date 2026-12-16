import { expect, test } from '@playwright/test';

test('mission tools are linked from the list and preserve the return path', async ({ page }) => {
  const writes: string[] = [];
  await page.route('**/api/**', route => {
    const request = route.request();
    if (request.method() !== 'GET') {
      writes.push(new URL(request.url()).pathname);
      return route.abort();
    }
    const data = { courses: [], cohorts: [], missions: [], curriculum_weeks: [], curriculum_lessons: [],
      curriculum_tracks: [], enrollments: [], quizzes: [], quiz_questions: [] };
    return route.fulfill({ json: { user: { id: 'operator-test', role: 'admin', full_name: '합성 관리자' },
      data, pagination: { page: 1, pageSize: 100, total: 0 }, rows: [], items: [], total: 0 } });
  });
  await page.goto('/admin/missions?navigationFixture=1');
  const main = page.locator('#admin-content');
  await main.getByRole('link', { name: '미션 퀴즈 편집' }).click();
  await expect(main.getByRole('heading', { name: '이해도 퀴즈 편집' })).toBeInViewport();
  await main.getByRole('link', { name: '미션 목록으로 돌아가기' }).click();
  await expect(main.locator('#catalog-shortcuts')).toBeInViewport();
  expect(writes).toEqual([]);
});
