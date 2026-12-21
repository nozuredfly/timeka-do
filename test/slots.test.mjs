// 手書きノートの複数時間帯（中抜け）の読み取り・計算。node test/slots.test.mjs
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

const names = [
  'parseT', 'parseH', 'roundIn', 'roundOut',
  'parseSlotPairs', 'slotsText', 'noteSlots', 'stripSlotNote', 'withSlotNote', 'cleanSlots', 'rowSlots',
  'roundNoteT', 'overlapMin', 'slotAutoBrk', 'calcSlotDay', 'calcDay',
  'mergeDayList', 'slotsFromOcrRow', 'normalizeOcrResult', 'parsePaste'
];
const src = [
  "'use strict';",
  extractConst(html, 'z2h'),
  extractConst(html, 'fmtT'),
  extractConst(html, 'R30'),
  extractConst(html, 'mode'),
  ...names.map(name => extractFunction(html, name))
].join('\n\n');

const S = {
  rule: { ptype: '16', mode: '切り捨て', bufIn: 15, bufOut: 15, weekly: true },
  cfg: { rate: 1.25, round: '切り捨て' }
};
const api = new Function('S', src + '\nreturn { ' + names.join(', ') + ', fmtT, fmtH: m => Math.floor(m/60) + \':\' + String(m%60).padStart(2,\'0\') };')(S);
const { calcDay, parsePaste, normalizeOcrResult, slotsFromOcrRow, withSlotNote, stripSlotNote, fmtT } = api;

let failed = 0;
function checkEq(label, got, exp) {
  const ok = got === exp;
  console.log((ok ? 'OK  ' : 'NG  ') + label + (ok ? '' : '  得=' + JSON.stringify(got) + ' 期待=' + JSON.stringify(exp)));
  if (!ok) failed++;
}
function hours(min) { return +(min / 60).toFixed(1); }
function checkDay(label, cat, row, exp) {
  const got = calcDay(row, cat);
  const ok = got && fmtT(got.st) === fmtT(api.parseT(exp.st)) && fmtT(got.en) === fmtT(api.parseT(exp.en))
    && hours(got.brk) === exp.brk && hours(got.work) === exp.work
    && (exp.reg === undefined || hours(got.reg) === exp.reg)
    && (exp.ot === undefined || hours(got.ot) === exp.ot);
  const detail = got ? fmtT(got.st) + '〜' + fmtT(got.en) + ' 休憩' + hours(got.brk) + ' 実働' + hours(got.work)
    + ' 定時' + hours(got.reg) + ' 残業' + hours(got.ot) : 'null';
  console.log((ok ? 'OK  ' : 'NG  ') + label + '  ' + detail
    + (ok ? '' : '  （期待 ' + exp.st + '〜' + exp.en + ' 休憩' + exp.brk + ' 実働' + exp.work + '）'));
  if (!ok) failed++;
}
function hm(t) { const m = api.parseT(t); return m === null ? t : fmtT(m); }
function slotKey(list) {
  return list.map(x => (x.m || '') + '/' + x.d + ' ' + (x.slots || []).map(s => hm(s.in) + '-' + hm(s.out)).join(' ')).join(' | ');
}

console.log('--- 文字の複数時間帯 ---');
[
  '12/01 08:00-11:00 13:30-16:00',
  '12/01 08:00-11:00, 13:30-16:00',
  '12/01 8:00-11:00 / 13:30-16:00',
  '12/01 08:00〜11:00　13:30〜16:00',
  '12/01 08:00-11:00、13:30-16:00'
].forEach(line => {
  const got = parsePaste(line);
  checkEq(line, slotKey(got), '12/1 8:00-11:00 13:30-16:00');
});
checkEq('同じ日付の2行', slotKey(parsePaste('12/01 08:00-11:00\n12/01 13:30-16:00')), '12/1 8:00-11:00 13:30-16:00');
checkEq('従来の1枠', (() => { const x = parsePaste('12/1 07:38-17:16')[0]; return hm(x.in) + '-' + hm(x.out) + '/' + (x.slots || []).length; })(), '7:38-17:16/0');
checkEq('日付なし時刻2つ', (() => { const x = parsePaste('1 07:38 17:16')[0]; return x.d + ' ' + hm(x.in) + ' ' + hm(x.out); })(), '1 7:38 17:16');

console.log('--- 中抜けの計算 ---');
const split = { code: 'T', in: '08:00', out: '16:00', slots: [{ in: '08:00', out: '11:00' }, { in: '13:30', out: '16:00' }] };
checkDay('08:00-11:00 と 13:30-16:00 は 5.5時間', '一般作業員', split,
  { st: '08:00', en: '16:00', brk: 2.5, work: 5.5, reg: 5.5, ot: 0 });
checkDay('パートでも同じ 5.5時間', 'パート', Object.assign({}, split, { code: 'P' }),
  { st: '08:00', en: '16:00', brk: 2.5, work: 5.5, reg: 5.5, ot: 0 });
checkDay('備考の内訳だけでも同じ', '一般作業員', { code: 'T', in: '08:00', out: '16:00', note: '08:00-11:00 / 13:30-16:00' },
  { st: '08:00', en: '16:00', brk: 2.5, work: 5.5, reg: 5.5, ot: 0 });
checkDay('昼をまたがない中抜けでは昼1時間を重ねて引かない', '一般作業員', split,
  { st: '08:00', en: '16:00', brk: 2.5, work: 5.5 });
checkDay('1つの枠が昼をまたぐときだけその枠から昼を引く', '一般作業員',
  { code: 'T', slots: [{ in: '08:00', out: '12:30' }, { in: '14:00', out: '16:00' }] },
  { st: '08:00', en: '16:00', brk: 2, work: 6, reg: 6, ot: 0 });
checkDay('17:00より後は残業（一般は8時間上限なし）', '一般作業員',
  { code: 'T', slots: [{ in: '08:00', out: '12:00' }, { in: '13:00', out: '18:00' }] },
  { st: '08:00', en: '18:00', brk: 1, work: 9, reg: 8, ot: 1 });
checkDay('17:00までの10時間は一般では定時内（8時間上限は研修生だけ）', '一般作業員',
  { code: 'B', slots: [{ in: '06:00', out: '12:00' }, { in: '13:00', out: '17:00' }] },
  { st: '06:00', en: '17:00', brk: 1, work: 10, reg: 10, ot: 0 });

console.log('--- 既存の1枠は変えない ---');
checkDay('一般 T 08:00-16:20 は従来どおり', '一般作業員', { code: 'T', in: '08:00', out: '16:20' },
  { st: '08:30', en: '16:00', brk: 1, work: 6.5 });
checkDay('パート P 09:00-16:00 は従来どおり', 'パート', { code: 'P', in: '09:00', out: '16:00' },
  { st: '09:30', en: '15:30', brk: 1, work: 5 });
checkDay('ノートの残り1枠は打刻の丸めをしない', '一般作業員', { code: 'T', in: '08:00', out: '11:00', handSlots: true },
  { st: '08:00', en: '11:00', brk: 0, work: 3, reg: 3, ot: 0 });

console.log('--- OCRの複数時間帯 ---');
checkEq('slots配列', slotsFromOcrRow({ day: 1, slots: [{ in: '8:00', out: '11:00' }, { in: '13:30', out: '16:00' }] }).map(s => s.in + '-' + s.out).join(' '),
  '8:00-11:00 13:30-16:00');
checkEq('同じ日のOCR行をまとめる', slotKey(normalizeOcrResult({ rows: [
  { day: 1, in: '08:00', out: '11:00' },
  { day: 1, in: '13:30', out: '16:00' }
] })), '/1 8:00-11:00 13:30-16:00');
checkEq('1行に2ペアのOCR', slotKey(normalizeOcrResult({ rows: [
  { day: 2, in: '08:00', out: '11:00', note: '13:30-16:00' }
] })), '/2 8:00-11:00 13:30-16:00');
checkEq('読み取り本文からも拾う', slotKey(normalizeOcrResult({
  rows: [{ day: 3, in: '08:00', out: '11:00' }],
  text: '12/03 08:00-11:00 13:30-16:00'
})), '12/3 8:00-11:00 13:30-16:00');
checkEq('従来のOCR1枠', (() => {
  const x = normalizeOcrResult({ rows: [{ day: 4, in: '07:38', out: '17:16', uncertain: true }] })[0];
  return x.in + '-' + x.out + '/' + (x.slots || []).length + '/' + x.flag;
})(), '7:38-17:16/0/true');

console.log('--- 保存用の備考 ---');
checkEq('内訳を備考へ', withSlotNote('畑', split.slots), '畑 / 8:00-11:00 / 13:30-16:00');
checkEq('読み戻して備考から内訳を外す', stripSlotNote('畑 / 08:00-11:00 / 13:30-16:00'), '畑');
checkEq('画面に貼り付け例がある', html.includes('12/01 08:00-11:00 13:30-16:00'), true);
checkEq('写真読み込みが複数時間帯を受け取る', html.includes('normalizeOcrResult(j.result)'), true);
checkEq('午後を追加できる', html.includes('＋午後を追加'), true);

if (failed) {
  console.log('失敗 ' + failed + ' 件');
  process.exit(1);
}
console.log('すべて一致');
