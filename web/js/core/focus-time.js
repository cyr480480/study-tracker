/* =========================================================
 * 专注计时纯函数：保存实际运行时间段，按北京时间自然日分配时长。
 * 兼容旧计时数据（只有 start / used，没有 segments）。
 * =======================================================*/
import { dstr, dayStartMs, shiftDay } from './util.js';

function timerSegments(timer, nowMs) {
  const out = [];
  const limitMs = Math.max(0, Number(timer && timer.minutes) || 0) * 60000;
  if (Array.isArray(timer && timer.segments)) {
    if (timer.legacyUsed > 0 && timer.date) {
      out.push({ legacy: true, ms: Math.max(0, Number(timer.legacyUsed) || 0), date: timer.date });
    }
    for (const seg of timer.segments) {
      if (!seg || !Number.isFinite(seg.s) || !Number.isFinite(seg.e) || seg.e <= seg.s) continue;
      out.push({ s: seg.s, e: seg.e });
    }
    if (Number.isFinite(timer.start) && timer.start > 0) {
      out.push({ s: timer.start, e: Math.max(timer.start, nowMs) });
    }
  } else {
    // 旧数据：used 没有时间段信息，按旧口径归到开始当天；当前活跃段按 start 起算。
    if (timer && timer.used > 0 && timer.date) {
      out.push({ legacy: true, ms: Math.max(0, Number(timer.used) || 0), date: timer.date });
    }
    if (timer && Number.isFinite(timer.start) && timer.start > 0) {
      out.push({ s: timer.start, e: Math.max(timer.start, nowMs) });
    }
  }
  return { segments: out, limitMs };
}

function focusElapsedMs(timer, nowMs) {
  const { segments, limitMs } = timerSegments(timer, nowMs == null ? Date.now() : nowMs);
  let total = 0;
  for (const seg of segments) total += seg.legacy ? seg.ms : (seg.e - seg.s);
  return Math.min(limitMs, Math.max(0, total));
}

function addMs(map, date, ms) {
  if (!date || ms <= 0) return;
  map.set(date, (map.get(date) || 0) + ms);
}

/*
 * 返回 { totalMs, totalMinutes, days: [{date, minutes}], byDayMs }
 * 按实际运行时间段与北京时间零点切分；最后按最大余数法把总分钟数分配到各自然日。
 */
function focusSettlement(timer, nowMs) {
  const now = nowMs == null ? Date.now() : nowMs;
  const { segments, limitMs } = timerSegments(timer, now);
  let remaining = limitMs;
  const dayMs = new Map();
  for (const seg of segments) {
    if (remaining <= 0) break;
    if (seg.legacy) {
      const take = Math.min(seg.ms, remaining);
      addMs(dayMs, seg.date, take);
      remaining -= take;
      continue;
    }
    const take = Math.min(seg.e - seg.s, remaining);
    let cur = seg.s;
    const end = seg.s + take;
    while (cur < end) {
      const date = dstr(cur);
      const boundary = dayStartMs(shiftDay(date, 1));
      const stop = Math.min(end, boundary);
      addMs(dayMs, date, stop - cur);
      cur = stop;
    }
    remaining -= take;
  }
  let totalMs = 0;
  for (const ms of dayMs.values()) totalMs += ms;
  totalMs = Math.min(totalMs, limitMs);
  const totalMinutes = Math.floor(totalMs / 60000);
  const entries = Array.from(dayMs.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  if (!totalMinutes) {
    return {
      totalMs,
      totalMinutes: 0,
      days: entries.map(([date]) => ({ date, minutes: 0 })).filter(x => x.minutes > 0),
      byDayMs: Object.fromEntries(entries)
    };
  }
  const parts = entries.map(([date, ms]) => ({
    date,
    base: Math.floor(ms / 60000),
    remainder: ms % 60000
  }));
  let left = totalMinutes - parts.reduce((sum, p) => sum + p.base, 0);
  const order = parts.map((p, i) => ({ i, remainder: p.remainder }))
    .sort((a, b) => (b.remainder - a.remainder) || a.i - b.i);
  for (let k = 0; k < order.length && left > 0; k++, left--) parts[order[k].i].base++;
  return {
    totalMs,
    totalMinutes,
    days: parts.filter(p => p.base > 0).map(p => ({ date: p.date, minutes: p.base })),
    byDayMs: Object.fromEntries(entries)
  };
}

export { timerSegments, focusElapsedMs, focusSettlement };
