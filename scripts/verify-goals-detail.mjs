/**
 * v1.7.0 验收：目标详情弹窗（目标项目化）+ GlassSelect 玻璃下拉。
 * 覆盖：点卡开详情 → 快速添加（归属+进度刷新）→ 勾完成走 PATCH → 点行开编辑
 * 回填 → 删除任务 → 弹窗内 GlassSelect 开合选择 → 空态 → Esc 只关下拉。
 * 种子走真实 REST，finally 清理；window.confirm 需显式 accept。
 * 用法：node scripts/verify-goals-detail.mjs（需 dev 已启动）
 */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'http://localhost:5173';
const OUT = join(dirname(fileURLToPath(import.meta.url)), 'screenshots', 'goals-detail');
mkdirSync(OUT, { recursive: true });

const GOAL_TITLE = '验收目标D 项目化';
const EMPTY_GOAL_TITLE = '验收目标D 空态';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
const errors = [];
let cleaning = false; // finally 清理期的 404/资源报错是预期
page.on('console', (m) => { if (m.type() === 'error' && !cleaning) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
page.on('dialog', (d) => d.accept()); // 删除 confirm 必须显式接受

const ok = (name, cond) => {
  console.log(`${cond ? '[ok]' : '[FAIL]'} ${name}`);
  if (!cond) process.exitCode = 1;
};
const api = (path) => page.evaluate((p) => fetch(p).then((r) => r.json()), path);
const apiPost = (path, body) =>
  page.evaluate(
    ({ p, b }) => fetch(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json()),
    { p: path, b: body },
  );

const requests = [];
page.on('request', (r) => requests.push(`${r.method()} ${r.url()}`));

let goalId = 0;
let emptyGoalId = 0;
const taskIds = [];

try {
  await page.goto(BASE + '/goals', { waitUntil: 'networkidle' });

  /* ---------- 种子：1 个主目标（3 任务）+ 1 个空目标 ---------- */
  const goal = await apiPost('/api/goals', {
    title: GOAL_TITLE,
    note: '项目化验收',
    category: '工作',
    target_date: null,
    status: 'active',
    image_url: null,
  });
  goalId = goal.id;
  const emptyGoal = await apiPost('/api/goals', {
    title: EMPTY_GOAL_TITLE,
    note: '',
    category: '学习',
    target_date: null,
    status: 'active',
    image_url: null,
  });
  emptyGoalId = emptyGoal.id;
  const mk = (title, status, subtasks = []) =>
    apiPost('/api/tasks', {
      title,
      description: '',
      category: '工作',
      priority: 'medium',
      status,
      due_date: null,
      estimated_minutes: null,
      tags: [],
      goal_id: goalId,
      image_url: null,
      subtasks,
    });
  const t1 = await mk('验收D-已完成的任务', 'done');
  const t2 = await mk('验收D-带子任务的任务', 'todo', [
    { title: '子1', done: false },
    { title: '子2', done: true },
  ]);
  const t3 = await mk('验收D-待删除的任务', 'todo');
  taskIds.push(t1.id, t2.id, t3.id);
  ok('种子就绪（目标+空目标+3 任务）', goalId > 0 && emptyGoalId > 0 && taskIds.length === 3);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  /* ---------- 1. 点卡开详情 ---------- */
  await page.locator('h3', { hasText: GOAL_TITLE }).first().click();
  await page.waitForSelector('[data-testid="goal-detail"]', { timeout: 8000 });
  await page.waitForSelector('[data-testid^="goal-detail-task-"]', { timeout: 8000 });
  const detail = page.locator('[data-testid="goal-detail"]');
  const detailText = (await detail.textContent()) ?? '';
  ok('点卡片打开详情弹窗（标题+3 行+进度 1/3）', (await page.locator('h2', { hasText: GOAL_TITLE }).count()) > 0 && detailText.includes('1/3') && (await detail.locator('[data-testid^="goal-detail-task-"]').count()) === 3);
  await page.screenshot({ path: join(OUT, 'a-详情弹窗.png') });

  /* ---------- 2. 快速添加：归属正确 + 进度刷新 ---------- */
  await page.fill('[data-testid="goal-detail-quick-add"]', '验收D-快速添加的任务');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid="goal-detail"]:has-text("1/4")', { timeout: 8000 });
  const goalTasks = await api(`/api/tasks?goalId=${goalId}`);
  const added = goalTasks.find((t) => t.title === '验收D-快速添加的任务');
  ok('快速添加落库且归属正确', Boolean(added) && added.goal_id === goalId);
  ok('子任务进度条显示（2 任务之一带 1/2）', ((await detail.textContent()) ?? '').includes('1/2'));

  /* ---------- 3. 勾完成走 PATCH + 进度刷新 ---------- */
  requests.length = 0;
  await page.click(`[data-testid="goal-detail-check-${t3.id}"]`);
  await page.waitForSelector('[data-testid="goal-detail"]:has-text("2/4")', { timeout: 8000 });
  const patchSent = requests.some((r) => r.startsWith('PATCH ') && r.includes(`/api/tasks/${t3.id}/status`));
  ok('勾完成走 PATCH 轻端点（非全量 PUT）', patchSent && !requests.some((r) => r.startsWith('PUT ') && r.includes(`/api/tasks/${t3.id}`)));
  const after3 = await api(`/api/tasks/${t3.id}`);
  const goalAfter = (await api('/api/goals')).find((g) => g.id === goalId);
  ok('勾完成生效且 goals 聚合刷新（task_done=2）', after3.status === 'done' && goalAfter.task_done === 2);
  await page.screenshot({ path: join(OUT, 'b-勾完成后进度.png') });

  /* ---------- 4. 点行开编辑弹窗回填 ---------- */
  await page.locator(`[data-testid="goal-detail-task-${t2.id}"]`).click();
  await page.waitForSelector('input[placeholder="要做什么？"]', { timeout: 8000 });
  const titleInput = page.locator('input[placeholder="要做什么？"]');
  ok('点行打开任务编辑弹窗（标题回填）', (await titleInput.inputValue()) === '验收D-带子任务的任务');

  /* ---------- 6. 编辑弹窗内 GlassSelect：分类选「学习」保存落库 ---------- */
  const catTrigger = page.locator('[data-testid="task-form-category"]');
  await catTrigger.click();
  await page.waitForSelector('[data-testid="task-form-category-listbox"]', { timeout: 8000 });
  await page.screenshot({ path: join(OUT, 'c-编辑弹窗-玻璃下拉.png') });
  await page.click('[data-testid="task-form-category-opt-学习"]');
  ok('GlassSelect 面板开合并选中「学习」', ((await catTrigger.textContent()) ?? '').includes('学习'));
  await page.click('button[type="submit"]:has-text("保存")');
  await page.waitForSelector('[data-testid="goal-detail"]', { timeout: 8000 });
  const after2 = await api(`/api/tasks/${t2.id}`);
  ok('分类变更保存落库（学习）', after2.category === '学习');

  /* ---------- 8. Esc 只关下拉、表单仍在 ---------- */
  await page.locator(`[data-testid="goal-detail-task-${t2.id}"]`).click();
  await page.waitForSelector('input[placeholder="要做什么？"]', { timeout: 8000 });
  await page.locator('[data-testid="task-form-category"]').click();
  await page.waitForSelector('[data-testid="task-form-category-listbox"]', { timeout: 8000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const listboxGone = (await page.locator('[data-testid$="-listbox"]').count()) === 0;
  const formStill = (await page.locator('input[placeholder="要做什么？"]').count()) === 1;
  ok('Esc 只关下拉（表单弹窗仍在）', listboxGone && formStill);
  await page.locator('button:has-text("取消")').click();
  await page.waitForSelector('[data-testid="goal-detail"]', { timeout: 8000 });

  /* ---------- 5. 删除任务（confirm accept）---------- */
  const row = page.locator(`[data-testid="goal-detail-task-${added.id}"]`);
  await row.locator('button[title="删除"]').click();
  await page.waitForSelector('[data-testid="goal-detail"]:has-text("2/4")', { timeout: 8000 });
  const gone = (await api(`/api/tasks?goalId=${goalId}`)).every((t) => t.id !== added.id);
  ok('删除任务落库且列表回到 3 行（2/4）', gone);

  /* ---------- 7. 空态 ---------- */
  await page.locator('button[aria-label="关闭"]').last().click();
  await page.locator('h3', { hasText: EMPTY_GOAL_TITLE }).first().click();
  await page.waitForSelector('[data-testid="goal-detail"]', { timeout: 8000 });
  ok('空目标显示空态文案', ((await page.locator('[data-testid="goal-detail"]').textContent()) ?? '').includes('还没有任务，在下方添加第一个'));
  await page.screenshot({ path: join(OUT, 'd-空态.png') });

  ok('无控制台错误', errors.length === 0);
} finally {
  cleaning = true;
  for (const id of taskIds) {
    await page.evaluate((tid) => fetch(`/api/tasks/${tid}`, { method: 'DELETE' }).catch(() => {}), id).catch(() => {});
  }
  // 快速添加的任务可能未删（第 5 步已删）；按标题兜底清理
  const rest = await api(`/api/tasks?goalId=${goalId}`).catch(() => []);
  for (const t of rest ?? []) {
    if (t.title.startsWith('验收D-')) {
      await page.evaluate((tid) => fetch(`/api/tasks/${tid}`, { method: 'DELETE' }).catch(() => {}), t.id).catch(() => {});
    }
  }
  for (const gid of [goalId, emptyGoalId]) {
    if (gid) await page.evaluate((id) => fetch(`/api/goals/${id}`, { method: 'DELETE' }).catch(() => {}), gid).catch(() => {});
  }
  await browser.close();
}

console.log(errors.length ? `\n[控制台错误 ${errors.length} 条]\n` + errors.slice(0, 8).join('\n') : '\n[无控制台错误]');
console.log('截图目录:', OUT);
