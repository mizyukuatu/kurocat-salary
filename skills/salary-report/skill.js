/* 今日工资 · KuroCat skill
 * 计算口径与桌面版工资条一致：日薪/月薪换算成「元/秒」，按班次与午休累计。
 * 所有参数只写入本技能的隔离存储，纯离线计算。
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'config';

  var DEFAULT_CONFIG = {
    mode: 'monthly',
    amount: 3200,
    monthDays: 21.75,
    startTime: '09:00',
    endTime: '18:00',
    lunchEnabled: true,
    lunchStart: '12:00',
    lunchEnd: '13:00',
    payDay: 10,
    workDays: [1, 2, 3, 4, 5],
    overtime: false,
    overtimeRate: 1.5,
    currency: '¥',
    decimals: 5,
    theme: 'lime',
    wishlist: '一瓶可乐=3\n一个煎饼果子=8\n一杯奶茶=15\n一份猪脚饭=22\n一杯咖啡=30\n一张电影票=45\n一件T恤=79\n一顿火锅=120\n一双球鞋=399',
    quotes: '摸鱼不是偷懒，是在给老板省电。\n工资不多，但每一秒都在到账。\n上班是为了下班，下班是为了明天还能上班。\n今天的你，又为老板的新车贡献了一个轮毂。\n别慌，钱在路上，人在工位。\n带薪如厕，是打工人最后的倔强。\n再坚持一下，离下班又近了一秒。'
  };

  var WEEK_LABELS = ['日', '一', '二', '三', '四', '五', '六'];
  var WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
  var DAY_SECONDS = 86400;

  var state = {
    cfg: null,
    saved: false,
    timer: 0,
    catPose: 'current'
  };

  // ---------- 工具 ----------
  function $(id) {
    return document.getElementById(id);
  }

  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function parseTime(raw, fallback) {
    if (!raw) return fallback;
    var parts = String(raw).trim().replace('：', ':').split(':');
    if (parts.length !== 2) return fallback;
    var h = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    if (isNaN(h) || isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return fallback;
    return h * 3600 + m * 60;
  }

  function overlap(from, to, t) {
    return Math.max(0, Math.min(to, t) - from);
  }

  function formatMoney(value, currency, decimals) {
    var n = Number.isFinite(value) ? value : 0;
    return (currency || '¥') + n.toFixed(Math.min(6, Math.max(0, decimals)));
  }

  function formatDuration(totalSeconds, withSeconds) {
    var sec = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    if (withSeconds) {
      if (h > 0) return h + '小时' + pad2(m) + '分' + pad2(s) + '秒';
      if (m > 0) return m + '分' + pad2(s) + '秒';
      return s + '秒';
    }
    if (h > 0) return h + ' 小时 ' + m + ' 分';
    if (m > 0) return m + ' 分钟';
    return '不到 1 分钟';
  }

  function formatCountdown(totalSeconds) {
    var sec = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    if (h > 0) return h + ':' + pad2(m) + ':' + pad2(s);
    return pad2(m) + ':' + pad2(s);
  }

  function stateLabel(s) {
    if (s === 'restDay') return '休息日';
    if (s === 'beforeWork') return '还没上班';
    if (s === 'working') return '上班中';
    if (s === 'lunch') return '午休中';
    if (s === 'overtime') return '加班中';
    if (s === 'afterWork') return '已下班';
    return '';
  }

  // ---------- 计薪 ----------
  function dailyPayOf(cfg) {
    if (cfg.mode === 'monthly') {
      return cfg.monthDays > 0 ? cfg.amount / cfg.monthDays : 0;
    }
    return cfg.amount;
  }

  function getSchedule(cfg) {
    var start = parseTime(cfg.startTime, 9 * 3600);
    var end = parseTime(cfg.endTime, 18 * 3600);
    if (end <= start) end = start + 1;
    var lunchStart = 0;
    var lunchEnd = 0;
    var hasLunch = false;
    if (cfg.lunchEnabled) {
      lunchStart = Math.max(start, parseTime(cfg.lunchStart, 12 * 3600));
      lunchEnd = Math.min(end, parseTime(cfg.lunchEnd, 13 * 3600));
      hasLunch = lunchEnd > lunchStart && lunchEnd - lunchStart < end - start;
    }
    return { start: start, end: end, lunchStart: lunchStart, lunchEnd: lunchEnd, hasLunch: hasLunch };
  }

  function paidUntil(sc, t) {
    var v = Math.min(overlap(sc.start, sc.end, t), sc.end - sc.start);
    if (sc.hasLunch) {
      v -= Math.min(overlap(sc.lunchStart, sc.lunchEnd, t), sc.lunchEnd - sc.lunchStart);
    }
    return Math.max(0, v);
  }

  function isWorkDay(cfg, date) {
    var days = cfg.workDays || [];
    return days.indexOf(date.getDay()) >= 0;
  }

  function parseWishlist(raw) {
    var list = [];
    var lines = String(raw || '').split('\n');
    for (var i = 0; i < lines.length; i++) {
      var text = lines[i].trim().replace('＝', '=');
      var idx = text.lastIndexOf('=');
      if (idx <= 0) continue;
      var price = parseFloat(text.slice(idx + 1));
      if (isFinite(price) && price > 0) {
        list.push({ name: text.slice(0, idx).trim(), price: price });
      }
    }
    list.sort(function (a, b) {
      return a.price - b.price;
    });
    return list;
  }

  function parseQuotes(raw) {
    var out = [];
    var lines = String(raw || '').split('\n');
    for (var i = 0; i < lines.length; i++) {
      var q = lines[i].trim();
      if (q) out.push(q);
    }
    return out;
  }

  function wishText(cfg, snap) {
    var items = parseWishlist(cfg.wishlist);
    if (!items.length) return '';
    var best = null;
    var next = null;
    for (var i = 0; i < items.length; i++) {
      if (items[i].price <= snap.earned) best = items[i].name;
      else {
        next = items[i];
        break;
      }
    }
    var bestOfDay = null;
    for (var j = 0; j < items.length; j++) {
      if (items[j].price <= snap.dailyPay) bestOfDay = items[j].name;
    }
    var remaining = Math.max(0, snap.paidSeconds - snap.paidElapsed);

    if (snap.state === 'restDay') return '休息日，花钱的事交给明天的自己。';
    if (snap.state === 'beforeWork') {
      return bestOfDay ? '今天搬完砖，能换' + bestOfDay + '。' : '今天也是为梦想窝囊的一天。';
    }
    if (snap.state === 'working' || snap.state === 'lunch' || snap.state === 'overtime') {
      if (next && snap.speed > 0) {
        var need = (next.price - snap.earned) / snap.speed;
        if (snap.state === 'overtime' || need <= remaining) {
          return '再过 ' + formatDuration(need, false) + '，' + next.name + '就赚回来了。';
        }
      }
      if (best) return '今天已经赚到' + best + '了，稳住。';
      if (next) return '离' + next.name + '还差 ' + formatMoney(next.price - snap.earned, cfg.currency, 2) + '。';
      return '';
    }
    return best ? '今天赚到了' + best + '，收工！' : '今天收工，辛苦了。';
  }

  function monthEarnedOf(cfg, now, todayEarned) {
    var daily = dailyPayOf(cfg);
    var sum = 0;
    var cursor = new Date(now.getFullYear(), now.getMonth(), 1);
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    while (cursor < today) {
      if (isWorkDay(cfg, cursor)) sum += daily;
      cursor.setDate(cursor.getDate() + 1);
    }
    return sum + todayEarned;
  }

  function daysToPayDayOf(cfg, now) {
    var payDay = Math.min(31, Math.max(1, Math.floor(cfg.payDay) || 1));
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    var target = new Date(now.getFullYear(), now.getMonth(), Math.min(payDay, dim));
    if (target < today) {
      var nm = new Date(now.getFullYear(), now.getMonth() + 1, 1);
      var dim2 = new Date(nm.getFullYear(), nm.getMonth() + 1, 0).getDate();
      target = new Date(nm.getFullYear(), nm.getMonth(), Math.min(payDay, dim2));
    }
    return Math.round((target.getTime() - today.getTime()) / 86400000);
  }

  function computeSalary(cfg, now) {
    var sc = getSchedule(cfg);
    var t = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + now.getMilliseconds() / 1000;
    var dailyPay = dailyPayOf(cfg);
    var paidSeconds = paidUntil(sc, DAY_SECONDS);
    var rate = paidSeconds > 0 ? dailyPay / paidSeconds : 0;

    var snap = {
      state: 'restDay',
      earned: 0,
      speed: 0,
      dailyPay: dailyPay,
      hourlyPay: rate * 3600,
      paidSeconds: paidSeconds,
      paidElapsed: 0,
      overtimeSeconds: 0,
      secondsToNext: 0,
      progress: 0,
      monthEarned: 0,
      daysToPayDay: daysToPayDayOf(cfg, now),
      wishText: '',
      quote: ''
    };

    var quotes = parseQuotes(cfg.quotes);
    if (quotes.length) {
      var slot = Math.floor(now.getTime() / 600000);
      snap.quote = quotes[slot % quotes.length];
    }

    if (!isWorkDay(cfg, now)) {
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

  // ---------- 渲染 ----------
  function renderMeter() {
    var cfg = state.cfg;
    if (!cfg) return;
    var snap = computeSalary(cfg, new Date());

    $('cur').textContent = cfg.currency || '¥';
    $('amount').textContent = (Number.isFinite(snap.earned) ? snap.earned : 0).toFixed(
      Math.min(6, Math.max(0, cfg.decimals))
    );
    var stateEl = $('state');
    stateEl.textContent = stateLabel(snap.state);
    stateEl.setAttribute('data-state', snap.state);

    var cd = $('countdown');
    if (snap.state === 'beforeWork') cd.textContent = '距上班 ' + formatCountdown(snap.secondsToNext);
    else if (snap.state === 'working') cd.textContent = '距下班 ' + formatCountdown(snap.secondsToNext);
    else if (snap.state === 'lunch') cd.textContent = '午休还剩 ' + formatCountdown(snap.secondsToNext);
    else if (snap.state === 'overtime') cd.textContent = '已加班 ' + formatCountdown(snap.overtimeSeconds);
    else cd.textContent = snap.state === 'restDay' ? '今天不用搬砖' : '今天已收工';

    $('progress').style.width = Math.min(100, Math.max(0, snap.progress * 100)).toFixed(2) + '%';

    $('hourly').textContent = formatMoney(snap.hourlyPay, cfg.currency, 2);
    $('month').textContent = formatMoney(snap.monthEarned, cfg.currency, 2);
    $('payday').textContent = snap.daysToPayDay + ' 天';
    $('daily').textContent = formatMoney(snap.dailyPay, cfg.currency, 2);

    var wishEl = $('wish');
    if (snap.wishText) {
      wishEl.textContent = snap.wishText;
      wishEl.hidden = false;
    } else {
      wishEl.hidden = true;
    }

    var quoteEl = $('quote');
    if (snap.quote) {
      quoteEl.textContent = '「' + snap.quote + '」';
      quoteEl.hidden = false;
    } else {
      quoteEl.hidden = true;
    }
  }

  // ---------- 设置页 ----------
  function buildWeekdays() {
    var wrap = $('weekdays');
    wrap.innerHTML = '';
    WEEK_ORDER.forEach(function (day) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'weekday';
      btn.textContent = WEEK_LABELS[day];
      btn.setAttribute('data-day', String(day));
      btn.addEventListener('click', function () {
        var days = state.cfg.workDays || [];
        var i = days.indexOf(day);
        if (i >= 0) days = days.slice(0, i).concat(days.slice(i + 1));
        else days = days.concat([day]).sort(function (a, b) { return a - b; });
        state.cfg.workDays = days;
        syncForm();
      });
      wrap.appendChild(btn);
    });
  }

  function syncForm() {
    var cfg = state.cfg;
    if (!cfg) return;

    var modeBtns = document.querySelectorAll('.pill[data-mode]');
    for (var i = 0; i < modeBtns.length; i++) {
      modeBtns[i].classList.toggle('active', modeBtns[i].getAttribute('data-mode') === cfg.mode);
    }
    $('amount-label').textContent = cfg.mode === 'monthly' ? '月薪金额' : '日薪金额';
    $('row-monthdays').classList.toggle('hidden', cfg.mode !== 'monthly');

    setValue('in-amount', cfg.amount);
    setValue('in-monthdays', cfg.monthDays);
    setValue('in-start', cfg.startTime);
    setValue('in-end', cfg.endTime);
    setValue('in-payday', cfg.payDay);
    setValue('in-lunchstart', cfg.lunchStart);
    setValue('in-lunchend', cfg.lunchEnd);
    setValue('in-otrate', cfg.overtimeRate);

    $('sw-lunch').setAttribute('aria-pressed', cfg.lunchEnabled ? 'true' : 'false');
    $('row-lunchstart').classList.toggle('hidden', !cfg.lunchEnabled);
    $('row-lunchend').classList.toggle('hidden', !cfg.lunchEnabled);
    $('sw-ot').setAttribute('aria-pressed', cfg.overtime ? 'true' : 'false');
    $('row-otrate').classList.toggle('hidden', !cfg.overtime);

    var textareas = {
      'in-wish': cfg.wishlist,
      'in-quotes': cfg.quotes
    };
    Object.keys(textareas).forEach(function (id) {
      var el = $(id);
      if (document.activeElement !== el) el.value = textareas[id] || '';
    });

    var dayBtns = document.querySelectorAll('.weekday');
    for (var k = 0; k < dayBtns.length; k++) {
      var d = parseInt(dayBtns[k].getAttribute('data-day'), 10);
      dayBtns[k].classList.toggle('active', (cfg.workDays || []).indexOf(d) >= 0);
    }
  }

  function setValue(id, value) {
    var el = $(id);
    if (el && document.activeElement !== el) el.value = String(value);
  }

  function readForm() {
    var cfg = state.cfg;
    var num = function (id, fallback, min, max) {
      var v = parseFloat($(id).value);
      if (!isFinite(v) || v < min || v > max) return fallback;
      return v;
    };
    var time = function (id, fallback) {
      var v = String($(id).value || '').trim();
      return /^\d{1,2}:\d{2}$/.test(v) ? v : fallback;
    };

    cfg.amount = num('in-amount', cfg.amount, 0, 10000000);
    cfg.monthDays = num('in-monthdays', cfg.monthDays, 1, 31);
    cfg.payDay = Math.round(num('in-payday', cfg.payDay, 1, 31));
    cfg.overtimeRate = num('in-otrate', cfg.overtimeRate, 1, 10);
    cfg.startTime = time('in-start', cfg.startTime);
    cfg.endTime = time('in-end', cfg.endTime);
    cfg.lunchStart = time('in-lunchstart', cfg.lunchStart);
    cfg.lunchEnd = time('in-lunchend', cfg.lunchEnd);
    cfg.wishlist = $('in-wish').value;
    cfg.quotes = $('in-quotes').value;
    return cfg;
  }

  function showHint(text, ok) {
    var el = $('hint');
    el.textContent = text;
    el.classList.toggle('ok', Boolean(ok));
  }

  // ---------- 页签 ----------
  function switchPane(name) {
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      var active = tabs[i].getAttribute('data-tab') === name;
      tabs[i].classList.toggle('active', active);
      tabs[i].setAttribute('aria-selected', active ? 'true' : 'false');
    }
    $('pane-meter').classList.toggle('hidden', name !== 'meter');
    $('pane-settings').classList.toggle('hidden', name !== 'settings');
    if (name === 'settings') syncForm();
    else renderMeter();
  }

  // ---------- 启动 ----------
  function bind() {
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener('click', function (e) {
        switchPane(e.currentTarget.getAttribute('data-tab'));
      });
    }

    var modeBtns = document.querySelectorAll('.pill[data-mode]');
    for (var j = 0; j < modeBtns.length; j++) {
      modeBtns[j].addEventListener('click', function (e) {
        state.cfg.mode = e.currentTarget.getAttribute('data-mode');
        syncForm();
      });
    }

    $('sw-lunch').addEventListener('click', function () {
      state.cfg.lunchEnabled = !state.cfg.lunchEnabled;
      syncForm();
    });
    $('sw-ot').addEventListener('click', function () {
      state.cfg.overtime = !state.cfg.overtime;
      syncForm();
    });

    $('btn-save').addEventListener('click', function () {
      var cfg = readForm();
      KuroSkill.storage.set(STORAGE_KEY, cfg).then(function () {
        state.saved = true;
        state.cfg = cfg;
        showHint('已保存，参数立即生效。', true);
        $('empty').hidden = true;
        renderMeter();
        setTimeout(function () { switchPane('meter'); }, 620);
      }).catch(function (err) {
        showHint('保存失败：' + (err && err.message ? err.message : err), false);
      });
    });

    $('btn-reset').addEventListener('click', function () {
      state.cfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
      syncForm();
      showHint('已恢复默认值，点「保存」后生效。', true);
    });

    $('btn-goto-settings').addEventListener('click', function () {
      switchPane('settings');
    });

    var poseChips = document.querySelectorAll('.pose-chip');
    for (var k = 0; k < poseChips.length; k++) {
      poseChips[k].addEventListener('click', function (e) {
        var chip = e.currentTarget;
        state.catPose = chip.getAttribute('data-pose') || 'current';
        for (var j = 0; j < poseChips.length; j++) {
          poseChips[j].classList.toggle('active', poseChips[j] === chip);
        }
        refreshCatCover(false);
      });
    }

    $('btn-refresh-cat').addEventListener('click', function () {
      refreshCatCover(true);
    });

    var themeDots = document.querySelectorAll('.theme-dot');
    for (var t = 0; t < themeDots.length; t++) {
      themeDots[t].addEventListener('click', function (e) {
        applyTheme(e.currentTarget.getAttribute('data-theme-pick'));
        if (window.KuroSkill && window.KuroSkill.storage && state.cfg) {
          window.KuroSkill.storage.set(STORAGE_KEY, state.cfg).catch(function () {});
        }
      });
    }
  }

  function tick() {
    if (state.cfg) renderMeter();
  }

  // 实拍当前这只猫（含皇冠/饰品/键盘），作为面板封面
  function refreshCatCover(showSpin) {
    var api = window.KuroSkill && window.KuroSkill.pet;
    var btn = $('btn-refresh-cat');
    if (showSpin && btn) {
      btn.classList.add('spin');
      setTimeout(function () {
        btn.classList.remove('spin');
      }, 340);
    }
    if (!api || typeof api.captureSnapshot !== 'function') return Promise.resolve();
    return api
      .captureSnapshot({ pose: state.catPose, width: 840, height: 520 })
      .then(function (res) {
        if (res && typeof res.dataUrl === 'string' && res.dataUrl) {
          $('cat-img').src = res.dataUrl;
          $('cat-img').classList.remove('hidden');
          $('cat-fallback').classList.add('hidden');
        }
      })
      .catch(function () {
        /* 抓不到猫就留着兜底文案，不影响工资计算 */
      });
  }

  function applyTheme(name) {
    var theme = name === 'sunset' || name === 'violet' ? name : 'lime';
    document.body.setAttribute('data-theme', theme);
    var dots = document.querySelectorAll('.theme-dot');
    for (var i = 0; i < dots.length; i++) {
      dots[i].classList.toggle('active', dots[i].getAttribute('data-theme-pick') === theme);
    }
    if (state.cfg) state.cfg.theme = theme;
  }

  async function boot() {
    buildWeekdays();
    bind();

    try {
      if (window.KuroSkill && typeof window.KuroSkill.ready === 'function') {
        await window.KuroSkill.ready();
      }
    } catch (err) {
      /* 宿主握手失败时仍然允许本地预览 */
    }

    var saved = null;
    try {
      saved = await window.KuroSkill.storage.get(STORAGE_KEY);
    } catch (err) {
      saved = null;
    }

    if (saved && typeof saved === 'object' && Object.keys(saved).length) {
      state.cfg = Object.assign({}, DEFAULT_CONFIG, saved);
      state.saved = true;
      $('empty').hidden = true;
      switchPane('meter');
    } else {
      state.cfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
      state.saved = false;
      $('empty').hidden = false;
      switchPane('settings');
      showHint('第一次使用，填好参数点「保存」就行。', true);
    }

    applyTheme(state.cfg.theme);
    syncForm();
    renderMeter();
    state.timer = setInterval(tick, 200);

    refreshCatCover();
    // 猫会走动/换姿势，每 45 秒补拍一次；窗口隐藏时浏览器会自动降频，不额外处理
    setInterval(refreshCatCover, 45000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
