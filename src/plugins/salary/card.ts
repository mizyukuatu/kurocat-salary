import type { PluginContext } from '../types';
import {
  computeSalary,
  formatCountdown,
  stateLabel,
  type SalaryConfig,
  type SalarySnapshot,
} from './engine';

const CARD_CLASS = 'kuro-salary-card';
const DRAG_THRESHOLD_PX = 3;

export interface SalaryCardBridge {
  /** 当前生效的配置（由插件状态提供） */
  getConfig(): SalaryConfig;
  /** 拖拽结束后把新位置写回插件配置 */
  savePos(x: number, y: number): void;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  origX: number;
  origY: number;
  moved: boolean;
}

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

/** 宿主是否处于钓鱼模式（窗口顶部出现钓鱼控制栏，猫会上移到水边） */
export function isHostFishing(): boolean {
  const bar = document.getElementById('fishing-top-bar');
  return Boolean(bar && !bar.classList.contains('hidden'));
}

/** 默认让开皇冠/耳朵的高度 */
const DEFAULT_TOP = 24;

/**
 * 顶部还可能有 AI 状态气泡（思考中、费用、打字中…），贴着窗口顶会被它压住。
 * 返回气泡底边，让工资条排到它下面；没有气泡时回到默认高度。
 */
function resolveOverlayTop(): number {
  const bubble = document.getElementById('agent-bubble');
  if (bubble && !bubble.classList.contains('hidden')) {
    const r = bubble.getBoundingClientRect();
    if (r.height > 4 && r.bottom > 0) {
      return Math.round(r.bottom) + 6;
    }
  }
  return DEFAULT_TOP;
}

export function createSalaryCard(ctx: PluginContext, bridge: SalaryCardBridge) {
  let open = false;
  let expanded = false;
  let rafId = 0;
  let hideTimer = 0;
  let drag: DragState | null = null;

  // ---------- DOM ----------
  const root = h('div', `${CARD_CLASS} kuro-hidden`);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', '今日工资');

  const closeBtn = h('button', 'kuro-salary-close', '×');
  closeBtn.type = 'button';
  closeBtn.title = '关闭';

  // 上下微调：顶上有 AI 气泡或皇冠时，靠它把卡片挪开
  const upBtn = h('button', 'kuro-salary-shift', '↑');
  upBtn.type = 'button';
  upBtn.dataset.dir = '-1';
  upBtn.title = '上移';
  const downBtn = h('button', 'kuro-salary-shift', '↓');
  downBtn.type = 'button';
  downBtn.dataset.dir = '1';
  downBtn.title = '下移';

  const main = h('div', 'kuro-salary-main');
  const amountRow = h('div', 'kuro-salary-amount');
  const curEl = h('span', 'kuro-salary-cur', '¥');
  const valEl = h('span', 'kuro-salary-val', '0.00000');
  amountRow.append(curEl, valEl);

  const subRow = h('div', 'kuro-salary-sub');
  const stateEl = h('span', 'kuro-salary-state', '上班中');
  const dotEl = h('span', 'kuro-salary-dot', '·');
  const countdownEl = h('span', 'kuro-salary-countdown', '--:--');
  const hintEl = h('span', 'kuro-salary-hint', '展开▾');
  subRow.append(stateEl, dotEl, countdownEl, hintEl);

  const barWrap = h('div', 'kuro-salary-bar');
  const barFill = h('i');
  barWrap.append(barFill);
  main.append(amountRow, subRow, barWrap);

  const detail = h('div', 'kuro-salary-detail kuro-hidden');
  const grid = h('div', 'kuro-salary-grid');
  const cell = (label: string) => {
    const box = h('div', 'kuro-salary-cell');
    const labelEl = h('span', undefined, label);
    const valueEl = h('b', undefined, '—');
    box.append(labelEl, valueEl);
    grid.append(box);
    return valueEl;
  };
  const hourlyEl = cell('时薪');
  const monthEl = cell('本月累计');
  const paydayEl = cell('距发薪日');
  const dailyEl = cell('今日日薪');
  const wishEl = h('div', 'kuro-salary-wish');
  const quoteEl = h('div', 'kuro-salary-quote');
  detail.append(grid, wishEl, quoteEl);

  root.append(closeBtn, upBtn, downBtn, main, detail);
  document.body.appendChild(root);

  // ---------- 渲染 ----------
  function render(): void {
    const cfg = bridge.getConfig();
    const snap: SalarySnapshot = computeSalary(cfg);

    curEl.textContent = cfg.currency || '¥';
    const digits = Math.min(6, Math.max(0, Math.floor(cfg.decimals || 0)));
    valEl.textContent = (Number.isFinite(snap.earned) ? snap.earned : 0).toFixed(digits);
    stateEl.textContent = stateLabel(snap.state);
    stateEl.dataset.state = snap.state;

    switch (snap.state) {
      case 'beforeWork':
        countdownEl.textContent = `距上班 ${formatCountdown(snap.secondsToNext)}`;
        break;
      case 'working':
        countdownEl.textContent = `距下班 ${formatCountdown(snap.secondsToNext)}`;
        break;
      case 'lunch':
        countdownEl.textContent = `午休还剩 ${formatCountdown(snap.secondsToNext)}`;
        break;
      case 'overtime':
        countdownEl.textContent = `已加班 ${formatCountdown(snap.overtimeSeconds)}`;
        break;
      default:
        countdownEl.textContent = snap.state === 'restDay' ? '今天不用搬砖' : '今天已收工';
        break;
    }

    barFill.style.width = `${Math.min(100, Math.max(0, snap.progress * 100)).toFixed(2)}%`;

    if (!expanded) return;
    const cur = cfg.currency || '¥';
    hourlyEl.textContent = `${cur}${snap.hourlyPay.toFixed(2)}`;
    monthEl.textContent = `${cur}${snap.monthEarned.toFixed(2)}`;
    paydayEl.textContent = `${snap.daysToPayDay} 天`;
    dailyEl.textContent = `${cur}${snap.dailyPay.toFixed(2)}`;
    wishEl.textContent = snap.wishText;
    wishEl.style.display = snap.wishText ? '' : 'none';
    quoteEl.textContent = snap.quote ? `「${snap.quote}」` : '';
    quoteEl.style.display = snap.quote ? '' : 'none';
  }

  // 钓鱼模式：宿主会在窗口顶部铺一条钓鱼控制栏，猫也会上移到水边。
  // 这时工资卡继续贴顶就会压在钓竿和小猫身上，所以整体淡出，钓完自动回来。
  let fishingMuted = false;

  function syncFishingMute(): void {
    const fishing = isHostFishing();
    if (fishing === fishingMuted) return;
    fishingMuted = fishing;
    if (fishing) {
      root.classList.add('kuro-fishing-mute');
      // 让出鼠标区域，别挡住钓鱼操作
      ctx.setOverlayBounds(null);
    } else {
      root.classList.remove('kuro-fishing-mute');
      if (open) {
        syncBounds();
        clampIntoView();
      }
    }
  }

  let lastAutoTop = -1;

  /** 没被用户拖过时，跟着 AI 气泡的高度自动上下挪 */
  function syncAutoPos(): void {
    const cfgNow = bridge.getConfig();
    const hasSaved = typeof cfgNow.cardX === 'number' && typeof cfgNow.cardY === 'number';
    if (hasSaved) return;
    const target = resolveOverlayTop();
    if (target === lastAutoTop) return;
    lastAutoTop = target;
    applyPos();
  }

  function loop(): void {
    if (!open) return;
    syncFishingMute();
    syncAutoPos();
    render();
    rafId = requestAnimationFrame(loop);
  }

  // ---------- 浮层可交互区域 ----------
  function syncBounds(): void {
    if (!open) {
      ctx.setOverlayBounds(null);
      return;
    }
    const rect = root.getBoundingClientRect();
    const w = window.innerWidth || 1;
    const h2 = window.innerHeight || 1;
    if (rect.width <= 0 || rect.height <= 0) {
      ctx.setOverlayBounds(null);
      return;
    }
    ctx.setOverlayBounds([
      Math.max(0, Math.min(1, rect.left / w)),
      Math.max(0, Math.min(1, rect.top / h2)),
      Math.max(0, Math.min(1, rect.right / w)),
      Math.max(0, Math.min(1, rect.bottom / h2)),
    ]);
  }

  /**
   * 统一用 left/top 像素定位（不用 transform 居中）：
   * 有保存位置就按归一化值还原，否则默认「水平居中 + 距顶 6px」。
   * 这样拖动时不会出现「内联 left 与 CSS transform 叠加导致卡片跑出窗口」的问题。
   */
  function applyPos(): void {
    const rect = root.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const w = window.innerWidth || 1;
    const h2 = window.innerHeight || 1;
    const cfg = bridge.getConfig();
    const hasPos =
      typeof cfg.cardX === 'number' &&
      typeof cfg.cardY === 'number' &&
      Number.isFinite(cfg.cardX) &&
      Number.isFinite(cfg.cardY);
    const x = hasPos ? (cfg.cardX as number) * w : (w - rect.width) / 2;
    // 默认贴死窗口上沿：猫耳上方留白最少，卡片不再压到耳朵
    const y = hasPos ? (cfg.cardY as number) * h2 : resolveOverlayTop();
    root.style.left = `${Math.max(0, Math.min(w - rect.width, x))}px`;
    root.style.top = `${Math.max(0, Math.min(h2 - rect.height, y))}px`;
  }

  /** 手动上/下挪卡片，并把位置存下来（手动优先于自动避让） */
  function shiftCardBy(dy: number): void {
    const host = root.parentElement;
    if (!host) return;
    const h2 = host.clientHeight;
    const w = host.clientWidth;
    const rect = root.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    const curTop = rect.top - hostRect.top;
    const maxTop = Math.max(0, h2 - rect.height);
    const nextTop = Math.max(0, Math.min(maxTop, curTop + dy));
    root.style.top = `${nextTop}px`;
    bridge.savePos((rect.left - hostRect.left) / w, nextTop / h2);
  }

  function clampIntoView(): void {
    const rect = root.getBoundingClientRect();
    const w = window.innerWidth || 1;
    const h2 = window.innerHeight || 1;
    root.style.left = `${Math.max(0, Math.min(w - rect.width, rect.left))}px`;
    root.style.top = `${Math.max(0, Math.min(h2 - rect.height, rect.top))}px`;
  }

  function toggleExpand(force?: boolean): void {
    const next = force ?? !expanded;
    if (next === expanded) return;
    expanded = next;
    detail.classList.toggle('kuro-hidden', !next);
    hintEl.textContent = next ? '收起▴' : '展开▾';
    if (open) {
      render();
      requestAnimationFrame(() => {
        clampIntoView();
        syncBounds();
      });
    }
  }

  // ---------- 显隐 ----------
  function show(): void {
    if (open) return;
    open = true;
    window.clearTimeout(hideTimer);
    render();
    root.classList.remove('kuro-hidden');
    // 同步加 kuro-show，不用 rAF 排队：窗口失焦时 rAF 可能被节流，
    // 那样状态会变成「open=true 但元素还透明」，再点就只会走 hide 分支。
    void root.offsetWidth; // 强制重排，让 transition 从隐藏态起算
    root.classList.add('kuro-show');
    applyPos();
    syncBounds();
    syncFishingMute();
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  }

  function hide(): void {
    if (!open) return;
    open = false;
    cancelAnimationFrame(rafId);
    root.classList.remove('kuro-show');
    ctx.setOverlayBounds(null);
    hideTimer = window.setTimeout(() => {
      if (!open) {
        root.classList.add('kuro-hidden');
        toggleExpand(false);
      }
    }, 170);
  }

  function toggle(): void {
    if (open) hide();
    else show();
  }

  // ---------- 交互 ----------
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    hide();
  });

  // 拖动期间放开整个窗口，避免鼠标离开卡片矩形后整窗被 click-through 穿透、丢掉 pointerup
  const FULL_WINDOW: [number, number, number, number] = [0, 0, 1, 1];

  root.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('.kuro-salary-close')) return;

    const shiftBtn = (event.target as HTMLElement).closest<HTMLElement>('.kuro-salary-shift');
    if (shiftBtn) {
      event.stopPropagation();
      shiftCardBy(Number(shiftBtn.dataset.dir) * 18);
      return;
    }
    const rect = root.getBoundingClientRect();
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origX: rect.left,
      origY: rect.top,
      moved: false,
    };
    try {
      root.setPointerCapture(event.pointerId);
    } catch {
      /* 不支持 capture 时退化为 window 监听（下面已处理） */
    }
    ctx.setOverlayBounds(FULL_WINDOW);
    event.preventDefault();
    event.stopPropagation();
  });

  window.addEventListener(
    'pointermove',
    (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      drag.moved = true;
      root.classList.add('kuro-dragging');
      // 拖动期间每次移动都重申"整个窗口可交互"：
      // 只要有一帧被别的 syncBounds 覆盖回卡片矩形，鼠标移出卡片就会被
      // click-through 穿透到桌面，拖拽当场断掉（表现为"只能在小框里挪"）。
      ctx.setOverlayBounds(FULL_WINDOW);
      const rect = root.getBoundingClientRect();
      const w = window.innerWidth || 1;
      const h2 = window.innerHeight || 1;
      root.style.left = `${Math.max(0, Math.min(w - rect.width, drag.origX + dx))}px`;
      root.style.top = `${Math.max(0, Math.min(h2 - rect.height, drag.origY + dy))}px`;
    },
    true,
  );

  function finishDrag(event: PointerEvent): void {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const moved = drag.moved;
    drag = null;
    root.classList.remove('kuro-dragging');
    try {
      root.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }

    if (moved) {
      const rect = root.getBoundingClientRect();
      const w = window.innerWidth || 1;
      const h2 = window.innerHeight || 1;
      bridge.savePos(
        Math.max(0, Math.min(1, rect.left / w)),
        Math.max(0, Math.min(1, rect.top / h2)),
      );
      // 用刚保存的归一化值重新贴位，避免 left 与配置出现半像素级偏差
      applyPos();
    } else {
      toggleExpand();
    }
    syncBounds();
  }

  window.addEventListener('pointerup', finishDrag, true);
  window.addEventListener('pointercancel', finishDrag, true);

  // 窗口尺寸/缩放变化后重新贴边，避免卡片留在可视区外
  window.addEventListener('resize', () => {
    if (!open) return;
    clampIntoView();
    syncBounds();
  });

  return {
    toggle,
    show,
    hide,
    isOpen: () => open,
    /** 配置被外部改动（菜单里改参数 / 重置位置）后调用 */
    refresh(): void {
      if (!open) return;
      applyPos();
      render();
      syncBounds();
    },
  };
}
