/* node verify-strategy.cjs --data <快照目录> --engine <strategy.js> --out <结果.json> */
const fs = require('node:fs');
const path = require('node:path');

function option(flag, fallback) {
  const index = process.argv.indexOf(flag);
  return index < 0 ? fallback : path.resolve(process.argv[index + 1]);
}
const dataDirectory = option('--data', path.join(__dirname, '../data'));
const engineFile = option('--engine', path.join(__dirname, '../src/strategy.js'));
const outputFile = option('--out', path.join(__dirname, '../verification/strategy-recheck.json'));
const engine = require(engineFile);
const read = name => JSON.parse(fs.readFileSync(path.join(dataDirectory, name + '.json'), 'utf8'));
const round = value => Number(value.toPrecision(12));
const checks = [];

// inputs 标明用于计算的原始资源，reference 标明目标读数的独立资源或披露规则。
function compare(name, inputs, reference, unit, tolerance, cases) {
  const samples = cases.map(([key, calculated, expected]) => {
    const numeric = typeof expected === 'number';
    const delta = numeric && Number.isFinite(calculated) ? calculated - expected : null;
    const pass = numeric ? delta !== null && Math.abs(delta) <= tolerance : calculated === expected;
    return { key, calculated, expected, delta, pass };
  });
  const numericSamples = samples.filter(row => row.delta !== null);
  const worst = numericSamples.reduce((prev, row) => !prev || Math.abs(row.delta) > Math.abs(prev.delta) ? row : prev, null);
  checks.push({
    name, inputs, reference, unit, tolerance, count: samples.length,
    pass: samples.length > 0 && samples.every(row => row.pass),
    maxAbsDifference: worst ? round(Math.abs(worst.delta)) : null,
    worst, last: samples.at(-1), failures: samples.filter(row => !row.pass).slice(0, 10)
  });
}

const dashboard = read('dashboard'), flow = read('live-flow'), turnover = read('live-turnover');
const summary = engine.snapshotSummary(dashboard, flow);
const dashboardStamp=dashboard.etfs.map(f=>f.ts).filter(ts=>typeof ts==='string'&&ts.startsWith(dashboard.trade_date)).sort().at(-1);
const disclosedSummary=engine.snapshotSummary(dashboard,{date:dashboard.trade_date,time:dashboardStamp,items:dashboard.etfs});
const funds = dashboard.etfs.filter(fund => fund.group === 'core').map(fund => read('funds/' + fund.code));
const historyByCode = new Map(funds.map(fund => [fund.rep_code, fund.points]));
for (const [local, key, title] of [
  ['buyYi', 'buy_yi', '主动买入'], ['sellYi', 'sell_yi', '主动卖出'],
  ['netYi', 'net_yi', '主动净额'], ['amountYi', 'amount_yi', '核心篮子成交合计']
]) {
  compare(title, 'live-flow.items 的 amount_yi / outer_lots / inner_lots，dashboard 的核心篮子名单',
    'live-flow.' + key, '亿元', 0.00005, [[flow.date, summary[local], flow[key]]]);
}
for (const [local, key, title, unit] of [
  ['avg20Yi', 'avg20_yi', '不含当日的历史20日基线', '亿元'],
  ['multiple', 'ratio', '按交易时间调整的倍量', '倍'],
  ['weightedPct', 'weighted_pct', '规模加权涨跌幅', '百分点'],
  ['progress', 'progress', '收盘时段进度', '比例']
]) {
  compare(title, 'dashboard.etfs[].hist、实时行情、规模与交易时点', 'dashboard.summary.' + key,
    unit, 1e-9, [[dashboard.trade_date, disclosedSummary[local], dashboard.summary[key]]]);
}
const latestFlow = read('flow-overview').metrics.find(metric => metric.key === 'latest');
if (!latestFlow || !/^\d{8}$/.test(latestFlow.as_of_date)) throw new Error('缺少最近一期正式份额日期');
const detailName = 'flow-detail-' + latestFlow.as_of_date;
const dayDetail = read(detailName);
if (dayDetail.date !== latestFlow.as_of_date) throw new Error('正式份额日期与日明细日期不一致');
const shareCases = dayDetail.items.map(row => {
  const points = historyByCode.get(row.code);
  const index = points.findIndex(day => day.date === dayDetail.date);
  if (index < 1) throw new Error('缺少验证日期的连续份额记录 ' + row.code);
  const day = points[index], delta = day.shares_yi - points[index - 1].shares_yi;
  return [row.code, engine.subscription(delta, day.rep_price), row.buy_amount_yi - row.sell_amount_yi];
});
compare('按逐只份额差与收盘价重算净申赎', 'funds 中 ' + dayDetail.date + ' 与上一交易日的份额及当日收盘价',
  detailName + '.items 的申购估算减赎回估算', '亿元', 1e-8, shareCases);
const shareTotal = shareCases.reduce((total, row) => total + row[1], 0);
compare('核心篮子净申赎合计', '逐只基金净申赎估算求和', 'flow-overview.metrics.latest',
  '亿元', 1e-8, [[dayDetail.date, shareTotal, latestFlow.value_yi]]);
for (const side of ['today', 'previous']) {
  const times = turnover.aggregate[side];
  const samples = times.map(point => {
    const individual = turnover.items.filter(fund=>turnover.default_codes.includes(fund.code)).map(fund => {
      const rows = fund[side];
      const exact = rows.find(row => row.time === point.time);
      if (exact || side !== 'today' || point.time !== turnover.time) return exact?.amount_yi;
      const prior = rows.filter(row=>row.time < point.time).at(-1);
      const minute = time=>Number(time.slice(0,2))*60+Number(time.slice(3));
      return prior && minute(point.time)-minute(prior.time)<=5 ? prior.amount_yi : undefined;
    });
    return [point.time, individual.every(Number.isFinite) ? individual.reduce((a, b) => a + b, 0) : null, point.amount_yi];
  });
  compare('两日五分钟合计曲线 · ' + (side === 'today' ? '当日' : '前日'), '公开篮子逐只累计额，最新一档允许沿用五分钟内的最近报价并与已发布总额核对',
    'live-turnover.aggregate.' + side, '亿元', 0.00001, samples);
}
const comparison = engine.turnoverAt(turnover.aggregate.today, turnover.aggregate.previous);
const previousPoint=turnover.aggregate.previous.find(p=>p.time===comparison.time);
compare('累计成交同刻差额', 'aggregate 两组已验证的累计曲线', '两日同一时点成交额之差', '亿元', 1e-8,
  [[turnover.date+' '+comparison.time, comparison.deltaYi, previousPoint?turnover.aggregate.today.at(-1).amount_yi-previousPoint.amount_yi:null]]);

const pnlByRound = {};
for (const roundKey of ['this', '924']) {
  const published = read('pnl-' + roundKey);
  const ledger = engine.basketLedger(funds, published.start_date, published.end_date);
  const byDate = new Map(ledger.map(day => [day.date, day]));
  pnlByRound[roundKey] = { from: published.start_date, through: published.end_date, dates: ledger.length, latest: ledger.at(-1) };
  // 原始份额保留四位小数，站方输出金额保留四位、收益率三位。
  for (const [local, key, unit] of [
    ['costYi','cost_yi','亿元'], ['marketYi','market_value_yi','亿元'],
    ['realizedYi','realized_pnl_yi','亿元'], ['floatingYi','floating_pnl_yi','亿元'],
    ['heldYi','shares_yi','亿份'], ['returnPct','return_pct','百分点']
  ]) {
    compare('区间新增持仓 ' + roundKey + ' · ' + local, 'funds 中核心基金各日份额与价格，按源站轮次起止日分段',
      'pnl-' + roundKey + '.points[].' + key, unit, 0.001,
      published.points.map(day => [day.date, byDate.get(day.date)?.[local], day[key]]));
  }
}

compare('方向档位边界', '给定净额，成交额固定为100亿元', '公开前端的 −12%/−3%/+3%/+12% 档位',
  '标签', null, [[-12,'明显偏卖'],[-11.99,'偏卖'],[-3,'买卖接近'],[0,'买卖接近'],[3,'买卖接近'],[3.01,'偏买'],[12,'明显偏买']]
    .map(([n, expected]) => [String(n), engine.directionSignal(n, 100), expected]));
compare('活跃度阈值', '给定成交倍数', '公开前端1.3与1.8两档阈值', '标签', null,
  [[1.29,'暂未看到明显介入迹象'],[1.3,'成交有所活跃，方向待观察'],[1.8,'观察到资金活跃迹象']]
    .map(([n, expected]) => [String(n), engine.activitySignal(n), expected]));
compare('盘初、午休与收盘', '北京时间', '240分钟交易时间，最低进度1%', '比例', 1e-12,
  [['09:30',.01],['10:30',.25],['11:30',.5],['12:30',.5],['13:00',.5],['14:00',.75],['15:00',1]]
    .map(([stamp, expected]) => [stamp, engine.sessionProgress(stamp), expected]));
compare('缺失数据与零分母', '空报价、无有效内外盘、零基数', '展示为空', '缺失值', null, [
  ['缺少收盘价', engine.subscription(1, null), null], ['内外盘均为0', engine.activeFlow(10, 0, 0), null],
  ['无历史基数', engine.turnoverMultiple(10, 0, 1), null], ['无首日份额', engine.allocationIndex(100, 0), null]
]);
const passed = checks.every(item => item.pass);
const report = {
  passed, sections: checks.length, passedSections: checks.filter(c => c.pass).length,
  observations: checks.reduce((n, item) => n + item.count, 0),
  dates: { live: flow.date, confirmedShares: dayDetail.date, comparison: [turnover.previous_date, turnover.date] },
  summary, closeComparison: comparison, confirmedSubscriptionYi: shareTotal, pnlByRound, checks,
  limits: [
    '没有原站服务端源码、采集任务与私有数据。已核对的结果覆盖所附快照与公开公式。',
    '默认成本轮次的起始日期由公开接口提供。最近低点的完整选取规则未知。',
    '较早轮次的单只份额公开到小数点后四位。累计成本与市值和接口汇总有细微舍入差。',
    '逐分钟实时拉取链路、程序运行期间的成交判断与账户身份未由这组收盘数据验证。'
  ]
};
fs.mkdirSync(path.dirname(outputFile), { recursive: true });
fs.writeFileSync(outputFile, JSON.stringify(report, null, 2) + '\n');
console.log(`${report.passedSections}/${report.sections} 项通过，共 ${report.observations} 个对照值。输出 ${outputFile}`);
if (!passed) process.exitCode = 1;
