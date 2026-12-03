import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Modal from './Modal';
import ImageInput from './ImageInput';
import GlassSelect from './GlassSelect';
import { createTask, updateTask, fetchSubtasks } from '../api/tasks';
import { fetchGoals } from '../api/goals';
import { todayStr } from '../lib/date';
import { inputCls } from '../lib/ui';
import {
  TASK_CATEGORIES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  STATUS_LABELS,
  STATUS_BADGE,
  PRIORITY_LABELS,
  PRIORITY_DOT,
  CATEGORY_META,
  type Task,
  type TaskInput,
  type SubtaskInput,
} from '../api/types';

/** 常用标签快选（点击即加/再点即除，自定义标签仍走输入框） */
const PRESET_TAGS = ['重要', '今日待办', '待定', '已延期', '需确认'];

interface Props {
  task: Task | null; // null = 新建
  onClose: () => void;
  /** 新建时预填标题（如"灵感转任务"场景） */
  initialTitle?: string;
}

export default function TaskFormDialog({ task, onClose, initialTitle }: Props) {
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const [tagDraft, setTagDraft] = useState((task?.tags ?? []).join('，'));
  const [form, setForm] = useState<Omit<TaskInput, 'tags' | 'subtasks'>>({
    title: task?.title ?? initialTitle ?? '',
    description: task?.description ?? '',
    category: task?.category ?? '工作',
    priority: task?.priority ?? 'medium',
    status: task?.status ?? 'todo',
    due_date: task?.due_date ?? todayStr(),
    estimated_minutes: task?.estimated_minutes ?? null,
    goal_id: task?.goal_id ?? null,
    image_url: task?.image_url ?? null,
  });
  const [subtasks, setSubtasks] = useState<SubtaskInput[]>([]);
  const [subtaskDraft, setSubtaskDraft] = useState('');

  // 编辑时拉取已有子任务填充
  const { data: existingSubs } = useQuery({
    queryKey: ['subtasks', task?.id],
    queryFn: () => fetchSubtasks(task!.id),
    enabled: !!task,
  });
  useEffect(() => {
    if (existingSubs && subtasks.length === 0) {
      setSubtasks(existingSubs.map((s) => ({ title: s.title, done: s.done })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingSubs]);

  const { data: goals } = useQuery({ queryKey: ['goals', ''], queryFn: () => fetchGoals() });

  const mutation = useMutation({
    mutationFn: (input: TaskInput) => (task ? updateTask(task.id, input) : createTask(input)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['stats'] });
      queryClient.invalidateQueries({ queryKey: ['goals'] });
      onClose();
    },
    onError: (e: Error) => setError(e.message),
  });

  const addSubtask = () => {
    const t = subtaskDraft.trim();
    if (!t || subtasks.length >= 50) return;
    setSubtasks([...subtasks, { title: t, done: false }]);
    setSubtaskDraft('');
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      setError('请填写标题');
      return;
    }
    setError('');
    const tags = tagDraft
      .split(/[,，\s]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);
    mutation.mutate({ ...form, tags, subtasks: subtasks.filter((s) => s.title.trim()) });
  };

  return (
    <Modal title={task ? '编辑任务' : '新建任务'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-2.5">
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-500">标题 *</label>
          <input
            autoFocus
            className={inputCls}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="要做什么？"
          />
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="block text-xs font-medium text-zinc-500">描述</label>
            <ImageInput value={form.image_url} onChange={(v) => setForm({ ...form, image_url: v })} />
          </div>
          <textarea
            className={`${inputCls} h-14 resize-none`}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="补充说明（可选；可 Ctrl+V 粘贴截图作为任务配图）"
          />
        </div>
        {/* 属性网格：紧凑四列两行（800px 矮屏友好） */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-500">分类</label>
            <GlassSelect
              value={form.category}
              onChange={(v) => setForm({ ...form, category: v as TaskInput['category'] })}
              options={TASK_CATEGORIES.map((c) => ({ value: c, label: c, badgeCls: CATEGORY_META[c].chip }))}
              testId="task-form-category"
              ariaLabel="分类"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-500">优先级</label>
            <GlassSelect
              value={form.priority}
              onChange={(v) => setForm({ ...form, priority: v as TaskInput['priority'] })}
              options={TASK_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p], dot: PRIORITY_DOT[p] }))}
              testId="task-form-priority"
              ariaLabel="优先级"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-500">截止日期</label>
            <input
              type="date"
              className={inputCls}
              value={form.due_date ?? ''}
              onChange={(e) => setForm({ ...form, due_date: e.target.value || null })}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-500">时长（分钟）</label>
            <input
              type="number"
              min={0}
              step={5}
              className={inputCls}
              value={form.estimated_minutes ?? ''}
              onChange={(e) =>
                setForm({ ...form, estimated_minutes: e.target.value === '' ? null : Number(e.target.value) })
              }
              placeholder="如 45"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-500">关联目标</label>
            <GlassSelect
              value={form.goal_id != null ? String(form.goal_id) : ''}
              onChange={(v) => setForm({ ...form, goal_id: v ? Number(v) : null })}
              options={[
                { value: '', label: '不关联' },
                ...(goals ?? []).map((g) => ({ value: String(g.id), label: g.title })),
              ]}
              testId="task-form-goal"
              ariaLabel="关联目标"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-500">状态</label>
            <GlassSelect
              value={form.status}
              onChange={(v) => setForm({ ...form, status: v as TaskInput['status'] })}
              options={TASK_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s], badgeCls: STATUS_BADGE[s] }))}
              testId="task-form-status"
              ariaLabel="状态"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-500">标签（点击快选或输入自定义，最多 8 个）</label>
          <div className="mb-1.5 flex flex-wrap gap-1.5">
            {PRESET_TAGS.map((t) => {
              const parts = tagDraft.split(/[,，\s]+/).filter(Boolean);
              const active = parts.includes(t);
              const full = parts.length >= 8 && !active;
              return (
                <button
                  type="button"
                  key={t}
                  disabled={full}
                  onClick={() => {
                    if (active) {
                      // 取消：从 tagDraft 中移除该词
                      const next = parts.filter((p) => p !== t).join('，');
                      setTagDraft(next);
                    } else {
                      const next = [...parts, t].join('，');
                      setTagDraft(next);
                    }
                  }}
                  className={`rounded-full px-2.5 py-1 text-xs transition-colors ${
                    active
                      ? 'bg-rose-500 font-medium text-rose-fg'
                      : 'text-zinc-500 ring-1 ring-inset ring-black/[0.08] hover:text-rose-600 hover:ring-rose-400/40 disabled:opacity-40 dark:text-zinc-400 dark:ring-white/[0.1] dark:hover:text-rose-400'
                  }`}
                >
                  {t}
                </button>
              );
            })}
          </div>
          <input
            className={inputCls}
            value={tagDraft}
            onChange={(e) => setTagDraft(e.target.value)}
            placeholder="自定义标签，逗号分隔"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-500">子任务清单</label>
          <div className="space-y-1.5">
            {subtasks.map((s, i) => (
              <div key={i} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSubtasks(subtasks.map((x, j) => (j === i ? { ...x, done: !x.done } : x)))}
                  className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
                    s.done ? 'border-rose-500 bg-rose-500 text-rose-fg' : 'border-zinc-300 dark:border-zinc-600'
                  }`}
                  aria-label="切换子任务完成"
                >
                  {s.done && <span className="text-[10px]">✓</span>}
                </button>
                <input
                  className={`${inputCls} flex-1`}
                  value={s.title}
                  onChange={(e) =>
                    setSubtasks(subtasks.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))
                  }
                />
                <button
                  type="button"
                  onClick={() => setSubtasks(subtasks.filter((_, j) => j !== i))}
                  className="shrink-0 rounded-md px-1.5 text-xs text-zinc-400 hover:bg-black/[0.05] hover:text-red-400 dark:hover:bg-white/[0.06]"
                  aria-label="删除子任务"
                >
                  ✕
                </button>
              </div>
            ))}
            <div className="flex gap-2">
              <input
                className={`${inputCls} flex-1`}
                value={subtaskDraft}
                onChange={(e) => setSubtaskDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addSubtask();
                  }
                }}
                placeholder="添加子任务，回车确认"
              />
              <button
                type="button"
                onClick={addSubtask}
                className="shrink-0 rounded-lg bg-black/[0.035] px-3 text-sm text-zinc-500 transition-colors hover:bg-black/[0.06] dark:bg-white/[0.05] dark:text-zinc-300 dark:hover:bg-white/[0.08]"
              >
                添加
              </button>
            </div>
          </div>
        </div>

        {error && <p className="text-xs text-red-500">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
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
            {mutation.isPending ? '保存中…' : '保存'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
