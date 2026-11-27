/**
 * 今日工资算法（移植自 feiyuaq/niuma 的 Engine.cs）
 *
 * 口径与原版一致：
 *  - 一天内按「上班 → 午休 → 下班」划分计薪区间，只对区间重叠部分计薪
 *  - 日薪 / 月薪（月薪 ÷ 月计薪天数）换算成「元/秒」
 *  - 加班时段按 overtimeRate 倍率额外累加
 *  - 本月累计 = 本月已过工作日 × 日薪 + 今日已赚
 */

export type SalaryMode = 'daily' | 'monthly';

export type WorkState = 'restDay' | 'beforeWork' | 'working' | 'lunch' | 'afterWork' | 'overtime';

export interface SalaryConfig {
  enabled: boolean;
  mode: SalaryMode;
  amount: number;
  monthDays: number;
  startTime: string;
  endTime: string;
  lunchEnabled: boolean;
  lunchStart: string;
  lunchEnd: string;
  /** 0 = 周日 … 6 = 周六 */
  workDays: number[];
  payDay: number;
  overtime: boolean;
  overtimeRate: number;
  currency: string;
  decimals: number;
  wishlist: string;
  quotes: string;
  /** 卡片在窗口内的相对位置（0..1），null 表示默认位置（猫头上方居中） */
  cardX?: number | null;
  cardY?: number | null;
}

export interface SalarySnapshot {
  state: WorkState;
  earned: number;
  speed: number;
  dailyPay: number;
  hourlyPay: number;
  paidSeconds: number;
  paidElapsed: number;
  overtimeSeconds: number;
  secondsToNext: number;
  progress: number;
  monthEarned: number;
  daysToPayDay: number;
  wishText: string;
  quote: string;
}

export const DEFAULT_SALARY: SalaryConfig = {
  enabled: true,
  mode: 'daily',
  amount: 300,
  monthDays: 21.75,
  startTime: '10:00',
  endTime: '19:00',
  lunchEnabled: false,
  lunchStart: '12:00',
  lunchEnd: '13:00',
  workDays: [1, 2, 3, 4, 5],
  payDay: 10,
  overtime: false,
  overtimeRate: 1.5,
  currency: '¥',
  decimals: 5,
  wishlist:
    '一瓶可乐=3\n一个煎饼果子=8\n一杯奶茶=15\n一份猪脚饭=22\n一杯咖啡=30\n一张电影票=45\n一件T恤=79\n一顿火锅=120\n一双球鞋=399',
  quotes:
    '摸鱼不是偷懒，是在给老板省电。\n工资不多，但每一秒都在到账。\n上班是为了下班，下班是为了明天还能上班。\n今天的你，又为老板的新车贡献了一个轮毂。\n别慌，钱在路上，人在工位。\n带薪如厕，是打工人最后的倔强。\n只要我不努力，老板就过不上他想要的生活。\n工作是老板的，命是自己的。\n再坚持一下，离下班又近了一秒。\n今日份的牛马已上线，正在稳定产出。',
  cardX: null,
  cardY: null,
};

interface Schedule {
  start: number;
  end: number;
  lunchStart: number;
  lunchEnd: number;
  hasLunch: boolean;
}

const DAY_SECONDS = 86400;

function parseTime(raw: string | undefined, fallbackSeconds: number): number {
  if (!raw) return fallbackSeconds;
  const parts = raw.trim().replace('：', ':').split(':');
  if (parts.length !== 2) return fallbackSeconds;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return fallbackSeconds;
  if (h < 0 || h > 23 || m < 0 || m > 59) return fallbackSeconds;
  return h * 3600 + m * 60;
}

function overlap(from: number, to: number, t: number): number {
  return Math.max(0, Math.min(to, t) - from);
}

function getSchedule(cfg: SalaryConfig): Schedule {
  let start = parseTime(cfg.startTime, 10 * 3600);
  let end = parseTime(cfg.endTime, 19 * 3600);
  if (end <= start) end = start + 1;

  let lunchStart = 0;
  let lunchEnd = 0;
  let hasLunch = false;
  if (cfg.lunchEnabled) {
    lunchStart = Math.max(start, parseTime(cfg.lunchStart, 12 * 3600));
    lunchEnd = Math.min(end, parseTime(cfg.lunchEnd, 13 * 3600));
    hasLunch = lunchEnd > lunchStart && lunchEnd - lunchStart < end - start;
  }
  return { start, end, lunchStart, lunchEnd, hasLunch };
}

function paidUntil(sc: Schedule, t: number): number {
  let v = Math.min(overlap(sc.start, sc.end, t), sc.end - sc.start);
  if (sc.hasLunch) {
    v -= Math.min(overlap(sc.lunchStart, sc.lunchEnd, t), sc.lunchEnd - sc.lunchStart);
  }
  return Math.max(0, v);
}

export function dailyPayOf(cfg: SalaryConfig): number {
  if (cfg.mode === 'monthly') {
    return cfg.monthDays > 0 ? cfg.amount / cfg.monthDays : 0;
  }
  return cfg.amount;
}

export function isWorkDay(cfg: SalaryConfig, date: Date): boolean {
  return (cfg.workDays ?? []).includes(date.getDay());
}

interface WishItem {
  name: string;
  price: number;
}

function parseWishlist(raw: string): WishItem[] {
  const list: WishItem[] = [];
  for (const line of (raw ?? '').split('\n')) {
    const text = line.trim().replace('＝', '=');
    const idx = text.lastIndexOf('=');
    if (idx <= 0) continue;
    const price = Number(text.slice(idx + 1).trim());
    if (Number.isFinite(price) && price > 0) {
      list.push({ name: text.slice(0, idx).trim(), price });
    }
  }
  list.sort((a, b) => a.price - b.price);
  return list;
}

function parseQuotes(raw: string): string[] {
  return (raw ?? '')
    .split('\n')
    .map((q) => q.trim())
    .filter((q) => q.length > 0);
}

export function formatDuration(totalSeconds: number, withSeconds: boolean): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (withSeconds) {
    if (h > 0) return `${h}小时${String(m).padStart(2, '0')}分${String(s).padStart(2, '0')}秒`;
    if (m > 0) return `${m}分${String(s).padStart(2, '0')}秒`;
    return `${s}秒`;
  }
  if (h > 0) return `${h} 小时 ${m} 分`;
  if (m > 0) return `${m} 分钟`;
  return '不到 1 分钟';
}

function wishText(cfg: SalaryConfig, snap: SalarySnapshot): string {
  const items = parseWishlist(cfg.wishlist);
  if (items.length === 0) return '';

  let best: string | null = null;
  let next: WishItem | null = null;
  for (const item of items) {
    if (item.price <= snap.earned) {
      best = item.name;
    } else {
      next = item;
      break;
    }
  }

  let bestOfDay: string | null = null;
  for (const item of items) {
    if (item.price <= snap.dailyPay) bestOfDay = item.name;
  }

  const remaining = Math.max(0, snap.paidSeconds - snap.paidElapsed);

  switch (snap.state) {
    case 'restDay':
      return '休息日，花钱的事交给明天的自己。';
    case 'beforeWork':
      return bestOfDay ? `今天搬完砖，能换${bestOfDay}。` : '今天也是为梦想窝囊的一天。';
    case 'working':
    case 'lunch':
    case 'overtime': {
      if (next && snap.speed > 0) {
        const need = (next.price - snap.earned) / snap.speed;
        if (snap.state === 'overtime' || need <= remaining) {
          return `再过 ${formatDuration(need, false)}，${next.name}就赚回来了。`;
        }
      }
      if (best) return `今天已经赚到${best}了，稳住。`;
      if (next) return `离${next.name}还差 ${cfg.currency}${(next.price - snap.earned).toFixed(2)}。`;
      return '';
    }
    default:
      return best ? `今天赚到了${best}，收工！` : '今天收工，辛苦了。';
  }
}

function monthEarnedOf(cfg: SalaryConfig, now: Date, todayEarned: number): number {
  const daily = dailyPayOf(cfg);
  let sum = 0;
  const cursor = new Date(now.getFullYear(), now.getMonth(), 1);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  while (cursor < today) {
    if (isWorkDay(cfg, cursor)) sum += daily;
    cursor.setDate(cursor.getDate() + 1);
  }
  return sum + todayEarned;
}

function daysToPayDayOf(cfg: SalaryConfig, now: Date): number {
  const payDay = Math.min(31, Math.max(1, Math.floor(cfg.payDay) || 1));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysInThisMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  let target = new Date(now.getFullYear(), now.getMonth(), Math.min(payDay, daysInThisMonth));
  if (target < today) {
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const daysInNextMonth = new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0).getDate();
    target = new Date(nextMonth.getFullYear(), nextMonth.getMonth(), Math.min(payDay, daysInNextMonth));
  }
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

export function computeSalary(cfg: SalaryConfig, now: Date = new Date()): SalarySnapshot {
  const sc = getSchedule(cfg);
  const t =
    now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + now.getMilliseconds() / 1000;

  const dailyPay = dailyPayOf(cfg);
  const paidSeconds = paidUntil(sc, DAY_SECONDS);
  const rate = paidSeconds > 0 ? dailyPay / paidSeconds : 0;

  const snap: SalarySnapshot = {
    state: 'restDay',
    earned: 0,
    speed: 0,
    dailyPay,
    hourlyPay: rate * 3600,
    paidSeconds,
    paidElapsed: 0,
    overtimeSeconds: 0,
    secondsToNext: 0,
    progress: 0,
    monthEarned: 0,
    daysToPayDay: daysToPayDayOf(cfg, now),
    wishText: '',
    quote: '',
  };

  const quotes = parseQuotes(cfg.quotes);
  if (quotes.length > 0) {
    // 与 niuma 一致：每 10 分钟轮换一条
    const slot = Math.floor(now.getTime() / 600000);
    snap.quote = quotes[slot % quotes.length];
  }

  if (!isWorkDay(cfg, now)) {
    snap.state = 'restDay';
    snap.monthEarned = monthEarnedOf(cfg, now, 0);
    snap.wishText = wishText(cfg, snap);
    return snap;
  }

  snap.paidElapsed = paidUntil(sc, t);
  snap.earned = rate * snap.paidElapsed;
  snap.progress = paidSeconds > 0 ? snap.paidElapsed / paidSeconds : 0;

  if (t < sc.start) {
    snap.state = 'beforeWork';
    snap.secondsToNext = sc.start - t;
  } else if (sc.hasLunch && t >= sc.lunchStart && t < sc.lunchEnd) {
    snap.state = 'lunch';
    snap.secondsToNext = sc.lunchEnd - t;
  } else if (t < sc.end) {
    snap.state = 'working';
    snap.speed = rate;
    snap.secondsToNext = sc.end - t;
  } else if (cfg.overtime) {
    snap.state = 'overtime';
    snap.overtimeSeconds = t - sc.end;
    snap.speed = rate * cfg.overtimeRate;
    snap.earned += snap.overtimeSeconds * snap.speed;
  } else {
    snap.state = 'afterWork';
  }

  snap.monthEarned = monthEarnedOf(cfg, now, snap.earned);
  snap.wishText = wishText(cfg, snap);
  return snap;
}

export function formatCountdown(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function stateLabel(state: WorkState): string {
  switch (state) {
    case 'restDay':
      return '休息日';
    case 'beforeWork':
      return '还没上班';
    case 'working':
      return '上班中';
    case 'lunch':
      return '午休中';
    case 'overtime':
      return '加班中';
    case 'afterWork':
      return '已下班';
    default:
      return '';
  }
}
