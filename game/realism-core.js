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
  function customerExperience(p, outcome, day, cfg) {
    const good = outcome.served;
    const sat = good ? clamp(outcome.sat - Math.max(0, outcome.price - p.budgetRatio)*p.sensitivity*35 - Math.max(0,outcome.wait-p.patience)*.45,0,100) : 10;
    p.loyalty = clamp(p.loyalty + (good ? (sat-58)*cfg.loyaltyGain : -cfg.lostPenalty),0,100);
    p.lastDay = day; p.visits += good ? 1 : 0; p.lost += good ? 0 : 1;
    p.history.unshift({day, served:good, sat:Math.round(sat), wait:Math.round(outcome.wait), reason:good ? (sat>=65?'만족':'아쉬움') : outcome.stock?'품절':'대기·인력 부족'});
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
    const action = r.bad >= cfg.closeAfter ? 'close' : profit < 0 && r.cash > r.fixed*cfg.reserveWeeks && !input.sale ? 'discount' : profit > r.fixed*.35 && r.cash > r.fixed*(cfg.reserveWeeks+3) ? 'quality' : 'hold';
    if (action === 'quality') r.cash -= r.fixed*.15;
    return { state:r, action };
  }
  // Three short narratives. The conditions are identical on replay.
  const boards=[
    {name:'월세 나가는 날',group:12,walk:15,cash:975000,rent:1000000,stock:15,cap:9,price:8200,material:2700,weather:'인천 · 퇴근길 소나기',hint:'회사 송별회래요. 따뜻한 음료 열두 잔, 한 번에 될까요?',goal:21},
    {name:'막차 전, 마지막 공연',group:16,walk:25,cash:1045000,rent:1000000,stock:19,cap:13,price:9000,material:2900,weather:'인천 · 야외 공연',hint:'공연팀이 6시에 떠나요. 열여섯 명이 함께 앉을 자리를 찾고 있어요.',goal:32},
    {name:'골목의 첫눈',group:10,walk:12,cash:991000,rent:1000000,stock:11,cap:7,price:10500,material:3300,weather:'인천 · 대설 예보',hint:'눈길을 뚫고 독서 모임이 온대요. 오늘 모임은 열 분이에요.',goal:11}
  ];
  function shiftStory(i,path){
    const b=boards[i], accept=path[0]===0, group=accept?b.group:0, deposit=accept?Math.round(b.group*b.price*.4/1000)*1000:0;
    const buy=[0,8,18][path[1]]||0, supply=Math.round(buy*b.material*(buy===8?1.24:1)), stock=b.stock+buy;
    const labor=[0,0,48000][path[2]]||0, hours=path[2]===1?4:0;
    const capacity=b.cap+([0,13,21][path[2]]||0);
    const ok=!!group&&groupFit(group,capacity,18,stock*b.material,b.material,1,false);
    const reserved=ok?group:0, regular=Math.min(stock-reserved,capacity-reserved,b.walk);
    const served=reserved+regular,lost=b.walk-regular+group-reserved,waste=stock-served;
    const gross=served*b.price, balance=gross-(ok?deposit:0);
    const split=paymentSplit(balance,Math.round(balance*.012),.72,false);
    const cash=Math.round(b.cash+(ok?deposit:0)-supply-labor+split.immediate-b.rent);
    const margin=Math.round(gross-split.fee-b.stock*b.material-supply-labor-hours*12000);
    const seals=[cash>=0,(i===2?regular:served)>=b.goal&&(!accept||ok),waste<=3&&margin>0];
    return {group,deposit,buy,supply,stock,capacity,labor,hours,ok,regular,served,lost,waste,gross,pending:Math.round(split.pending),cash,margin,seals,score:seals.filter(Boolean).length};
  }
  const policies=['직원 전담','사장 직접 근무','저가 판매','프리미엄'];
  // Shared calendar is generated once per seed, outside the strategy loop.
  function calendar(seed,days,noise){
    let state=seed>>>0;
    const random=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)+.5)/4294967296;
    const normal=()=>Math.sqrt(-2*Math.log(random()))*Math.cos(Math.PI*2*random());
    const local=Math.max(.55,1+noise.run*normal());
    let month=1, rival=1;
    return Array.from({length:days},(_,d)=>{
      if(d%30===0){month=Math.max(.6,1+noise.mon*normal());rival=random()<.25?.88:1;}
      const rain=random()<.22?.79:1.045, short=random()<.035?.72:1;
      const shock=random()<.008?Math.round(80000+random()*340000):0;
      return {visits:local*month*rival*rain*Math.max(.35,1+.15*normal()),short,shock};
    });
  }
  function trial(base,weather,k){
    const price=[1,1,.9,1.15][k],cost=[1,1,.96,1.16][k], p=base.p;
    let cash=base.start,profit=0,hours=0,first=0,below=0,closed=0,paidBack=0,earned=0,worst=cash,spent=0,delayed=0;
    const payments=new Float64Array(weather.length+3);
    for(let d=0;d<weather.length;d++){
      const t=Math.floor(d/30), day=d+1, w=weather[d], owner=k===1&&d%7<5?Math.min(6,base.dailyH*.8):0;
      const factor=p.rf[Math.min(3,t)], market=base.demand*factor/30;
      const demand=market*w.visits*Math.pow(price,-base.elasticity);
      const rev=Math.min(demand,base.demand/30*1.37*w.short*(owner?.95:1))*price;
      const cogs=rev*p.cg*cost/price,fee=rev*p.cd;
      const split=paymentSplit(rev,fee,base.card,false);
      // Apply the staffing multiplier to required hours first. One hour by
      // the owner can substitute for at most one paid worker-hour.
      const staff=base.lab/30*Math.max(0,p.lm[0]-owner/base.dailyH);
      const expenses=cogs+rev*(p.ot+base.royalty)+w.shock;
      const service=base.debt[t]||{interest:0,principal:0};
      profit+=rev-fee-expenses-staff-(base.rent+base.util+base.dep+service.interest)/30;
      hours+=owner;spent+=staff;
      cash+=payments[d]+split.immediate-expenses;payments[d+2]+=split.pending;delayed+=split.pending-payments[d];
      earned+=rev-fee-expenses-staff-(base.rent+base.util+service.interest+service.principal)/30;
      if(day%30===0){cash-=spent+base.rent+base.util+base.draw+service.interest+service.principal;spent=0;}
      if(cash<0&&!first)first=day;worst=Math.min(worst,cash);
      if(!paidBack&&earned>=base.invested&&day%30===0)paidBack=t+1;
      below=cash<0?below+1:0;if(below>=30){closed=day;break;}
    }
    return {k,profit:Math.round(profit),net:Math.round(profit-hours*base.wage),hours:Math.round(hours),first,closed,paidBack,worst:Math.round(worst),cash:Math.round(cash),pending:Math.round(delayed)};
  }
  function paired(base,count,seed){
    const rows=[];
    for(let j=0;j<count;j++){
      const key=(seed+Math.imul(j,2654435761))>>>0, days=calendar(key,360,base.noise);
      for(let k=0;k<policies.length;k++)rows.push({run:j+1,seed:key,...trial(base,days,k)});
    }
    const quant=(l,z)=>l.length?l.sort((x,y)=>x-y)[Math.floor((l.length-1)*z)]:null;
    const stats=policies.map((name,k)=>{
      const sub=rows.filter(x=>x.k===k),values=key=>sub.map(x=>x[key]),pos=key=>values(key).filter(Boolean);
      return {name,k,profit:quant(values('profit'),.5),net:quant(values('net'),.5),p10:quant(values('net'),.1),p90:quant(values('net'),.9),hours:quant(values('hours'),.5),risk:pos('first').length/count,first:quant(pos('first'),.5),closure:pos('closed').length/count,paidBack:quant(pos('paidBack'),.5),recovered:pos('paidBack').length/count};
    });
    return {stats,rows,seed,count,base};
  }


  return { shiftStory, boards, paired, calendar, trial, policies, loanSchedule, dueBusinessDay, paymentSplit, addReceivable, settle, groupFit, customerExperience, demandFactor, rivalWeek };
});
