import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { fetchGoals, createGoal, updateGoal, updateGoalStatus, deleteGoal } from '../api/goals';
import {
  GOAL_STATUS_LABELS,
  TASK_CATEGORIES,
  CATEGORY_META,
  type Goal,
  type GoalInput,
  type GoalStatus,
} from '../api/types';
import { formatCN, toDateStr, addDaysStr, daysLeft } from '../lib/date';
import { inputCls } from '../lib/ui';
import { useCountUp } from '../lib/useCountUp';
import PageHeader from '../components/PageHeader';
import EmptyState from '../components/EmptyState';
import Modal from '../components/Modal';
import Card from '../components/Card';
import ImageInput from '../components/ImageInput';
import GlassSelect from '../components/GlassSelect';
import GoalDetailDialog from '../components/GoalDetailDialog';
import Lightbox from '../components/Lightbox';
import { IconPencil, IconTrash } from '../components/icons';

export default function GoalsPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<GoalStatus | ''>('');
  // undefined=弹窗关闭；null=新建；Goal=编辑该目标
  const [dialogGoal, setDialogGoal] = useState<Goal | null | undefined>(undefined);
  const [lightbox, setLightbox] = useState<string | null>(null);
  // 目标详情弹窗（点卡片打开）：存 id 而非对象——写操作 invalidate ['goals'] 后
  // find 拿最新 goal，进度/头部自动刷新；被状态筛选滤出列表则详情自动关闭
  const [detailId, setDetailId] = useState<number | null>(null);
  // 详情内点「编辑」→ 互斥切到 GoalFormDialog，关闭（保存/取消）后回到该目标详情
  const [returnToDetail, setReturnToDetail] = useState<number | null>(null);

  const { data: goals, isLoading, isError, error } = useQuery({
    queryKey: ['goals', statusFilter],
    queryFn: () => fetchGoals(statusFilter),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['goals'] });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: GoalStatus }) => updateGoalStatus(id, status),
    onSuccess: invalidate,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteGoal(id),
    onSuccess: () => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
  });

  const active = (goals ?? []).filter((g) => g.status === 'active');
  const finished = (goals ?? []).filter((g) => g.status !== 'active');

  return (
    <div className="space-y-4">
      <PageHeader
        title="目标"
        subtitle={goals ? `${active.length} 个进行中 · ${finished.length} 个已结束` : '…'}
        actions={
          <>
            <GlassSelect
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as GoalStatus | '')}
              options={[
                { value: '', label: '全部状态' },
                ...(['active', 'done', 'archived'] as const).map((s) => ({ value: s, label: GOAL_STATUS_LABELS[s] })),
              ]}
              size="filter"
              ariaLabel="状态筛选"
            />
            <button
              onClick={() => setDialogGoal(null)}
              className="rounded-lg bg-rose-500 px-3.5 py-1.5 text-sm font-medium text-rose-fg transition-colors hover:bg-rose-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/50"
            >
              ＋ 新建目标
            </button>
          </>
        }
      />

      {isLoading ? (
        <div className="py-12 text-center text-sm text-zinc-400">加载中…</div>
      ) : isError ? (
        <div className="py-12 text-center text-sm text-red-500">{(error as Error).message}</div>
      ) : !goals || goals.length === 0 ? (
        <Card className="p-0">
          <EmptyState text="还没有长期目标，创建一个吧" />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {goals.map((g) => (
            <GoalCard
              key={g.id}
              goal={g}
              onStatus={(status) => statusMutation.mutate({ id: g.id, status })}
              onEdit={() => setDialogGoal(g)}
              onOpenDetail={() => setDetailId(g.id)}
              onDelete={() => {
                if (window.confirm(`确定删除目标「${g.title}」吗？关联任务会自动解除关联。`)) {
                  deleteMutation.mutate(g.id);
                }
              }}
              onViewImage={(src) => setLightbox(src)}
            />
          ))}
        </div>
      )}

      {dialogGoal !== undefined && (
        <GoalFormDialog
          goal={dialogGoal}
          onClose={() => {
            setDialogGoal(undefined);
            if (returnToDetail != null) {
              setDetailId(returnToDetail);
              setReturnToDetail(null);
            }
          }}
        />
      )}
      {(() => {
        const detailGoal = detailId != null ? (goals ?? []).find((g) => g.id === detailId) : undefined;
        return detailGoal ? (
          <GoalDetailDialog
            goal={detailGoal}
            onClose={() => setDetailId(null)}
            onEdit={() => {
              setReturnToDetail(detailGoal.id);
              setDetailId(null);
              setDialogGoal(detailGoal);
            }}
          />
        ) : null;
      })()}
      {lightbox && <Lightbox src={lightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}

function GoalCard({
  goal,
  onStatus,
  onEdit,
  onOpenDetail,
  onDelete,
  onViewImage,
}: {
  goal: Goal;
  onStatus: (s: GoalStatus) => void;
  onEdit: () => void;
  /** 点整卡打开目标详情（任务清单管理）；编辑仍在 hover 操作区 */
  onOpenDetail: () => void;
  onDelete: () => void;
  onViewImage: (src: string) => void;
}) {
  const rate = goal.task_total === 0 ? 0 : Math.round((goal.task_done / goal.task_total) * 100);
  const animated = useCountUp(rate);
  const dl = daysLeft(goal.target_date);
  const urgent = dl !== null && dl < 0 && goal.status === 'active';
  const near = dl !== null && dl >= 0 && dl <= 7 && goal.status === 'active';

  return (
    <div
      onClick={onOpenDetail}
      className="group cursor-pointer rounded-[14px] border border-black/[0.07] bg-white/[0.72] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(24,24,34,0.04),0_12px_30px_-18px_rgba(24,24,34,0.22)] backdrop-blur-[12px] backdrop-saturate-150 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-px hover:border-rose-400/30 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_14px_34px_-20px_rgba(24,24,34,0.3)] dark:border-white/[0.07] dark:bg-white/[0.035] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_1px_0_rgba(0,0,0,0.35),0_16px_40px_-22px_rgba(0,0,0,0.95)] dark:hover:border-rose-400/30 dark:hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_18px_44px_-22px_rgba(0,0,0,1)]"
    >
      <div className="mb-1 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className={`truncate text-sm font-medium ${goal.status === 'done' ? 'text-zinc-400 line-through' : ''}`}>
            {goal.title}
          </h3>
          {goal.note && (
            <p className="mt-0.5 truncate text-xs text-zinc-400 dark:text-zinc-500">{goal.note}</p>
          )}
        </div>
        <div
          className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={onEdit}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-black/[0.05] hover:text-zinc-600 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200"
            title="编辑"
          >
            <IconPencil />
          </button>
          {goal.status === 'active' ? (
            <button
              onClick={() => onStatus('done')}
              className="rounded-md px-2 py-1 text-xs text-zinc-500 transition-colors hover:bg-black/[0.05] hover:text-emerald-500 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-emerald-400"
              title="标记完成"
            >
              完成
            </button>
          ) : goal.status === 'done' ? (
            <button
              onClick={() => onStatus('active')}
              className="rounded-md px-2 py-1 text-xs text-zinc-500 transition-colors hover:bg-black/[0.05] dark:text-zinc-400 dark:hover:bg-white/[0.06]"
              title="重新激活"
            >
              重开
            </button>
          ) : null}
          <button
            onClick={onDelete}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-red-500/10 hover:text-red-400 dark:hover:bg-red-500/15"
            title="删除"
          >
            <IconTrash />
          </button>
        </div>
      </div>

      {goal.image_url && (
        <img
          src={goal.image_url}
          alt="目标配图"
          className="mt-2.5 max-h-44 w-full cursor-zoom-in rounded-lg object-cover ring-1 ring-black/[0.05] transition-opacity hover:opacity-90 dark:ring-white/[0.07]"
          onClick={(e) => {
            e.stopPropagation();
            onViewImage(goal.image_url!);
          }}
        />
      )}

      {/* 进度 */}
      <div className="mt-3 flex items-center gap-3">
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

      <div className="mt-2.5 flex items-center justify-between text-xs">
        <span className="flex items-center gap-2 text-zinc-400 dark:text-zinc-500">
          <span className={`rounded-md px-1.5 py-0.5 ${CATEGORY_META[goal.category]?.chip}`}>
            {goal.category}
          </span>
          {GOAL_STATUS_LABELS[goal.status]}
          {goal.target_date && <span className="ml-1">目标 {formatCN(goal.target_date, 'yyyy年M月d日')}</span>}
        </span>
        <span className="flex items-center gap-2">
          {dl !== null && goal.status === 'active' && (
            <span
              className={
                urgent
                  ? 'font-medium text-red-500'
                  : near
                    ? 'text-amber-500'
                    : 'text-zinc-400 dark:text-zinc-500'
              }
            >
              {urgent ? `已过 ${-dl} 天` : dl === 0 ? '就是今天' : `剩 ${dl} 天`}
            </span>
          )}
          {goal.task_total > 0 && (
            <Link
              to={`/tasks?goal=${goal.id}`}
              className="text-rose-600 hover:underline dark:text-rose-400"
              onClick={(e) => e.stopPropagation()}
            >
              查看任务 →
            </Link>
          )}
        </span>
      </div>
    </div>
  );
}

function GoalFormDialog({ goal, onClose }: { goal: Goal | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const [form, setForm] = useState<GoalInput>({
    title: goal?.title ?? '',
    note: goal?.note ?? '',
    category: goal?.category ?? '其他',
    target_date: goal?.target_date ?? addDaysStr(toDateStr(new Date()), 90),
    status: goal?.status ?? 'active',
    image_url: goal?.image_url ?? null,
  });

  const mutation = useMutation({
    mutationFn: (input: GoalInput) => (goal ? updateGoal(goal.id, input) : createGoal(input)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['goals'] });
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      onClose();
    },
    onError: (e: Error) => setError(e.message),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      setError('请填写目标标题');
      return;
    }
    setError('');
    mutation.mutate(form);
  };

  return (
    <Modal title={goal ? '编辑目标' : '新建目标'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-2.5">
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-500">目标 *</label>
          <input
            autoFocus
            className={inputCls}
            value={form.title}
            maxLength={200}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="如：Q4 学完 React 基础"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-500">分类</label>
            <GlassSelect
              value={form.category}
              onChange={(v) => setForm({ ...form, category: v as GoalInput['category'] })}
              options={TASK_CATEGORIES.map((c) => ({ value: c, label: c, badgeCls: CATEGORY_META[c].chip }))}
              ariaLabel="分类"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-500">目标日期</label>
            <input
              type="date"
              className={inputCls}
              value={form.target_date ?? ''}
              onChange={(e) => setForm({ ...form, target_date: e.target.value || null })}
            />
          </div>
        </div>
        {!goal && (
          <p className="text-[11px] text-zinc-400 dark:text-zinc-500">默认 90 天后，可在任务里关联到该目标</p>
        )}
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-500">备注</label>
          <input
            className={inputCls}
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
            placeholder="可选"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-500">配图（可选，可粘贴截图）</label>
          <ImageInput value={form.image_url} onChange={(v) => setForm({ ...form, image_url: v })} />
        </div>
        {error && <p className="text-xs text-red-500">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3.5 py-2 text-sm text-zinc-500 transition-colors hover:bg-black/[0.05] hover:text-zinc-700 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={mutation.isPending}
            className="rounded-lg bg-rose-500 px-4 py-2 text-sm font-medium text-rose-fg transition-colors hover:bg-rose-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/50 disabled:opacity-50"
          >
            {mutation.isPending ? '保存中…' : goal ? '保存' : '创建目标'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
