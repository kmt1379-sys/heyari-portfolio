'use strict';
(() => {
  const el = id => document.getElementById(id);
  const cases = JSON.parse(el('examples').textContent);
  const meta = {
    order:{title:'자재 요청서',prompt:'두 작업장의 요청서를 합치고, 수량과 단가를 곱한 값이 기재 금액과 다른 행을 찾아주세요.',start:3,filter:'금액 차이 1건'},
    quality:{title:'출하검사표',prompt:'품번과 로트번호를 맨 앞에 놓고, 불합격인 제품은 그 이유를 확인할 수 있게 정리해 주세요.',start:1,filter:'불합격 1건'},
    mixed:{title:'자재 통합 목록',prompt:'엑셀과 CSV에 사진 두 장을 더해서 이름, 수량, 품목, 개수 순으로 정리해 주세요.',start:8,filter:'사진에서 읽은 10행'}
  };
  const fmt = n => typeof n === 'number' ? n.toLocaleString('ko-KR') : n;
  const links = [...document.querySelectorAll('[data-case]')];
  let current, selected, filtered=false, reviewed=false;
  function element(tag,text,cls){
    const node=document.createElement(tag);
    if(text!=null)node.textContent=text;
    if(cls)node.className=cls;
    return node;
  }
  function displayRows(){
    const {sources,origin,id}=current;
    const counts=sources.map(()=>0);
    return origin.map(([index,line],i)=>{
      const file=sources[index],source=file.rows[counts[index]++];
      const values=file.map.map(j=>source[j]);
      const calc=id==='order'?values[1]*values[4]:null;
      const diff=calc===null?0:values[5]-calc;
      if(diff && reviewed) values[5]=calc;
      const relevant=id==='order'?!!diff:id==='quality'?values[2]==='불합격':index>=2;
      return {file,line,index,source,values,calc,diff,relevant,i};
    });
  }
  function showRecord(r){
    const {file,line,source,diff,calc,index,i,values}=r;
    const {id,targets}=current;
    el('originRow').textContent='원본 '+line+'행';
    const box=el('inspection');
    const name=element('p',file.name,'filename');
    box.replaceChildren(name);
    if(id==='order'){
      const info=element('div',null,'audit');
      info.append(element('strong',fmt(source[file.map[1]])+' × '+fmt(source[file.map[4]])+'원 = '+fmt(calc)+'원'));
      if(diff){
        info.append(element('p','원본 '+fmt(source[file.map[5]])+'원과 '+fmt(Math.abs(diff))+'원 차이'));
        const action=element('button',reviewed?'원본 금액으로 되돌리기':fmt(calc)+'원으로 수정하기','fix');
        action.type='button';
        action.onclick=()=>{
          reviewed=!reviewed;
          render();
          box.querySelector('.fix').focus({preventScroll:true});
          el('notice').textContent=reviewed?'금액을 수정했습니다. 엑셀의 검토 기록에 수정한 열이 표시됩니다.':'원본 금액으로 돌아왔습니다.';
        };
        info.append(action);
      } else info.append(element('p','원본 금액과 일치합니다.'));
      box.append(info);
    } else if(id==='quality'){
      const info=element('div',null,'audit');
      info.append(element('strong',values[1]+'　'+values[2]),element('p',values[2]==='불합격'?'불량사유에 적힌 “'+values[3]+'”는 원본의 ‘부적합 원인’에서 가져왔습니다.':'불량사유에 원본의 ‘해당 없음’을 유지했습니다.'));
      box.append(info);
    } else if(index>=2){
      const a=element('a',null,'image-link'),img=document.createElement('img');
      a.href=img.src=index===2?'material.png':'files/issue.jpeg';
      img.alt=file.name+' 원본 확대';
      a.target='_blank';a.rel='noopener';
      a.append(img,element('small','원본 사진 확대 ↗'));
      box.append(a);
    }
    const grid=element('div',null,'map');
    for(const h of ['원본 열','결과 열','원본 값'])grid.append(element('small',h));
    targets.forEach((h,j)=>{
      const src=file.headers[file.map[j]],v=source[file.map[j]];
      const flag=id==='quality'?j===3:id==='mixed'?j===1:j===5&&diff;
      grid.append(element('span',src),element('span',h),element(flag?'b':'span',fmt(v)));
    });
    box.append(grid);
    if(id==='quality')box.append(element('p','품번 '+values[0]+'은 앞자리 0을 유지하도록 문자로 저장했습니다.','tip'));
    if(id==='mixed'&&i===8)box.append(element('p','처음에 50으로 읽었던 수량입니다. 다시 읽은 250을 사진과 대조해 보세요.','tip'));
  }
  function render(keepPosition=false){
    const {id,targets,sources}=current, conf=meta[id];
    const all=displayRows(), rows=all.filter(r=>!filtered||r.relevant);
    if(!rows.some(r=>r.i===selected))selected=rows[0].i;
    const corrected=id==='order'&&reviewed;
    el('notice').textContent='';
    el('desk').dataset.example=id;
    el('resultLabel').textContent=conf.title+' · '+(corrected?'수정 후':'통합 결과');
    el('size').textContent=sources.length+'개 파일　/　'+(filtered?rows.length+' / ':'')+all.length+'행';
    el('prompt').textContent='“'+conf.prompt+'”';
    el('focusButton').textContent=filtered?'전체 '+all.length+'행 보기':corrected?'수정한 1건':conf.filter;
    el('focusButton').setAttribute('aria-pressed',String(filtered));
    el('inputs').href='files/'+id+'-sources.zip';
    el('book').href='files/'+id+(corrected?'-reviewed':'')+'.xlsx';
    el('book').querySelector('span').textContent=corrected?'수정한 엑셀 받기':'결과 엑셀 받기';
    el('fileNote').textContent='전체 '+all.length+'행 · 검토 기록 · 열 연결';
    const paper=el('paper'), y=paper.scrollTop;
    const table=element('table');
    table.setAttribute('aria-label',conf.title+' 통합 결과');
    const head=table.createTHead().insertRow();
    ['행',...targets].forEach((k,j)=>{
      const th=element('th',k,typeof all[0].values[j-1]==='number'?'num':'');
      th.scope='col';head.append(th);
    });
    const body=table.createTBody();
    for(const r of rows){
      const row=body.insertRow(), btn=element('button',String(r.i+1));
      btn.type='button';
      btn.setAttribute('aria-label',(r.i+1)+'번째 결과 '+r.values[0]+' 원본 대조');
      btn.setAttribute('aria-pressed',String(r.i===selected));
      row.dataset.row=r.i;
      row.classList.toggle('active',r.i===selected);
      row.insertCell().append(btn);
      r.values.forEach((v,j)=>{
        const td=row.insertCell();td.textContent=fmt(v);
        td.dataset.col=targets[j];
        if(typeof v==='number')td.className='num';
        if((r.diff&&j===5)||(id==='quality'&&r.relevant&&j===2)||(id==='mixed'&&r.i===8&&j===1))td.classList.add(corrected?'corrected':'flag');
      });
      row.onclick=e=>{
        selected=r.i;render(true);
        if(e.detail===0)paper.querySelector('.active button').focus({preventScroll:true});
      };
    }
    paper.replaceChildren(table);
    const focus=body.querySelector('.active');
    paper.scrollTop=keepPosition?y:Math.max(0,focus.offsetTop-(paper.clientHeight-focus.offsetHeight)/2);
    showRecord(all[selected]);
  }
  function activate(){
    const id=location.hash.slice(1);
    const next=cases.find(x=>x.id===id)||cases[0];
    if(current===next)return;
    current=next;filtered=false;selected=meta[current.id].start;
    links.forEach(a=>{
      if(a.dataset.case===current.id)a.setAttribute('aria-current','true');
      else a.removeAttribute('aria-current');
    });
    el('desk').hidden=false;render();
  }
  el('focusButton').onclick=()=>{filtered=!filtered;render()};
  el('copy').onclick=async ()=>{
    const url=new URL(location.href);url.hash=current.id;url.search='';
    try{await navigator.clipboard.writeText(url.href);el('notice').textContent='예제 시작 주소를 복사했습니다. 수정 내용은 공유되지 않습니다.'}
    catch{const field=element('input');field.readOnly=true;field.value=url.href;field.setAttribute('aria-label','예제 주소');el('notice').replaceChildren('주소를 복사하세요. ',field);field.select()}
  };
  window.addEventListener('hashchange',activate);
  activate();
})();
