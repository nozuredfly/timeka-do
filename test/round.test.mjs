// 手書きの時間丸め（準備15分の境界・退勤は一律で片付け15分引き）。node test/round.test.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../timecard.html'), 'utf8');

function extractFunction(src, name) {
  const re = new RegExp('function\\s+' + name + '\\s*\\(');
  const m = re.exec(src);
  if (!m) throw new Error('関数が見つからない: ' + name);
  let i = src.indexOf('{', m.index);
  let depth = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') {
      const q = c;
      i++;
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === q) { i++; break; }
        i++;
      }
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      i = src.indexOf('\n', i);
      if (i < 0) break;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? n : end + 2;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return src.slice(m.index, i + 1);
    }
    i++;
  }
  throw new Error('関数が閉じていない: ' + name);
}

function extractConst(src, name) {
  const re = new RegExp('const\\s+' + name + '\\s*=');
  const m = re.exec(src);
  if (!m) throw new Error('定数が見つからない: ' + name);
  let i = m.index + m[0].length;
  let depth = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') {
      const q = c;
      i++;
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === q) { i++; break; }
        i++;
      }
      continue;
    }
    if (c === '{' || c === '(' || c === '[') depth++;
    else if (c === '}' || c === ')' || c === ']') depth--;
    else if (c === ';' && depth === 0) return src.slice(m.index, i + 1);
    i++;
  }
  throw new Error('定数が終わっていない: ' + name);
}

const names = ['parseT', 'parseH', 'fmtT', 'roundIn', 'roundOut', 'parseSlotPairs', 'slotsText', 'noteSlots', 'cleanSlots', 'rowSlots', 'roundNoteT', 'overlapMin', 'slotAutoBrk', 'calcSlotDay', 'calcDay'];
const src = [
  "'use strict';",
  extractConst(html, 'z2h'),
  extractConst(html, 'R30'),
  extractConst(html, 'mode'),
  ...names.filter(name => name !== 'fmtT').map(name => extractFunction(html, name)),
  extractConst(html, 'fmtT')
].join('\n\n');

const S = {
  rule: { ptype: '16', mode: '切り捨て', bufIn: 15, bufOut: 15, weekly: true },
  cfg: { rate: 1.25, round: '切り捨て' }
};
const api = new Function('S', src + '\nreturn { ' + names.join(', ') + ' };')(S);
const { parseT, roundIn, roundOut, calcDay, fmtT } = api;

let failed = 0;
function checkEq(label, got, exp) {
  const ok = got === exp;
  console.log((ok ? 'OK  ' : 'NG  ') + label + (ok ? '' : '  得=' + JSON.stringify(got) + ' 期待=' + JSON.stringify(exp)));
  if (!ok) failed++;
}
function hours(min) { return +(min / 60).toFixed(1); }
function clock(t) { return fmtT(parseT(t)); }

console.log('--- 出勤の丸め ---');
[
  ['07:44', '08:00'],
  ['07:45', '08:30'],
  ['07:50', '08:30'],
  ['08:00', '08:30'],
  ['08:12', '08:30'],
  ['08:14', '08:30'],
  ['09:14', '09:30'],
  ['09:15', '10:00'],
  ['09:30', '10:00']
].forEach(([inn, exp]) => checkEq(inn + ' → ' + exp, fmtT(roundIn(parseT(inn))), clock(exp)));

console.log('--- 退勤の丸め ---');
[
  ['14:50', '14:30'],
  ['14:51', '14:30'],
  ['15:48', '15:30'],
  ['16:19', '16:00'],
  ['16:20', '16:00'],
  ['16:30', '16:00'],
  ['16:48', '16:30'],
  ['16:52', '16:30'],
  ['16:59', '16:30'],
  ['17:15', '17:00'],
  ['17:44', '17:00'],
  ['17:45', '17:30'],
  ['18:14', '17:30'],
  ['18:15', '18:00']
].forEach(([out, exp]) => checkEq(out + ' → ' + exp, fmtT(roundOut(parseT(out))), clock(exp)));

function day(cat, row) {
  return calcDay(row, cat);
}
function checkDay(label, cat, row, exp) {
  const got = day(cat, row);
  const st = got ? fmtT(got.st) : null;
  const en = got ? fmtT(got.en) : null;
  const brk = got ? hours(got.brk) : null;
  const work = got ? hours(got.work) : null;
  const ok = got && st === clock(exp.st) && en === clock(exp.en) && brk === exp.brk && work === exp.work
    && (exp.reg === undefined || hours(got.reg) === exp.reg)
    && (exp.ot === undefined || hours(got.ot) === exp.ot);
  const detail = got
    ? st + '〜' + en + ' 休憩' + brk + ' 実働' + work + (exp.ot !== undefined ? ' 定時' + hours(got.reg) + ' 残業' + hours(got.ot) : '')
    : 'null';
  console.log((ok ? 'OK  ' : 'NG  ') + label + '  ' + detail
    + (ok ? '' : '  （期待 ' + exp.st + '〜' + exp.en + ' 休憩' + exp.brk + ' 実働' + exp.work + '）'));
  if (!ok) failed++;
}

console.log('--- 野副博文（休憩1時間） ---');
checkDay('11/18 09:15-17:20', '一般作業員', { code: 'T', in: '09:15', out: '17:20' },
  { st: '10:00', en: '17:00', brk: 1, work: 6 });
checkDay('11/19 09:30-16:48', '一般作業員', { code: 'T', in: '09:30', out: '16:48' },
  { st: '10:00', en: '16:30', brk: 1, work: 5.5 });
checkDay('11/20 08:00-16:20', '一般作業員', { code: 'T', in: '08:00', out: '16:20' },
  { st: '8:30', en: '16:00', brk: 1, work: 6.5 });
checkDay('12/04 07:27-18:15', '一般作業員', { code: 'T', in: '07:27', out: '18:15' },
  { st: '8:00', en: '18:00', brk: 1, work: 9, reg: 8, ot: 1 });
checkDay('12/09 07:25-16:30', '一般作業員', { code: 'T', in: '07:25', out: '16:30' },
  { st: '8:00', en: '16:00', brk: 1, work: 7 });
checkDay('12/13 08:12-15:48', '一般作業員', { code: 'T', in: '08:12', out: '15:48' },
  { st: '8:30', en: '15:30', brk: 1, work: 6 });

console.log('--- 研修生（休憩2時間、15:00前早退は1.5時間） ---');
checkDay('07:32-17:46', '研修生', { code: 'T', in: '07:32', out: '17:46' },
  { st: '8:00', en: '17:30', brk: 2, work: 7.5, reg: 7, ot: 0.5 });   // 17:30からは残業（×1.25）
checkDay('07:50-16:52', '研修生', { code: 'T', in: '07:50', out: '16:52' },
  { st: '8:30', en: '16:30', brk: 2, work: 6 });
checkDay('07:41-14:50', '研修生', { code: 'T', in: '07:41', out: '14:50' },
  { st: '8:00', en: '14:30', brk: 1.5, work: 5 });

console.log('--- 中野良隆（B区分・7:30開始・休憩1時間） ---');
checkDay('07:08-17:35', '一般作業員', { code: 'B', in: '07:08', out: '17:35' },
  { st: '7:30', en: '17:00', brk: 1, work: 8.5 });
checkDay('07:07-17:50', '一般作業員', { code: 'B', in: '07:07', out: '17:50' },
  { st: '7:30', en: '17:30', brk: 1, work: 9 });

console.log('--- パート（9:00より前の打刻は9:00から） ---');
['T', 'P'].forEach(code => {
  checkDay(code + ' 08:27-15:30', 'パート・アルバイト', { code, in: '08:27', out: '15:30' }, { st: '9:00', en: '15:00', brk: 1, work: 5 });
  checkDay(code + ' 08:50-16:22', 'パート・アルバイト', { code, in: '08:50', out: '16:22' }, { st: '9:00', en: '16:00', brk: 1, work: 6 });
  checkDay(code + ' 08:59-15:15', 'パート・アルバイト', { code, in: '08:59', out: '15:15' }, { st: '9:00', en: '15:00', brk: 1, work: 5 });
  checkDay(code + ' 09:02-15:16', 'パート・アルバイト', { code, in: '09:02', out: '15:16' }, { st: '9:30', en: '15:00', brk: 1, work: 4.5 });
});
checkDay('一般は変わらない 07:50-17:15', '一般作業員', { code: 'T', in: '07:50', out: '17:15' }, { st: '8:30', en: '17:00', brk: 1, work: 7.5 });

console.log('--- 説明文 ---');
checkEq('出勤の境界例 9:15→10:00', html.includes('9:15→10:00'), true);
checkEq('退勤の早退例 16:30→16:00', html.includes('16:30→16:00'), true);

if (failed) {
  console.log('失敗 ' + failed + ' 件');
  process.exit(1);
}
console.log('すべて一致');
