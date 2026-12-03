import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { inputCls, selectCls } from '../lib/ui';

/**
 * 玻璃风自定义下拉（替换全站原生 <select>）。
 * 三个关键设计（别退化回简单实现）：
 * 1. 定位：createPortal + fixed z-[60]——Modal body 是 overflow-y-auto 会裁切
 *    absolute 面板，Modal 遮罩 z-50 也会盖住 z-20；打开时按触发器 rect 计算，
 *    向下优先、视口底部放不下翻向上、左右 clamp，useLayoutEffect 按面板实际
 *    尺寸二次校正；打开期间外部滚动/缩放直接关闭（位置必然陈旧，关闭比错位
 *    跟随干净）。
 * 2. Esc 拦截：Modal 的 Esc 是 window 冒泡监听，这里挂 window keydown capture
 *    并 stopPropagation——capture 先于 bubble，保证只关下拉不连带关掉表单。
 * 3. 外部关闭双 ref：面板 portal 到 body 后选项不在触发器子树内，必须
 *    triggerRef + panelRef 两个都判断，否则一打开就误关。
 */

export interface GlassSelectOption {
  /** '' 是合法普通选项（"不关联"/"全部状态"哨兵），不做特判 */
  value: string;
  label: string;
  /** 优先级圆点色类（PRIORITY_DOT），触发器与选项行都会渲染 */
  dot?: string;
  /** 分类/状态徽章 chip 类（CATEGORY_META / STATUS_BADGE），选项行内渲染 */
  badgeCls?: string;
}

interface GlassSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: GlassSelectOption[];
  size?: 'form' | 'filter' | 'inline';
  testId?: string;
  /** value 无匹配 label 时的兜底显示 */
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

const TRIGGER_CLS: Record<NonNullable<GlassSelectProps['size']>, string> = {
  form: `${inputCls} flex cursor-pointer items-center gap-2 text-left`,
  filter: `${selectCls} flex cursor-pointer items-center gap-2 text-left`,
  inline:
    'flex cursor-pointer items-center gap-1.5 rounded-md border border-black/[0.08] bg-black/[0.02] px-1.5 py-0.5 text-[11px] text-zinc-600 outline-none transition-colors focus:border-rose-400 dark:border-white/[0.09] dark:bg-white/[0.05] dark:text-zinc-300',
};

const PANEL_CLS =
  'z-[60] overflow-hidden rounded-[14px] border border-black/[0.07] bg-white/[0.94] shadow-[0_2px_6px_rgba(20,12,16,0.08),0_16px_40px_rgba(20,12,16,0.14)] backdrop-blur-2xl backdrop-saturate-150 dark:border-white/[0.06] dark:bg-[#14141a]/[0.94] dark:shadow-[0_2px_6px_rgba(0,0,0,0.4),0_16px_40px_rgba(0,0,0,0.5)]';

export default function GlassSelect({
  value,
  onChange,
  options,
  size = 'form',
  testId,
  placeholder,
  disabled,
  className,
  ariaLabel,
}: GlassSelectProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const [highlight, setHighlight] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);
  const label = selected?.label ?? placeholder ?? options[0]?.label ?? '';

  const openPanel = () => {
    if (disabled || open) return;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const estHeight = Math.min(240, options.length * 36 + 12);
    const width = Math.max(rect.width, 160);
    const top =
      rect.bottom + 6 + estHeight > window.innerHeight - 8
        ? Math.max(8, rect.top - estHeight - 6)
        : rect.bottom + 6;
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
    setPos({ top, left, width });
    setHighlight(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };

  // 面板实际尺寸出来后二次校正（翻转与左右 clamp）
  useLayoutEffect(() => {
    if (!open || !pos || !panelRef.current || !triggerRef.current) return;
    const h = panelRef.current.offsetHeight;
    const w = Math.max(panelRef.current.offsetWidth, 160);
    const rect = triggerRef.current.getBoundingClientRect();
    setPos((p) => {
      if (!p) return p;
      let top = p.top;
      if (p.top + h > window.innerHeight - 8) top = Math.max(8, rect.top - h - 6);
      const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - w - 8));
      return top === p.top && left === p.left && w === p.width ? p : { top, left, width: w };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlight((i) => {
          const n = options.length;
          if (!n) return 0;
          return e.key === 'ArrowDown' ? (i + 1) % n : (i - 1 + n) % n;
        });
      } else if (e.key === 'Enter') {
        // 阻断默认（表单提交）与冒泡，只在下拉内选中
        e.preventDefault();
        e.stopPropagation();
        const opt = options[highlight];
        if (opt) {
          onChange(opt.value);
          setOpen(false);
        }
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        setHighlight(e.key === 'Home' ? 0 : options.length - 1);
      }
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!triggerRef.current?.contains(t) && !panelRef.current?.contains(t)) setOpen(false);
    };
    // 外部滚动/缩放关闭；面板内部滚动（max-h-60 overflow）不算
    const onScroll = (e: Event) => {
      if (panelRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open, options, highlight, onChange]);

  const triggerCls = `${TRIGGER_CLS[size]} ${className ?? ''}`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        data-testid={testId}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openPanel())}
        className={`${triggerCls} ${disabled ? 'cursor-default opacity-60' : ''}`}
      >
        {selected?.dot && <span className={`h-2 w-2 shrink-0 rounded-full ${selected.dot}`} />}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className={`ml-1 shrink-0 text-[10px] text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`}>▼</span>
      </button>
      {open &&
        pos &&
        createPortal(
          <div ref={panelRef} role="listbox" data-testid={testId ? `${testId}-listbox` : undefined} style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width }} className={PANEL_CLS}>
            <div className="max-h-60 overflow-y-auto p-1.5">
              {options.map((o, i) => (
                <div
                  key={o.value}
                  role="option"
                  aria-selected={o.value === value}
                  data-testid={testId ? `${testId}-opt-${o.value}` : undefined}
                  onClick={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                  onMouseEnter={() => setHighlight(i)}
                  className={`flex cursor-pointer items-center gap-2 rounded-[9px] px-2.5 py-2 text-[13px] ${
                    o.value === value
                      ? 'bg-rose-500/[0.16] font-medium text-rose-600 dark:bg-rose-500/15 dark:text-rose-400'
                      : i === highlight
                        ? 'bg-black/[0.05] dark:bg-white/[0.06]'
                        : ''
                  }`}
                >
                  {o.dot && <span className={`h-2 w-2 shrink-0 rounded-full ${o.dot}`} />}
                  {o.badgeCls ? (
                    <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] ${o.badgeCls}`}>{o.label}</span>
                  ) : (
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  )}
                </div>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
