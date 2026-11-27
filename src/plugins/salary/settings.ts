import type { PluginContext } from '../types';
import { DEFAULT_SALARY, type SalaryConfig, type SalaryMode } from './engine';

const PLUGIN_ID = 'salary';

const WORKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function row(label: string): [HTMLDivElement, HTMLDivElement] {
  const wrap = el('div', 'kuro-salary-field');
  const labelEl = el('span', undefined, label);
  const inputWrap = el('div', 'kuro-salary-input-wrap');
  wrap.append(labelEl, inputWrap);
  return [wrap, inputWrap];
}

function section(label: string): HTMLDivElement {
  const wrap = el('div', 'kuro-salary-section');
  wrap.append(el('span', 'kuro-salary-section-label', label));
  return wrap;
}

function toggleItem(label: string, hint?: string): [HTMLButtonElement, HTMLSpanElement] {
  const btn = el('button', 'menu-item kuro-salary-toggle');
  btn.type = 'button';
  btn.append(el('span', undefined, label));
  const check = el('span', 'menu-check', '');
  if (hint) {
    const hintEl = el('span', 'menu-hint', hint);
    btn.append(hintEl);
  }
  btn.append(check);
  return [btn, check];
}

export async function renderSalarySettings(host: HTMLElement, ctx: PluginContext): Promise<void> {
  let cfg: SalaryConfig = { ...DEFAULT_SALARY, ...((await ctx.getConfig<SalaryConfig>(PLUGIN_ID)) ?? {}) };

  const patch = (next: Partial<SalaryConfig>): void => {
    cfg = { ...cfg, ...next };
    void ctx.setConfig(PLUGIN_ID, cfg).catch((err) => {
      console.error('[salary] save failed', err);
    });
  };

  // ---------- 计薪方式 ----------
  host.append(section('计薪方式'));
  const modeRow = el('div', 'kuro-salary-pills');
  const modeButtons: Record<string, HTMLButtonElement> = {};
  for (const [value, label] of [
    ['daily', '日薪'],
    ['monthly', '月薪'],
  ] as [SalaryMode, string][]) {
    const btn = el('button', 'kb-pill', label);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      patch({ mode: value });
      syncAll();
    });
    modeButtons[value] = btn;
    modeRow.append(btn);
  }
  host.append(modeRow);

  // ---------- 金额与时间 ----------
  const amountRow = el('div', 'kuro-salary-fields');
  const [amountWrap, amountInputBox] = row('日薪金额');
  const amountInput = el('input', 'kuro-salary-input');
  amountInput.type = 'number';
  amountInput.min = '0';
  amountInput.step = '1';
  amountInput.inputMode = 'decimal';
  amountInputBox.append(amountInput);
  amountRow.append(amountWrap);

  const [monthDaysWrap, monthDaysBox] = row('月计薪天数');
  const monthDaysInput = el('input', 'kuro-salary-input');
  monthDaysInput.type = 'number';
  monthDaysInput.min = '1';
  monthDaysInput.max = '31';
  monthDaysInput.step = '0.25';
  monthDaysBox.append(monthDaysInput);
  amountRow.append(monthDaysWrap);

  const [startWrap, startBox] = row('上班时间');
  const startInput = el('input', 'kuro-salary-input');
  startInput.type = 'time';
  startBox.append(startInput);
  amountRow.append(startWrap);

  const [endWrap, endBox] = row('下班时间');
  const endInput = el('input', 'kuro-salary-input');
  endInput.type = 'time';
  endBox.append(endInput);
  amountRow.append(endWrap);

  const [payDayWrap, payDayBox] = row('发薪日（每月）');
  const payDayInput = el('input', 'kuro-salary-input');
  payDayInput.type = 'number';
  payDayInput.min = '1';
  payDayInput.max = '31';
  payDayInput.step = '1';
  payDayInput.inputMode = 'numeric';
  payDayBox.append(payDayInput);
  amountRow.append(payDayWrap);
  host.append(amountRow);

  // ---------- 午休 ----------
  host.append(el('div', 'menu-sep'));
  const [lunchToggle, lunchCheck] = toggleItem('午休不计薪');
  host.append(lunchToggle);

  const lunchFields = el('div', 'kuro-salary-fields kuro-salary-fields-nested');
  const [lunchStartWrap, lunchStartBox] = row('午休开始');
  const lunchStartInput = el('input', 'kuro-salary-input');
  lunchStartInput.type = 'time';
  lunchStartBox.append(lunchStartInput);
  lunchFields.append(lunchStartWrap);

  const [lunchEndWrap, lunchEndBox] = row('午休结束');
  const lunchEndInput = el('input', 'kuro-salary-input');
  lunchEndInput.type = 'time';
  lunchEndBox.append(lunchEndInput);
  lunchFields.append(lunchEndWrap);
  host.append(lunchFields);

  lunchToggle.addEventListener('click', () => {
    patch({ lunchEnabled: !cfg.lunchEnabled });
    syncAll();
  });

  // ---------- 工作日 ----------
  const workdaySection = section('工作日');
  host.append(workdaySection);
  const workdayRow = el('div', 'kuro-salary-weekdays');
  const workdayButtons: HTMLButtonElement[] = [];
  for (const day of [1, 2, 3, 4, 5, 6, 0]) {
    const btn = el('button', 'kb-pill', WORKDAY_LABELS[day]);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      const current = cfg.workDays ?? [];
      const next = current.includes(day)
        ? current.filter((d) => d !== day)
        : [...current, day].sort((a, b) => a - b);
      patch({ workDays: next });
      syncAll();
    });
    workdayButtons.push(btn);
    workdayRow.append(btn);
  }
  host.append(workdayRow);

  // ---------- 加班 ----------
  host.append(el('div', 'menu-sep'));
  const [otToggle, otCheck] = toggleItem('下班后按加班计薪');
  host.append(otToggle);

  const otFields = el('div', 'kuro-salary-fields kuro-salary-fields-nested');
  const [otRateWrap, otRateBox] = row('加班倍率');
  const otRateInput = el('input', 'kuro-salary-input');
  otRateInput.type = 'number';
  otRateInput.min = '1';
  otRateInput.max = '10';
  otRateInput.step = '0.1';
  otRateInput.inputMode = 'decimal';
  otRateBox.append(otRateInput);
  otFields.append(otRateWrap);
  host.append(otFields);

  otToggle.addEventListener('click', () => {
    patch({ overtime: !cfg.overtime });
    syncAll();
  });

  // ---------- 显示与位置 ----------
  host.append(el('div', 'menu-sep'));
  const [showToggle, showCheck] = toggleItem('双击小猫显示工资卡');
  host.append(showToggle);
  showToggle.addEventListener('click', () => {
    patch({ enabled: !cfg.enabled });
    syncAll();
  });

  const [resetBtn, resetHint] = toggleItem('重置工资卡位置', '回到猫头上方');
  host.append(resetBtn);
  resetBtn.addEventListener('click', () => {
    patch({ cardX: null, cardY: null });
    resetHint.textContent = '已重置';
    window.setTimeout(() => {
      resetHint.textContent = '回到猫头上方';
    }, 1600);
  });

  host.append(
    el(
      'div',
      'kuro-salary-tip',
      '双击小猫开/关工资卡（单击只是摸猫）。卡片可以直接拖到任意位置，位置会自动记住。改完立即生效。',
    ),
  );

  // ---------- 输入绑定 ----------
  const bindNumber = (
    input: HTMLInputElement,
    apply: (n: number) => void,
    min: number,
    max: number,
  ): void => {
    const commit = (): void => {
      const n = Number(input.value);
      if (Number.isFinite(n) && n >= min && n <= max) apply(n);
      syncAll();
    };
    input.addEventListener('change', commit);
    input.addEventListener('blur', commit);
  };

  const bindTime = (input: HTMLInputElement, apply: (v: string) => void): void => {
    const commit = (): void => {
      const v = input.value.trim();
      if (/^\d{1,2}:\d{2}$/.test(v)) apply(v);
      syncAll();
    };
    input.addEventListener('change', commit);
    input.addEventListener('blur', commit);
  };

  bindNumber(amountInput, (n) => patch({ amount: n }), 0, 10_000_000);
  bindNumber(monthDaysInput, (n) => patch({ monthDays: n }), 1, 31);
  bindNumber(payDayInput, (n) => patch({ payDay: Math.round(n) }), 1, 31);
  bindNumber(otRateInput, (n) => patch({ overtimeRate: n }), 1, 10);
  bindTime(startInput, (v) => patch({ startTime: v }));
  bindTime(endInput, (v) => patch({ endTime: v }));
  bindTime(lunchStartInput, (v) => patch({ lunchStart: v }));
  bindTime(lunchEndInput, (v) => patch({ lunchEnd: v }));

  // ---------- 状态回填 ----------
  function syncAll(): void {
    for (const [value, btn] of Object.entries(modeButtons)) {
      btn.classList.toggle('active', cfg.mode === value);
    }
    // 金额标签随模式变化
    (amountWrap.firstElementChild as HTMLElement).textContent =
      cfg.mode === 'monthly' ? '月薪金额' : '日薪金额';
    monthDaysWrap.classList.toggle('kuro-hidden', cfg.mode !== 'monthly');

    if (document.activeElement !== amountInput) amountInput.value = String(cfg.amount);
    if (document.activeElement !== monthDaysInput) monthDaysInput.value = String(cfg.monthDays);
    if (document.activeElement !== startInput) startInput.value = cfg.startTime;
    if (document.activeElement !== endInput) endInput.value = cfg.endTime;
    if (document.activeElement !== payDayInput) payDayInput.value = String(cfg.payDay);
    if (document.activeElement !== lunchStartInput) lunchStartInput.value = cfg.lunchStart;
    if (document.activeElement !== lunchEndInput) lunchEndInput.value = cfg.lunchEnd;
    if (document.activeElement !== otRateInput) otRateInput.value = String(cfg.overtimeRate);

    lunchCheck.textContent = cfg.lunchEnabled ? '✓' : '';
    lunchFields.classList.toggle('kuro-hidden', !cfg.lunchEnabled);
    otCheck.textContent = cfg.overtime ? '✓' : '';
    otFields.classList.toggle('kuro-hidden', !cfg.overtime);
    showCheck.textContent = cfg.enabled ? '✓' : '';

    const workDays = cfg.workDays ?? [];
    [1, 2, 3, 4, 5, 6, 0].forEach((day, index) => {
      workdayButtons[index].classList.toggle('active', workDays.includes(day));
    });
  }

  syncAll();

  // 菜单窗口可能被复用来回切换 tab，这里暴露一个刷新入口
  host.dataset.pluginReady = '1';
}
