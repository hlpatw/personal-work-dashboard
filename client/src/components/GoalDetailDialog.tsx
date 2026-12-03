import { useState, type KeyboardEvent } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Modal from './Modal';
import TaskFormDialog from './TaskFormDialog';
import Lightbox from './Lightbox';
import { IconPencil, IconTrash } from './icons';
import { fetchTasks, updateTaskStatus, deleteTask, createTask } from '../api/tasks';
import { CATEGORY_META, PRIORITY_DOT, GOAL_STATUS_LABELS, type Goal, type Task, type TaskStatus } from '../api/types';
import { formatCN, todayStr, daysLeft } from '../lib/date';
import { useCountUp } from '../lib/useCountUp';
import { inputCls } from '../lib/ui';

/**
 * 目标详情弹窗（目标项目化）：点目标卡打开，在本弹窗内看/管该目标下的任务——
 * 勾完成（PATCH 轻端点）、点行编辑（TaskFormDialog 叠弹）、hover 删除、
 * 底部快速添加（自动归属该目标）。
 * goal 由父组件按 id 从 ['goals'] 缓存实时 find 传入：任务/目标任何写操作后
 * invalidate ['goals']，进度与头部信息自动刷新；详情内不放「删除目标」（时序
 * 上删掉自身会尴尬，删除仍走卡片 hover 操作区）。
 */
interface GoalDetailDialogProps {
  goal: Goal;
  onClose: () => void;
  /** 切到 GoalFormDialog 编辑态（父组件负责互斥切换与返回详情） */
  onEdit: () => void;
}

export default function GoalDetailDialog({ goal, onClose, onEdit }: GoalDetailDialogProps) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Task | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');

  const { data: tasks, isLoading } = useQuery({
    queryKey: ['tasks', { goalId: goal.id }],
    queryFn: () => fetchTasks({ goalId: goal.id }),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['stats'] });
    queryClient.invalidateQueries({ queryKey: ['goals'] });
  };

  const toggleMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: TaskStatus }) => updateTaskStatus(id, status),
    onSuccess: invalidate,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteTask(id),
    onSuccess: invalidate,
  });

  // 快速添加：只填标题，其余走默认——分类沿用目标（同属一个「项目」），截止不预设
  //（目标本身有 target_date，子任务无明确期限时留空更诚实，不制造假逾期）
  const quickMutation = useMutation({
    mutationFn: (title: string) =>
      createTask({
        title,
        description: '',
        category: goal.category,
        priority: 'medium',
        status: 'todo',
        due_date: null,
        estimated_minutes: null,
        tags: [],
        goal_id: goal.id,
        image_url: null,
        subtasks: [],
      }),
    onSuccess: () => {
      setDraft('');
      invalidate();
    },
    onError: (e: Error) => setError(e.message),
  });

  const add = () => {
    const title = draft.trim();
    if (!title || quickMutation.isPending) return;
    quickMutation.mutate(title);
  };
  const onDraftKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      add();
    }
  };

  const rate = goal.task_total === 0 ? 0 : Math.round((goal.task_done / goal.task_total) * 100);
  const animated = useCountUp(rate);
  const dl = daysLeft(goal.target_date);
  const today = todayStr();
  const list = tasks ?? [];

  return (
    <>
      <Modal title={goal.title} onClose={onClose}>
        <div data-testid="goal-detail" className="space-y-3">
          {/* 头部 meta：分类/状态/剩余天数 + 编辑入口 */}
          <div className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-zinc-400 dark:text-zinc-500">
              <span className={`rounded-md px-1.5 py-0.5 ${CATEGORY_META[goal.category]?.chip}`}>{goal.category}</span>
              {GOAL_STATUS_LABELS[goal.status]}
              {goal.target_date && <span>目标 {formatCN(goal.target_date, 'yyyy年M月d日')}</span>}
              {dl !== null && goal.status === 'active' && (
                <span className={dl < 0 ? 'font-medium text-red-500' : dl <= 7 ? 'text-amber-500' : ''}>
                  {dl < 0 ? `已过 ${-dl} 天` : dl === 0 ? '就是今天' : `剩 ${dl} 天`}
                </span>
              )}
            </span>
            <button
              onClick={onEdit}
              data-testid="goal-detail-edit"
              className="shrink-0 rounded-md p-1.5 text-zinc-400 hover:bg-black/[0.05] hover:text-zinc-600 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200"
              title="编辑目标"
            >
              <IconPencil />
            </button>
          </div>

          {goal.note && <p className="text-xs text-zinc-400 dark:text-zinc-500">{goal.note}</p>}

          {goal.image_url && (
            <img
              src={goal.image_url}
              alt="目标配图"
              className="max-h-44 w-full cursor-zoom-in rounded-lg object-cover ring-1 ring-black/[0.05] transition-opacity hover:opacity-90 dark:ring-white/[0.07]"
              onClick={() => setLightbox(goal.image_url)}
            />
          )}

          {/* 进度（与目标卡同款） */}
          <div className="flex items-center gap-3">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-zinc-400/35 dark:bg-zinc-500/35">
              <div
                className={`h-full rounded-full transition-[width] duration-500 ${goal.status === 'done' ? 'bg-emerald-500' : 'bg-rose-500'}`}
                style={{ width: `${rate}%` }}
              />
            </div>
            <span className="shrink-0 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
              {goal.task_done}/{goal.task_total} · {animated}%
            </span>
          </div>

          {/* 任务清单 */}
          <div className="space-y-0.5">
            {isLoading ? (
              <div className="py-6 text-center text-sm text-zinc-400">加载中…</div>
            ) : list.length === 0 ? (
              <div className="py-6 text-center text-sm text-zinc-400 dark:text-zinc-500">还没有任务，在下方添加第一个</div>
            ) : (
              list.map((t) => (
                <div
                  key={t.id}
                  data-testid={`goal-detail-task-${t.id}`}
                  onClick={() => setEditing(t)}
                  className="group flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
                >
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleMutation.mutate({ id: t.id, status: t.status === 'done' ? 'todo' : 'done' });
                    }}
                    data-testid={`goal-detail-check-${t.id}`}
                    className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
                      t.status === 'done'
                        ? 'border-rose-500 bg-rose-500 text-rose-fg'
                        : 'border-zinc-300 hover:border-rose-400 dark:border-zinc-600'
                    }`}
                    aria-label="切换完成"
                  >
                    {t.status === 'done' && <span className="text-[10px]">✓</span>}
                  </button>
                  <span className={`h-2 w-2 shrink-0 rounded-full ${PRIORITY_DOT[t.priority]}`} title={t.priority} />
                  <span
                    className={`min-w-0 flex-1 truncate text-sm ${
                      t.status === 'done' ? 'text-zinc-400 line-through' : 'text-zinc-800 dark:text-zinc-100'
                    }`}
                  >
                    {t.title}
                  </span>
                  {t.subtask_total > 0 && (
                    <span
                      className="inline-flex shrink-0 items-center gap-1.5"
                      title={`子任务 ${t.subtask_done}/${t.subtask_total}`}
                    >
                      <span className="inline-block h-1 w-10 overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.1]">
                        <span
                          className="block h-full rounded-full bg-zinc-400 dark:bg-zinc-300"
                          style={{ width: `${(t.subtask_done / t.subtask_total) * 100}%` }}
                        />
                      </span>
                      <span className="text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500">
                        {t.subtask_done}/{t.subtask_total}
                      </span>
                    </span>
                  )}
                  <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] ${CATEGORY_META[t.category]?.chip}`}>
                    {t.category}
                  </span>
                  {t.due_date && (
                    <span
                      className={`shrink-0 text-[11px] tabular-nums ${
                        t.status !== 'done' && t.due_date < today ? 'text-red-500' : 'text-zinc-400 dark:text-zinc-500'
                      }`}
                    >
                      {formatCN(t.due_date, 'M月d日')}
                    </span>
                  )}
                  <div
                    className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover:opacity-100"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={() => setEditing(t)}
                      className="rounded-md p-1 text-zinc-400 hover:bg-black/[0.05] hover:text-zinc-600 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200"
                      title="编辑"
                    >
                      <IconPencil />
                    </button>
                    <button
                      onClick={() => {
                        if (window.confirm(`确定删除任务「${t.title}」吗？`)) deleteMutation.mutate(t.id);
                      }}
                      className="rounded-md p-1 text-zinc-400 hover:bg-red-500/10 hover:text-red-400 dark:hover:bg-red-500/15"
                      title="删除"
                    >
                      <IconTrash />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* 快速添加（自动归属本目标） */}
          <div className="flex gap-2 border-t border-black/[0.06] pt-3 dark:border-white/[0.05]">
            <input
              data-testid="goal-detail-quick-add"
              className={`${inputCls} flex-1`}
              value={draft}
              maxLength={200}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onDraftKey}
              placeholder={`添加到「${goal.title}」的任务标题…`}
            />
            <button
              type="button"
              onClick={add}
              disabled={!draft.trim() || quickMutation.isPending}
              className="shrink-0 rounded-lg bg-rose-500 px-4 py-2 text-sm font-medium text-rose-fg transition-colors hover:bg-rose-400 disabled:opacity-50"
            >
              {quickMutation.isPending ? '添加中…' : '添加任务'}
            </button>
          </div>
          {error && <p className="text-xs text-red-500">{error}</p>}
        </div>
      </Modal>
      {editing && <TaskFormDialog task={editing} onClose={() => setEditing(null)} />}
      {lightbox && <Lightbox src={lightbox} onClose={() => setLightbox(null)} />}
    </>
  );
}
