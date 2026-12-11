(() => {
  'use strict';
  function mount() {
    const toggle=document.getElementById('floating-nav');
    const dialog=document.getElementById('page-nav-dialog');
    dialog.querySelector('nav').innerHTML=document.getElementById('nav-links').innerHTML;
    dialog.querySelector('nav').addEventListener('click',e=>{
      const link=e.target.closest('a');
      if(link){dialog.close();document.getElementById(link.hash.slice(1))?.focus({preventScroll:true});}
    });
    const compact=dialog.querySelector('[data-nav-compact]');
    function read(key){try{return JSON.parse(localStorage.getItem('etf.nav.'+key));}catch{return null;}}
    function save(key,value){try{localStorage.setItem('etf.nav.'+key,JSON.stringify(value));}catch{}}
    function setCompact(enabled) {
      toggle.classList.toggle('compact',enabled);
      compact.setAttribute('aria-pressed',String(enabled));
      compact.textContent=enabled?'展开导航按钮':'收起导航按钮';
    }
    function place(x,y) {
      const clamp=(n,max)=>Math.max(4,Math.min(n,max-4));
      toggle.style.left=clamp(x,innerWidth-toggle.offsetWidth)+'px';
      toggle.style.top=clamp(y,innerHeight-toggle.offsetHeight)+'px';
      toggle.style.bottom='auto';
    }
    setCompact(read('compact')===true);
    const saved=read('position');
    if(Array.isArray(saved)&&saved.length===2&&saved.every(Number.isFinite))place(...saved);
    compact.onclick=()=>{const enabled=!toggle.classList.contains('compact');setCompact(enabled);save('compact',enabled);dialog.close();};
    let start,hold,dragging=false,ignoreClick=false;
    toggle.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      ignoreClick=false;
      start={x:e.clientX,y:e.clientY,left:toggle.offsetLeft,top:toggle.offsetTop,id:e.pointerId};
      clearTimeout(hold);
      hold=setTimeout(()=>{if(!start)return;dragging=true;toggle.setPointerCapture(start.id);toggle.dataset.drag='true';},380);
    });
    toggle.addEventListener('pointermove',e=>{
      if(!start||e.pointerId!==start.id)return;
      if(dragging)place(start.left+e.clientX-start.x,start.top+e.clientY-start.y);
      else if(Math.hypot(e.clientX-start.x,e.clientY-start.y)>9){clearTimeout(hold);start=null;}
    });
    const end=()=>{
      clearTimeout(hold);
      if(dragging){save('position',[toggle.offsetLeft,toggle.offsetTop]);ignoreClick=true;}
      dragging=false;start=null;delete toggle.dataset.drag;
    };
    toggle.onpointerup=toggle.onpointercancel=toggle.onlostpointercapture=end;
    toggle.onpointerleave=()=>{if(!dragging)end();};
    toggle.onclick=e=>{if(ignoreClick&&e.detail){ignoreClick=false;return;}dialog.showModal();};
    window.addEventListener('resize',()=>{if(toggle.style.left)place(toggle.offsetLeft,toggle.offsetTop);});
    const cards=new Map(),closed=read('closed')||{};
    for(const card of document.querySelectorAll('section.card[id]')){
      const heading=card.querySelector('h2,h3');
      if(!heading)continue;
      const button=document.createElement('button'),label=heading.textContent.trim();
      button.type='button';button.className='column-toggle';
      button.setAttribute('aria-controls',[...card.children].map((node,i)=>node.id||(node.id='part-'+card.id+'-'+i)).join(' '));
      card.append(button);
      function expand(open){
        card.classList.toggle('column-closed',!open);
        button.textContent=open?'收起栏目':'展开 · '+label;
        button.setAttribute('aria-label',(open?'收起':'展开')+label);
        button.setAttribute('aria-expanded',String(open));
        closed[card.id]=!open;
      }
      expand(!closed[card.id]);cards.set(card,expand);
      button.onclick=()=>{expand(card.classList.contains('column-closed'));save('closed',closed);};
    }
    for(const [open,label] of [[false,'收起所有栏目'],[true,'展开所有栏目']]){
      const button=document.createElement('button');button.type='button';button.textContent=label;
      compact.after(button);button.onclick=()=>{cards.forEach(fn=>fn(open));save('closed',closed);};
    }
    function reveal(hash){
      if(!hash)return;
      let id;try{id=decodeURIComponent(hash.slice(1));}catch{return;}
      const target=document.getElementById(id),card=target?.closest('section.card');
      if(cards.has(card)&&card.classList.contains('column-closed')){cards.get(card)(true);save('closed',closed);}
    }
    document.addEventListener('click',event=>{const link=event.target.closest('a[href^="#"]');if(link)reveal(link.hash);},true);
    window.addEventListener('hashchange',()=>reveal(location.hash));reveal(location.hash);
    const resources=[
      ['market-bias','了解乖离率指标','https://qhweb.eastmoney.com/videos/10/1889158.html'],
      ['margin-changes','了解融资融券','https://star.sse.com.cn/services/tradingservice/margin/home/'],
      ['gold-trends','央行黄金储备与金价','https://market.etftrack.cc.cd/#gold-reserves-section']
    ];
    for(const [id,label,url] of resources){
      const link=document.createElement('a');link.href=url;link.textContent=label+' ↗';
      link.target='_blank';link.rel='noopener noreferrer';document.querySelector('#'+id+' .section-head')?.append(link);
    }
  }
  window.ETFPageNav={mount};
})();
