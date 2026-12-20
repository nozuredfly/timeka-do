// 給与支給日（25日・土日祝と銀行休業日は前営業日）と12か月の行事。node test/payday.test.mjs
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
  'nthMonday', 'equinoxDay', 'jpHolidayMap', 'isJpHoliday', 'isBankClosed',
  'paydayInfo', 'payrollEvents', 'yearPaydays', 'payrollCalendar', 'paydayLabel'
];
const src = [
  "'use strict';",
  extractConst(html, 'pad'),
  extractConst(html, 'ymd'),
  extractConst(html, 'DOW'),
  extractConst(html, 'PAYDAY_SHIFT_NOTE'),
  extractConst(html, 'MONTHLY_SAVE_REMINDER'),
  extractConst(html, 'PAYROLL_EVENTS'),
  ...names.map(name => extractFunction(html, name))
].join('\n\n');

const api = new Function(src + '\nreturn { ' + names.join(', ') + ', PAYDAY_SHIFT_NOTE, MONTHLY_SAVE_REMINDER };')();
const {
  jpHolidayMap, isJpHoliday, isBankClosed, paydayInfo, payrollEvents,
  yearPaydays, payrollCalendar, paydayLabel, PAYDAY_SHIFT_NOTE, MONTHLY_SAVE_REMINDER
} = api;

let failed = 0;
function checkEq(label, got, exp) {
  const ok = got === exp;
  console.log((ok ? 'OK  ' : 'NG  ') + label + (ok ? '' : '  得=' + JSON.stringify(got) + ' 期待=' + JSON.stringify(exp)));
  if (!ok) failed++;
}
function check(label, ok, detail) {
  console.log((ok ? 'OK  ' : 'NG  ') + label + (ok || !detail ? '' : '  ' + detail));
  if (!ok) failed++;
}

const HOLIDAYS = {
  2026: [
    '2026-01-01', '2026-01-12', '2026-02-11', '2026-02-23', '2026-03-20', '2026-04-29',
    '2026-05-03', '2026-05-04', '2026-05-05', '2026-05-06', '2026-07-20', '2026-08-11',
    '2026-09-21', '2026-09-22', '2026-09-23', '2026-10-12', '2026-11-03', '2026-11-23'
  ],
  2027: [
    '2027-01-01', '2027-01-11', '2027-02-11', '2027-02-23', '2027-03-21', '2027-03-22',
    '2027-04-29', '2027-05-03', '2027-05-04', '2027-05-05', '2027-07-19', '2027-08-11',
    '2027-09-20', '2027-09-23', '2027-10-11', '2027-11-03', '2027-11-23'
  ],
  2028: [
    '2028-01-01', '2028-01-10', '2028-02-11', '2028-02-23', '2028-03-20', '2028-04-29',
    '2028-05-03', '2028-05-04', '2028-05-05', '2028-07-17', '2028-08-11', '2028-09-18',
    '2028-09-22', '2028-10-09', '2028-11-03', '2028-11-23'
  ]
};

console.log('--- 国民の祝日（振替休日・国民の休日を含む） ---');
[2026, 2027, 2028].forEach(year => {
  const got = Object.keys(jpHolidayMap(year)).sort();
  const exp = HOLIDAYS[year];
  checkEq(year + '年の祝日数', got.length, exp.length);
  checkEq(year + '年の祝日一覧', got.join(','), exp.join(','));
});
checkEq('2026-05-06 は振替休日', jpHolidayMap(2026)['2026-05-06'], '休日');
checkEq('2026-09-22 は国民の休日', jpHolidayMap(2026)['2026-09-22'], '休日');
checkEq('2027-03-22 は振替休日', jpHolidayMap(2027)['2027-03-22'], '休日');
checkEq('2026-12-25 は祝日ではない', isJpHoliday(2026, 12, 25), false);
checkEq('2028-05-06 は祝日ではない', isJpHoliday(2028, 5, 6), false);

console.log('--- 銀行休業日 ---');
checkEq('土曜は休業', isBankClosed(new Date(2026, 3, 25)), true);
checkEq('日曜は休業', isBankClosed(new Date(2026, 0, 25)), true);
checkEq('平日は営業', isBankClosed(new Date(2026, 11, 25)), false);
checkEq('12/31 は銀行休業', isBankClosed(new Date(2026, 11, 31)), true);
checkEq('1/1 は休業', isBankClosed(new Date(2027, 0, 1)), true);
checkEq('1/2 は銀行休業', isBankClosed(new Date(2027, 0, 2)), true);
checkEq('1/3 は銀行休業', isBankClosed(new Date(2027, 0, 3)), true);
checkEq('1/4 平日は営業', isBankClosed(new Date(2027, 0, 4)), false);
checkEq('振替休日は休業', isBankClosed(new Date(2026, 4, 6)), true);
checkEq('国民の休日は休業', isBankClosed(new Date(2026, 8, 22)), true);

console.log('--- 支給日（平日・土日・繰り上げ） ---');
function checkPay(label, year, month, paidYmd, paidDow, shifted) {
  const got = paydayInfo(year, month);
  const ok = got.paidYmd === paidYmd && got.paidDow === paidDow && got.shifted === shifted
    && (shifted ? got.reason === PAYDAY_SHIFT_NOTE : got.reason === '');
  console.log((ok ? 'OK  ' : 'NG  ') + label + '  ' + got.paidYmd + '（' + got.paidDow + '）'
    + (got.shifted ? ' 繰上' : '')
    + (ok ? '' : '  （期待 ' + paidYmd + '（' + paidDow + '）' + (shifted ? ' 繰上' : '') + '）'));
  if (!ok) failed++;
}
checkPay('2026年12月25日は金曜で繰り上げなし', 2026, 12, '2026-12-25', '金', false);
checkPay('2027年1月25日は月曜で繰り上げなし', 2027, 1, '2027-01-25', '月', false);
checkPay('2026年1月25日は日曜なので23日金曜', 2026, 1, '2026-01-23', '金', true);
checkPay('2026年4月25日は土曜なので24日金曜', 2026, 4, '2026-04-24', '金', true);
checkPay('2026年7月25日は土曜なので24日金曜', 2026, 7, '2026-07-24', '金', true);
checkPay('2026年10月25日は日曜なので23日金曜', 2026, 10, '2026-10-23', '金', true);
checkPay('2027年4月25日は日曜なので23日金曜', 2027, 4, '2027-04-23', '金', true);
checkPay('2027年12月25日は土曜なので24日金曜', 2027, 12, '2027-12-24', '金', true);
checkPay('2028年3月25日は土曜なので24日金曜', 2028, 3, '2028-03-24', '金', true);
checkPay('2028年6月25日は日曜なので23日金曜', 2028, 6, '2028-06-23', '金', true);

console.log('--- 25日が祝日なら前の銀行営業日 ---');
// 2026-2028 の25日は祝日に当たらないので、判定関数が祝日を休業と見ることを固定する
check('祝日の25日を想定した休業判定', isBankClosed(new Date(2026, 4, 6)) && isJpHoliday(2026, 5, 6), '5/6');
const afterHoliday = new Date(2026, 4, 6);
while (isBankClosed(afterHoliday)) afterHoliday.setDate(afterHoliday.getDate() - 1);
checkEq('振替休日の直前営業日は5/1（金）', afterHoliday.getFullYear() + '-' + String(afterHoliday.getMonth() + 1).padStart(2, '0') + '-' + String(afterHoliday.getDate()).padStart(2, '0'), '2026-05-01');

console.log('--- 12か月カレンダー ---');
[2026, 2027, 2028].forEach(year => {
  const list = yearPaydays(year);
  checkEq(year + '年は12か月', list.length, 12);
  list.forEach((info, i) => {
    const month = i + 1;
    const paid = new Date(info.paidYear, info.paidMonth - 1, info.paidDay);
    check(year + '年' + month + '月の支給日は銀行営業日', !isBankClosed(paid), info.paidYmd);
    check(year + '年' + month + '月の支給日は25日以前', info.paidDay <= 25 && info.paidMonth === month, info.paidYmd);
    checkEq(year + '年' + month + '月の行事がある', payrollEvents(month).length > 0, true);
  });
});
checkEq('2026年12か月の支給日', yearPaydays(2026).map(x => x.paidYmd).join(','),
  '2026-01-23,2026-02-25,2026-03-25,2026-04-24,2026-05-25,2026-06-25,2026-07-24,2026-08-25,2026-09-25,2026-10-23,2026-11-25,2026-12-25');
checkEq('2027年12か月の支給日', yearPaydays(2027).map(x => x.paidYmd).join(','),
  '2027-01-25,2027-02-25,2027-03-25,2027-04-23,2027-05-25,2027-06-25,2027-07-23,2027-08-25,2027-09-24,2027-10-25,2027-11-25,2027-12-24');
checkEq('2028年12か月の支給日', yearPaydays(2028).map(x => x.paidYmd).join(','),
  '2028-01-25,2028-02-25,2028-03-24,2028-04-25,2028-05-25,2028-06-23,2028-07-25,2028-08-25,2028-09-25,2028-10-25,2028-11-24,2028-12-25');

console.log('--- 今月・来月カレンダー ---');
const dec = payrollCalendar(2026, 12);
checkEq('2026年12月の支給日表示', paydayLabel(dec.thisPayday), '12月25日（金）');
checkEq('2027年1月の支給日表示', paydayLabel(dec.nextPayday), '1月25日（月）');
checkEq('12月の来月は2027年1月', dec.nextYear + '-' + dec.nextMonth, '2027-1');
checkEq('12月の行事に年末調整', dec.thisEvents.some(x => x.includes('年末調整')), true);
checkEq('1月の準備に源泉徴収票', dec.nextEvents.some(x => x.includes('源泉徴収票')), true);
checkEq('月次保存のリマインド', dec.reminder, MONTHLY_SAVE_REMINDER);
const jan = payrollCalendar(2026, 1);
checkEq('1月は日曜なので繰り上げ表示', jan.thisPayday.shifted, true);
checkEq('1月の繰り上げ注記', jan.thisPayday.reason, PAYDAY_SHIFT_NOTE);
checkEq('1月の来月は2月', jan.nextMonth, 2);
for (let m = 1; m <= 12; m++) {
  const cal = payrollCalendar(2026, m);
  checkEq(m + '月の行事件数', cal.thisEvents.length, payrollEvents(m).length);
  checkEq(m + '月の来月準備件数', cal.nextEvents.length, payrollEvents(m === 12 ? 1 : m + 1).length);
}

console.log('--- 画面 ---');
checkEq('行事カードがある', html.includes('id="paycal"'), true);
checkEq('折りたたみボタンがある', html.includes('id="paycalToggle"'), true);
checkEq('選択中の年月に連動する', html.includes('renderPayCal()'), true);
checkEq('保存処理はそのまま', html.includes("api('save'"), true);

if (failed) {
  console.log('失敗 ' + failed + ' 件');
  process.exit(1);
}
console.log('すべて一致');
