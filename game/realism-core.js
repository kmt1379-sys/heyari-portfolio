/* Reality v1 — pure, testable simulation rules. No DOM, no I/O. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SSIMReality = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function loanSchedule(loans, count) {
    const states = loans.map(l => ({ amount: Math.max(0, Number(l.amount) || 0),
      balance: Math.max(0, Number(l.amount) || 0), rate: Math.max(0, Number(l.rate) || 0) / 1200,
      months: Math.max(1, Math.floor(Number(l.months) || 1)), grace: Math.max(0, Math.floor(Number(l.grace) || 0)), type: l.type || 'principal' }));
    return Array.from({ length: count }, (_, t) => {
      let interest = 0, principal = 0;
      for (const l of states) {
        if (l.balance <= 0) continue;
        const m = t + 1, r = l.rate, i = l.balance * r;
        let p = 0;
        if (m >= l.months) p = l.balance;
        else if (m > l.grace && l.type !== 'bullet') {
          const left = l.months - m + 1;
          p = l.type === 'equal' ? (r ? l.balance * r / (1 - Math.pow(1 + r, -left)) : l.balance / left) - i
            : l.amount / Math.max(1, l.months - l.grace);
        }
        p = clamp(p, 0, l.balance); l.balance -= p; interest += i; principal += p;
      }
      return { interest, principal, payment: interest + principal, balance: states.reduce((s,l) => s+l.balance,0) };
    });
  }
  function dueBusinessDay(day, delay, isBusinessDay) {
    let left = Math.max(0, Math.floor(delay)); if (!left) return day;
    // bounded scan protects malformed holiday calendars
    for (let i = 0; left && i < 3660; i++) { day++; if (isBusinessDay(day)) left--; }
    if (left) throw new Error('No business day in calendar');
    return day;
  }
  function paymentSplit(revenue, fee, cardShare, isDelivery) {
    const gross = Math.max(0, revenue), cost = clamp(fee, 0, gross);
    const pending = isDelivery ? gross - cost : Math.max(0, gross * clamp(cardShare, 0, 1) - cost);
    return { immediate: gross - cost - pending, pending, fee: cost };
  }
  function addReceivable(queue, kind, due, amount) {
    if (!(amount > 0)) return;
    const q = queue.find(x => x.kind === kind && x.due === due);
    if (q) q.amount += amount; else queue.push({ kind, due, amount });
  }
  function settle(queue, day) {
    let total = 0;
    const remaining = queue.filter(o => { if (o.due <= day) { total += o.amount; return false; } return true; });
    return { total, remaining };
  }
  function groupFit(n, capacity, seatCapacity, stock, perPerson, menus, isTakeout) {
    if (!menus || n <= 0 || !(capacity >= n) || (!isTakeout && !(seatCapacity >= n)) || !(stock >= perPerson*n) || !(perPerson >= 0)) return false;
    return true;
  }
  // A group that pays more per head than the usual ticket also uses more ingredients per head.
  // Never below one portion per person; unquoted or malformed bookings use exactly one portion.
  function portionMultiple(quote, n, ticket) {
    return quote > 0 && n > 0 && ticket > 0 ? Math.max(1, quote/(n*ticket)) : 1;
  }
  // 단체가 머무는 시간(시간 단위). 일반 손님 체류 시간의 stayX배를 올림하고 1~stayMaxH시간으로 제한한다.
  function groupStayHours(stayMin, cfg) {
    const h = Math.ceil((stayMin > 0 ? stayMin : 60) * cfg.stayX / 60 - 1e-9);
    return Math.max(1, Math.min(cfg.stayMaxH, h));
  }
  // 단체 한 팀의 조리를 머무는 시간에 나눈다. left: 아직 응대하지 못한 인원, cap: 이번 시간에 쓸 수 있는 조리 능력,
  // later: 머무는 나머지 시간대의 예상 조리 능력(배열). 남은 인원을 남은 시간에 고르게 나누되,
  // 뒤 시간대의 능력이 모자라면 그만큼 앞에서 더 응대한다. 한 시간에 응대하는 인원은 그 시간의 능력(내림)을 넘지 않는다.
  // 반환: now(이번 시간 응대 인원), use(나머지 시간대별 예상 응대 인원), left(머무는 동안 끝내 응대하지 못할 인원).
  function groupShare(left, cap, later) {
    const whole = v => Math.max(0, Math.floor(v + 1e-9)), room = later.map(whole);
    const step = (rest, c, tail) => Math.max(0, Math.min(c, rest, Math.max(Math.ceil(rest / (tail.length + 1)), rest - tail.reduce((a, v) => a + v, 0))));
    let rest = whole(left); const now = step(rest, whole(cap), room), use = [];
    rest -= now;
    for (let j = 0; j < room.length; j++) { const k = step(rest, room[j], room.slice(j + 1)); use.push(k); rest -= k; }
    return { now, use, left: rest };
  }
  // 참을성이 lo~hi분에 고르게 퍼져 있을 때, wait분을 기다린 손님들이 참을성을 넘겨 기다린 시간의 평균.
  function meanOverWait(wait, lo, hi) {
    if (!(hi >= lo)) hi = lo;
    let sum = 0; for (let q = lo; q <= hi; q++) sum += Math.max(0, wait - q);
    return sum / (hi - lo + 1);
  }
  // 손님 한 명의 방문 한 번. outcome.sat은 가게의 그 시간대 만족도이고 대기 감점이 이미 들어 있으므로,
  // 개인의 참을성은 평균이 0이 되는 차이로만 더한다(대기를 두 번 깎지 않는다).
  // outcome.ref는 그 업종의 표준 만족도(보통으로 운영하는 가게의 방문 만족도)다. 충성도의 중립점과 만족·보통·아쉬움 표시는 이 값을 기준으로 한다.
  // 기억은 방문할 때마다 조금씩 흐려진다: 충성도가 중립(50)과의 차이의 loyaltyFade만큼 되돌아간 뒤 이번 방문의 경험을 더한다.
  // 그래서 충성도는 한쪽으로 끝없이 쌓이지 않고, 가게의 수준이 보통과 다른 만큼에 비례하는 곳에서 멈춘다.
  function customerExperience(p, outcome, day, cfg) {
    const good = outcome.served, ref = outcome.ref;
    const waitGap = Math.max(0, outcome.wait - p.patience) - meanOverWait(outcome.wait, cfg.patienceMin, cfg.patienceMax);
    const sat = good ? clamp(outcome.sat - Math.max(0, outcome.price - p.budgetRatio)*p.sensitivity*cfg.priceWeight - waitGap*cfg.waitWeight,0,100) : cfg.lostSat;
    const kept = 50 + (p.loyalty-50)*(1-(cfg.loyaltyFade||0));
    p.loyalty = clamp(kept + (good ? (sat-(ref+cfg.loyaltyNeutral))*cfg.loyaltyGain : -cfg.lostPenalty),0,100);
    p.lastDay = day; p.visits += good ? 1 : 0; p.lost += good ? 0 : 1;
    const level = sat >= ref + cfg.satBand ? '만족' : sat <= ref - cfg.satBand ? '아쉬움' : '보통';
    p.history.unshift({day, served:good, sat:Math.round(sat), wait:Math.round(outcome.wait), reason:good ? level : outcome.stock?'품절':'대기·인력 부족'});
    p.history.length = Math.min(p.history.length,cfg.historyMax);
    return sat;
  }
  function demandFactor(profiles, cfg) {
    if (!profiles.length) return 1;
    const avg = profiles.reduce((s,p)=>s+p.loyalty,0)/profiles.length;
    return clamp(1 + (avg-50)/50*cfg.memoryDemand, 1-cfg.memoryDemand, 1+cfg.memoryDemand);
  }
  function rivalWeek(state, input, cfg) {
    const r = { ...state };
    const sales = Math.max(0, input.marketSales * input.share * (input.sale ? cfg.saleSalesX : 1));
    const profit = sales * (1-input.cogsRate-(input.sale?cfg.saleMarginCut:0)) - r.fixed;
    r.cash += profit; r.lastSales = sales; r.lastProfit = profit; r.weeks++;
    r.bad = r.cash < 0 ? r.bad + 1 : 0;
    // A discount is an investment only if liquidity permits it.
    const action = r.bad >= cfg.closeAfter ? 'close' : profit < 0 && r.cash > r.fixed*cfg.reserveWeeks && !input.sale ? 'discount' : profit > r.fixed*cfg.qualityProfit && r.cash > r.fixed*(cfg.reserveWeeks+cfg.qualityReserve) ? 'quality' : 'hold';
    // 품질 투자로 올린 점수(up)는 매주 조금씩 줄고 투자한 주에만 다시 오른다. 유지하려면 계속 비용이 든다.
    r.up = (r.up || 0) * (1 - cfg.qualityDecay);
    if (action === 'quality') { r.cash -= r.fixed*cfg.qualityCost; r.up = Math.min(cfg.qualityMax, r.up + cfg.qualityGain); }
    // 남는 이익은 사장이 가져간다고 보고 운영자금은 고정비 몇 주치까지만 쌓인다.
    r.cash = Math.min(r.cash, r.fixed*cfg.cashCapWeeks);
    return { state:r, action };
  }
  // 저녁 체험 한 편의 결과. b는 한 편의 조건(app.js의 trialBoards가 data/economy.json에서 계산해 넘긴다), path는 세 선택이다.
  // path[0]: 0 단체를 받는다, 1 받지 않는다. path[1]: 재료를 얼마나 더 사는가(b.lots, 1번은 마트 할증). path[2]: 쉬는 직원에게 부탁하는 시간(b.cover).
  // 단체는 처리 능력·좌석·재료가 인원만큼 있어야 받을 수 있고(groupFit), 받지 못하면 예약금을 돌려준다. 남는 능력과 재료로 일반 손님을 받는다.
  // 카드 결제분(b.cardShare)은 오늘 들어오지 않으므로 월세를 내는 현금에 넣지 않는다. 같은 조건과 같은 선택은 언제나 같은 결과다.
  function shiftStory(b,path){
    const accept=path[0]===0, group=accept?b.group:0, deposit=accept?Math.round(b.group*b.price*b.depPct/1000)*1000:0;
    const lot=path[1]||0, buy=b.lots[lot]||0, supply=Math.round(buy*b.material*(lot===1?1+b.premium:1)), stock=b.stock+buy;
    const hours=b.cover[path[2]]||0, labor=Math.round(hours*b.hourPay);
    const capacity=Math.floor((b.staffH+hours)*b.perHour+1e-9);
    const ok=!!group&&groupFit(group,capacity,b.seats,stock*b.material,b.material,1,!!b.takeout);
    const reserved=ok?group:0, regular=Math.max(0,Math.min(stock-reserved,capacity-reserved,b.walk));
    const served=reserved+regular,lost=b.walk-regular+group-reserved,left=stock-served;
    const gross=served*b.price, paid=ok?deposit:0, balance=gross-paid;
    const split=paymentSplit(balance,Math.round(balance*b.cardShare*b.feeRate),b.cardShare,false);
    const cash=Math.round(b.cash+paid-supply-labor+split.immediate-b.rent);
    const margin=Math.round(gross-split.fee-b.stock*b.material-supply-labor);
    const seals=[cash>=0,(b.goalWalk?regular:served)>=b.goal&&(!accept||ok),left<=b.leftMax&&margin>0];
    return {group,deposit,buy,supply,stock,capacity,labor,hours,ok,regular,served,lost,left,gross,fee:split.fee,pending:Math.round(split.pending),cash,margin,seals,score:seals.filter(Boolean).length};
  }
  const policies=['직원 전담','사장 직접 근무','저가 판매','프리미엄'];
  // 운영 전략 비교(축약 실험). 달력과 전략의 값(c)은 data/economy.json의 realism.lab에서 온다.
  // 전략들이 함께 쓰는 달력. 시드마다 한 번 만든다.
  // 손님 지수(visits): 가게 편차 × 월 변동 × 경쟁 매장 할인 × 비 × 하루 변동. 비와 경쟁 매장 할인은 평균으로 나누므로 지수의 평균은 1이고 날마다의 차이만 남는다.
  // 돌발 지출(shock): 평균을 뺀 값이다. 창업 리허설의 「그 밖의 비용」에 이미 들어 있는 지출이 어느 날에 몰리는지만 나타낸다.
  function calendar(seed,days,noise,c){
    let state=seed>>>0;
    const random=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)+.5)/4294967296;
    const normal=()=>Math.sqrt(-2*Math.log(random()))*Math.cos(Math.PI*2*random());
    const rainMean=1-c.rainP*(1-c.rainX), rivalMean=1-c.rivalP*(1-c.rivalX), shockMean=c.shockP*(c.shockMin+c.shockMax)/2;
    const local=Math.max(c.floor.run,1+noise.run*normal());
    let month=1, rival=1;
    return Array.from({length:days},(_,d)=>{
      if(d%30===0){month=Math.max(c.floor.mon,1+noise.mon*normal());rival=(random()<c.rivalP?c.rivalX:1)/rivalMean;}
      const rain=(random()<c.rainP?c.rainX:1)/rainMean, short=random()<c.shortP?c.shortX:1;
      const shock=(random()<c.shockP?Math.round(c.shockMin+random()*(c.shockMax-c.shockMin)):0)-shockMean;
      return {visits:local*month*rival*rain*Math.max(c.floor.day,1+c.dayNoise*normal()),short,shock};
    });
  }
  // 수준 맞춤. 하루 처리 한도와 공급 차질 때문에 붐비는 날에는 손님을 다 받지 못한다. 그 몫은 창업 리허설의 계수에 이미 들어 있으므로
  // 보통 가게(가게 편차 1)의 「직원 전담」 하루 매출 min(level × 손님 지수, 한도)의 기대값이 1이 되는 level을 곱해 두 번 빼지 않게 한다.
  // ratio는 그 달의 수요가 안정기의 몇 배인지다. 개업 초기처럼 수요가 낮은 달은 한도에 덜 걸려 level이 1에 가깝다.
  // 난수 없이 합으로 구한다: 월 변동과 하루 변동은 표준편차 0.5 간격의 격자, 비와 경쟁 매장 할인은 두 값.
  // 값을 고쳐 한도가 평균 매출에 못 미치면 맞출 수 없으므로 반복 횟수만큼만 올린다.
  function calendarLevel(noise,c,ratio=1){
    const grid=[];for(let z=-5;z<=5;z+=.5)grid.push([z,Math.exp(-z*z/2)]);
    const total=grid.reduce((s,g)=>s+g[1],0);
    const bell=(sd,floor)=>grid.map(([z,w])=>[Math.max(floor,1+sd*z),w/total]);
    const pair=(p,x)=>{const mean=1-p*(1-x);return [[x/mean,p],[1/mean,1-p]];};
    let points=[[1,1]];
    for(const part of [bell(noise.mon,c.floor.mon),bell(c.dayNoise,c.floor.day),pair(c.rivalP,c.rivalX),pair(c.rainP,c.rainX)]){
      const next=[];for(const [v,w] of points)for(const [x,q] of part)next.push([v*x,w*q]);points=next;
    }
    const limit=c.capX/ratio, served=level=>points.reduce((s,[v,w])=>s+w*(c.shortP*Math.min(level*v,limit*c.shortX)+(1-c.shortP)*Math.min(level*v,limit)),0);
    let level=1;for(let i=0;i<12;i++)level/=served(level);
    return level;
  }
  // 개업 첫 달, 둘째 달, 셋째 달, 안정기의 level
  const trialLevels=base=>[0,1,2,3].map(t=>calendarLevel(base.noise,base.cal,base.p.rf[t]/base.p.rf[3]));
  // 한 전략의 열두 달. 수요·원가·인건비는 창업 리허설과 같은 계수(base.p)를 쓴다.
  // 하루 처리 한도(limit)는 안정기 하루 평균 매출의 capX배다.
  // 현금 부족이 stopDays일 이어지면 모의 폐업(closed)으로 세고, 손익은 전략끼리 같은 기간으로 비교하도록 끝까지 계산한다.
  function trial(base,weather,k,levels=trialLevels(base)){
    const c=base.cal, price=[1,1,c.lowPrice,c.highPrice][k],cost=[1,1,c.lowCost,c.highCost][k], p=base.p, wait=base.settle;
    const limit=base.demand*p.rf[3]/30*c.capX;
    let cash=base.start,profit=0,hours=0,first=0,below=0,closed=0,paidBack=0,earned=0,worst=cash,spent=0,delayed=0;
    const payments=new Float64Array(weather.length+wait+1);
    for(let d=0;d<weather.length;d++){
      const t=Math.floor(d/30), day=d+1, w=weather[d], owner=k===1&&d%7<c.ownerDays?Math.min(c.ownerMaxH,base.dailyH*c.ownerShare):0;
      const stage=Math.min(3,t), market=base.demand*p.rf[stage]/30;
      const demand=market*levels[stage]*w.visits*Math.pow(price,-base.elasticity);
      const rev=Math.min(demand,limit*w.short*(owner?c.ownerCapX:1))*price;
      const cogs=rev*p.cg*cost/price,fee=rev*p.cd;
      const split=paymentSplit(rev,fee,base.card,false);
      // Apply the staffing multiplier to required hours first. One hour by
      // the owner can substitute for at most one paid worker-hour.
      const staff=base.lab/30*Math.max(0,p.lm[0]-owner/base.dailyH);
      const expenses=cogs+rev*(p.ot+base.royalty)+w.shock;
      const service=base.debt[t]||{interest:0,principal:0};
      profit+=rev-fee-expenses-staff-(base.rent+base.util+base.dep+service.interest)/30;
      hours+=owner;spent+=staff;
      payments[d+wait]+=split.pending;delayed+=split.pending-payments[d];cash+=payments[d]+split.immediate-expenses;
      const cashExtra=base.cashExtras?.[t]||0;
      earned+=rev-fee-expenses-staff-(base.rent+base.util+cashExtra+service.interest+service.principal)/30;
      if(day%30===0){cash-=spent+base.rent+base.util+cashExtra+base.draw+service.interest+service.principal;spent=0;}
      if(cash<0&&!first)first=day;worst=Math.min(worst,cash);
      if(!paidBack&&earned>=base.invested&&day%30===0)paidBack=t+1;
      below=cash<0?below+1:0;if(below>=c.stopDays&&!closed)closed=day;
    }
    return {k,profit:Math.round(profit),net:Math.round(profit-hours*base.wage),hours:Math.round(hours),first,closed,paidBack,worst:Math.round(worst),cash:Math.round(cash),pending:Math.round(delayed)};
  }
  function paired(base,count,seed){
    const rows=[],levels=trialLevels(base);
    for(let j=0;j<count;j++){
      const key=(seed+Math.imul(j,2654435761))>>>0, days=calendar(key,360,base.noise,base.cal);
      for(let k=0;k<policies.length;k++)rows.push({run:j+1,seed:key,...trial(base,days,k,levels)});
    }
    const quant=(l,z)=>l.length?l.sort((x,y)=>x-y)[Math.floor((l.length-1)*z)]:null;
    const stats=policies.map((name,k)=>{
      const sub=rows.filter(x=>x.k===k),values=key=>sub.map(x=>x[key]),pos=key=>values(key).filter(Boolean);
      return {name,k,profit:quant(values('profit'),.5),net:quant(values('net'),.5),p10:quant(values('net'),.1),p90:quant(values('net'),.9),hours:quant(values('hours'),.5),risk:pos('first').length/count,first:quant(pos('first'),.5),closure:pos('closed').length/count,paidBack:quant(pos('paidBack'),.5),recovered:pos('paidBack').length/count};
    });
    return {stats,rows,seed,count,base};
  }


  // All cash amounts in the contract are VAT-inclusive won. A bond is a receivable.
  // The engine posts sales at fulfilment, separately from the card settlement queue.
  function franchiseLedger() {
    // Freeze the applicable charges at signing. Incomplete examples are read-only.
    function terms(r, options = {}) {
      if (!r || !r.reg || !r.date || r.viewOnly) return null;
      const bond = r.bondRange ? (r.bondRange.includes(options.bond) ? options.bond : r.bondRange[0]) : r.bond;
      const money = x => Number.isSafeInteger(x) && x >= 0;
      if (![r.entry, r.training, bond, r.fixed ?? 0, r.extra ?? 0].every(money)) return null;
      const share = ['net', 'gross', 'other'].includes(r.basis);
      const rate = options.direct && r.altRate != null ? r.altRate : r.rate;
      if (share ? !Number.isFinite(rate) || rate < 0 || rate > 100 :
          !['none', 'flat'].includes(r.basis) || !money(r.amount)) return null;
      const basis = r.basis === 'other' ? (options.net ? 'net' : 'gross') : r.basis;
      const timing = share ? 'next' : r.timing === 'unknown' ? 'end' : r.timing;
      if (timing !== 'end' && !r.due) return null;
      const vat = basis === 'net' ? options.vat : 0;
      if (!Number.isFinite(vat) || vat < 0) return null;
      const useExample = options.useInterior && r.interiorComparable === true && money(r.interior) &&
        Number.isFinite(r.interiorSqm) && r.interiorSqm > 0;
      return {
        vat, caseId: r.id, revision: r.date, kind: share ? 'share' : 'flat', basis, timing,
        entry: r.entry, training: r.training, bond, extra: r.extra ?? 0,
        rate: share ? rate : 0, amount: share ? 0 : r.amount, due: r.due,
        fixed: r.fixed ?? 0, fixedDue: r.fixedDue ?? null, fixedNext: !!r.fixedNext,
        waive: r.waive ?? 0, days: r.days,
        interior: useExample ? r.interior : null, interiorSqm: useExample ? r.interiorSqm : null,
        interiorMinimum: !!(useExample && r.interiorMinimum),
        initial: r.stockOnly && money(r.initial) ? r.initial : 0
      };
    }
    const total = t => t.entry + t.training + t.bond + t.extra + t.initial;
    const percent = t => (t.rate || 0) / (t.basis === 'net' ? 1 + t.vat / 100 : 1);
    const fee = (t, gross) => t.kind === 'flat' ? t.amount :
      Math.round(gross * Math.round(t.rate * 10000) / (t.basis === 'net' ? (100 + t.vat) * 10000 : 1000000));
    const lastDay = month => new Date(Math.floor(month/12), month%12+1, 0).getDate();
    const dueDay = (t,month) => t.timing==='end' ? lastDay(month) : t.due;
    const fixedDay = (t,month) => t.fixedDue==null || t.fixedDue===30 ? lastDay(month) : t.fixedDue;
    const deferred = t => t.kind==='share'||t.timing==='next';
    const create = t => ({
      terms: { ...t }, bond: t.bond, prepaid: t.initial, period: null, sales: 0, accrued: 0, bills: [],
      paid: 0, lastFlat: null, closed: false, log: [],
      fixedPaid: 0, fixedPeriod: null, fixedAccrued: 0, supply: 0, waived: 0
    });
    const note = (a, item) => {
      a.log.unshift(item);
      if (a.log.length > 12) a.log.pop();
    };
    function roll(a, month) {
      if (a.period === month) return;
      if (a.period !== null && a.accrued > 0)
        a.bills.push({ period: a.period, gross: a.sales, amount: a.accrued, due: a.period + 1 });
      if(a.period!==null && a.fixedAccrued>0) {
        a.bills.push({period:a.period,gross:0,amount:a.fixedAccrued,due:a.period+1,fixed:true});
        a.fixedAccrued=0;
      }
      a.period = month;
      a.sales = 0;
      a.accrued = 0;
      a.supply = 0;
    }
    // Count settled deliveries only. A threshold removes the liability once and
    // reverses the original expense, without creating a second cash receipt.
    function delivery(a, month, amount) {
      if (a.closed || !a.terms.waive || !(amount > 0)) return 0;
      roll(a,month);
      a.supply += amount;
      if (a.supply < a.terms.waive || !a.accrued) return 0;
      const refund = a.accrued;
      a.accrued = 0;
      a.waived += refund;
      return -refund;
    }
    // Difference of cumulative rounded amounts avoids rounding every individual sale.
    function sale(a, month, gross) {
      if (a.closed || !(gross > 0) || !Number.isFinite(gross)) return 0;
      roll(a, month);
      a.sales += gross;
      if (a.terms.kind !== 'share') return 0;
      const prev = a.accrued;
      a.accrued = fee(a.terms, a.sales);
      return a.accrued - prev;
    }
    function pay(a, month, day, opened) {
      const out = { cash: 0, expense: 0, items: [] };
      if (a.closed) return out;
      roll(a, month);
      const t = a.terms;
      if (opened && t.fixed && a.fixedPeriod !== month) {
        a.fixedPeriod=month;
        a.fixedAccrued=t.fixed;
        out.expense+=t.fixed;
      }
      if (a.fixedAccrued && !t.fixedNext && day>=fixedDay(t,month)) {
        out.items.push({period:month,amount:a.fixedAccrued,fixed:true});
        a.fixedAccrued=0;
      }
      if (t.kind==='flat' && opened && a.lastFlat!==month) {
        a.lastFlat=month;
        if (t.waive && a.supply>=t.waive) a.waived+=t.amount;
        else {
          a.accrued=t.amount;
          out.expense+=a.accrued;
        }
      }
      if (t.kind==='flat' && !deferred(t) && a.accrued && day>=dueDay(t,month)) {
        out.items.push({period:month,amount:a.accrued});
        a.accrued=0;
      }
      a.bills = a.bills.filter(b => {
        if (month < b.due || (month === b.due && day < (b.fixed?fixedDay(t,month):dueDay(t,month)))) return true;
        out.items.push(b);
        return false;
      });
      for (const row of out.items) {
        out.cash += row.amount;
        if(row.fixed)a.fixedPaid+=row.amount;
        else a.paid+=row.amount;
        note(a, { ...row, month, day });
      }
      return out;
    }
    // Use the same due dates as pay(), without changing the ledger.
    // Forward simulation never adds future sales or supplies.
    function forecast(a, month, day) {
      if (a.closed || a.period == null) return 0;
      const upcoming = (amount, next, due, period, accrued) => {
        if (day !== due) return 0;
        if (!next) return period === month ? accrued : amount;
        if (month === a.period + 1) return accrued;
        return month > a.period + 1 ? amount : 0;
      };
      const t = a.terms;
      const due = dueDay(t,month), fixed = fixedDay(t,month);
      const bills = a.bills.reduce((n,b) => n + (b.due === month && day === (b.fixed ? fixed : due) ? b.amount : 0), 0);
      return bills + upcoming(t.amount, deferred(t), due, a.lastFlat, a.accrued)
        + upcoming(t.fixed, t.fixedNext, fixed, a.fixedPeriod, a.fixedAccrued);
    }
    const outstanding = a => a.closed ? 0 : a.bills.reduce((s,b) => s + b.amount, a.accrued+(a.fixedAccrued||0));
    const value = a => a.closed ? 0 : a.bond + (a.prepaid || 0) - outstanding(a);
    function close(a) {
      if (a.closed) return;
      a.exitBalance = value(a);
      a.bond = 0;
      a.prepaid = 0;
      a.bills = [];
      a.accrued = 0;
      a.fixedAccrued=0;
      a.closed = true;
    }
    return { terms, total, fee, percent, dueDay, fixedDay, deferred, create, sale, delivery, pay, forecast, outstanding, value, close };
  }

  // 포장은 좌석을 쓰지 않는다. 포장·매장 수요를 나눠 더할 때 생기는 오차를 피해 총수요를 직접 한도로 쓴다.
  function serviceSlots(available,capacity,seatCapacity,takeout) {
    return Math.floor(Math.min(available,capacity,seatCapacity+available*takeout));
  }

  // 실제 시간 처리식과 같은 조리·좌석 한도와 다음 시간까지 남을 수 있는 인원을 사용한다.
  function servicePressure({available,capacity,staffCount,seatCapacity,takeout,patience,closing,soldOut,hour}) {
    const seats=seatCapacity+available*takeout;
    const slots=serviceSlots(available,capacity,seatCapacity,takeout);
    const queue=closing || soldOut ? 0 : Math.floor(capacity*patience/60);
    const excess=soldOut ? 0 : Math.max(0,available-slots-queue);
    const reason=soldOut?'supply':capacity<=0&&!staffCount?'staff':seats<capacity?'seat':'kitchen';
    const load=slots+queue ? Math.round(available*100/(slots+queue)) : null;
    return {hour,slots,queue,excess,reason,load};
  }

  // 시간당 필요 인원은 max(1, ceil(load − allowance)). 수요를 같은 비율로 키울 때
  // 바로 전·다음 구간의 중점을 찾는다. 동시에 바뀌는 시간대는 한 경계로 센다.
  function demandNeighbor(loads,allowance) {
    const steps=new Map();
    for(const x of loads){
      if(!(x>0&&Number.isFinite(x)))continue;
      const count=Math.max(1,Math.ceil(x-allowance));
      // 양옆 구간의 중점에는 각 방향으로 가까운 경계 두 개씩만 필요하다.
      for(const n of [count-2,count-1,count,count+1]){
        if(n<1)continue;
        const at=(n+allowance)/x;
        steps.set(at,(steps.get(at)||0)+1);
      }
    }
    // 같은 인원 경계도 곱셈과 나눗셈의 반올림 탓에 마지막 몇 비트가 다를 수 있다.
    // 현재 인원 계산과 같은 방향에 놓인 경계만 합친다.
    const ordered=[];
    for(const at of [...steps.keys()].sort((a,b)=>a-b)){
      const prior=ordered.at(-1);
      if(prior!==undefined&&(prior<1)===(at<1)&&at-prior<=4*Number.EPSILON*at){
        steps.set(prior,steps.get(prior)+steps.get(at));
      }else ordered.push(at);
    }
    const i=ordered.findIndex(x=>x>=1);
    if(i<0)return null;
    const left=ordered[i-1]||0,right=ordered[i],center=(left+right)/2;
    if(center===1||(!left&&center>1))return null;
    const lower=center>1;
    const other=lower?((ordered[i-2]||0)+left)/2:(right+ordered[i+1])/2;
    const weight=(1-center)/(other-center);
    if(!Number.isFinite(weight)||weight<=0)return null;
    return {change:lower?-steps.get(left):steps.get(right),weight:Math.min(1,weight)};
  }

  return { demandNeighbor, serviceSlots, servicePressure, franchise: franchiseLedger(), shiftStory, paired, calendar, calendarLevel, trialLevels, trial, policies, loanSchedule, dueBusinessDay, paymentSplit, addReceivable, settle, groupFit, groupStayHours, groupShare, portionMultiple, meanOverWait, customerExperience, demandFactor, rivalWeek };
});
