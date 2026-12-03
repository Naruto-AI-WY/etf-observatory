/* Private notebook, local inbox, and questions answered from the displayed observatory data. */
window.ETFCommunity = (() => {
  'use strict';
  const prefix='etf-observatory/v1/';
  const local=/^http:$/.test(location.protocol) && ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  const $=(host,selector)=>host.querySelector(selector);
  const amount=(n,digits=2)=>Number.isFinite(n)?n.toLocaleString('zh-CN',{minimumFractionDigits:digits,maximumFractionDigits:digits}):'—';
  const day=v=>String(v||'').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
  const when=stamp=>String(stamp||'').replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/,'$1-$2-$3 $4:$5:$6');
  const cnTime=n=>new Date(n*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
  function store(key,value){
    try{localStorage.setItem(prefix+key,JSON.stringify(value));return true;}catch{return false;}
  }
  function read(key,fallback){
    try{return JSON.parse(localStorage.getItem(prefix+key))??fallback;}catch{return fallback;}
  }
  function node(tag,content,cls){
    const n=document.createElement(tag);n.textContent=content;if(cls)n.className=cls;return n;
  }
  async function api(route,data){
    const response=await fetch('/live/community/'+route,{method:data?'POST':'GET',credentials:'same-origin',cache:'no-store',
      signal:AbortSignal.timeout(route==='ask'?42000:9000),...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
    if(!response.headers.get('Content-Type')?.includes('application/json'))throw Error('未连接本机收件箱。');
    const result=await response.json();if(!response.ok)throw Error(result.error||'请求失败，请稍后重试。');return result;
  }
  function observations(D,question){
    const home=window.ReferenceHomeData.read(D),p=home.points.at(-1),volume=home.volume||{};
    const reference=home.referenceBatch;
    const stamp=day(home.date)+' '+home.time+' · '+home.sourceLabel;
    const q=String(question).trim(),code=q.match(/\b\d{6}\b/)?.[0];
    const bits=[],links=[];
    function add(text,id,label){bits.push(text);links.push([id,label]);}
    if(code){
      const flow=D['live-flow'],row=flow?.items?.find(r=>r.code===code&&r.date===flow.date);
      const fund=D.dashboard.etfs.find(r=>r.code===code);
      add(row?(fund?.name||row.name)+'（'+code+'），报价 '+when(row.ts)+'。现价 '+amount(row.price,3)+' 元，涨跌 '+amount(row.pct)+'%，成交 '+amount(row.amount_yi)+' 亿元。':'当前行情没有 '+code+' 的报价。','etf-watchlist','逐只行情');
    }
    if(/同批|参考站|原站|对账|核对/.test(q)){
      const count=D['reference-home']?.flow?.core_count;
      add(reference?'原站批次 '+day(reference.date)+' '+reference.time+'，'+(Number.isInteger(count)?count+' 只重点 ETF':'重点池')+'成交 '+amount(reference.amount)+' 亿元，估算买入 '+amount(reference.buy)+' 亿元、卖出 '+amount(reference.sell)+' 亿元、净额 '+amount(reference.net)+' 亿元。':'暂未收到可核对的原站批次。','market-overview','核对原站批次');
    } else if(!code && /上班|护盘|方向|净买|买入|卖出|资金|重点池|成交/.test(q) && !/热门|两日|十只|10只/.test(q)){
      add(p?stamp+'。重点池 '+home.coverage+'/'+home.poolCount+' 只，成交 '+amount(p.amount)+' 亿元，估算买入 '+amount(p.buy)+' 亿元、卖出 '+amount(p.sell)+' 亿元，净额 '+amount(p.net)+' 亿元（'+amount(p.netPct)+'%）。'+(p.title||'')+'。盘口无法识别具体账户。':'尚无有效的重点池报价。','market-overview','首页重点池');
    }
    if(/份额|申购|申赎|赎回/.test(q)){
      const last=D.dashboard.history.pool.findLast(r=>Number.isFinite(r.delta_yi));
      if(last)add(day(last.date)+' 已披露的重点池合计 '+amount(last.shares_yi)+' 亿份，较上个交易日变化 '+amount(last.delta_yi)+' 亿份，覆盖 '+last.core_count+' 只。','share-trends','逐日份额');
    }
    if(/市场量能|全市场|预测|缩量|放量/.test(q) && !/15|十五|基金/.test(q)){
      add(day(volume.date)+' '+(volume.time||'')+' 量能档位，实际累计 '+amount(volume.actual)+' 亿元，预测全天 '+amount(volume.predicted)+' 亿元，较前日 '+amount(volume.changePct)+'%。','market-volume','市场量能');
    }
    if(/两融|融资|融券/.test(q)){
      const latest=D['market-history']?.margin?.at(-1);
      if(latest)add(day(latest[0])+' 全市场融资余额 '+amount(latest[1])+' 亿元，融券余额 '+amount(latest[2])+' 亿元。','margin-changes','融资融券');
    }
    if(/黄金|金价/.test(q)){
      const quote=document.getElementById('ref-gold-quote')?.innerText?.trim(),time=document.getElementById('ref-gold-status')?.textContent;
      const fallback=D['gold-spot'];
      add(quote&&time?time+'。'+quote.replace(/\s+/g,' '):'随包黄金快照 '+(fallback?.price_as_of||fallback?.updated_at||'—')+'，'+amount(fallback?.spot_usd_oz)+' 美元/盎司。','gold-trends','黄金行情');
    }
    if(/热门|两日|对比|10只/.test(q)){
      const t=D['live-turnover'],last=t?.aggregate?.today?.at(-1),previous=t?.aggregate?.previous?.find(r=>r.time===last?.time);
      if(last)add(day(t.date)+' '+last.time+'，'+(t.source||'两日分时行情')+'。热门池 '+t.comparison_count+' 只可比 ETF 成交 '+amount(last.amount_yi)+' 亿元，上日同一时点 '+amount(previous?.amount_yi)+' 亿元。','etf-turnover','两日成交');
    }
    if(/基线|15\s*分钟|十五分钟|倍数/.test(q)){
      add('监控池用已结束的 15 分钟成交额除以最多四个历史交易日同一时段的均额。早盘和午后分别计时，达到 2 倍就记为放量。','etf-monitor','窗口与逐日依据');
    }
    if(!bits.length)add('可以查询重点池买卖、份额变化、市场量能、融资、黄金，或输入六位 ETF 代码查当期报价。','data-method','指标口径');
    return {text:bits.join('\n\n'),links};
  }
  function assistant(D){
    const wrapper=node('aside','','ec-assistant');
    wrapper.innerHTML='<section id="ec-chat" class="ec-chat" role="dialog" aria-labelledby="ec-chat-title" hidden><header><div><strong id="ec-chat-title">行情问答</strong><small>回答附数据时间与栏目</small></div><button type="button" data-clear>清空记录</button><button type="button" data-close aria-label="收起问答">×</button></header><div class="ec-chat-log" role="log" aria-live="polite" aria-label="对话记录"></div><div class="ec-examples" aria-label="示例问题"></div><form class="ec-ask-form"><label class="ec-model-select" hidden>回答方式 <select aria-label="选择回答方式"><option value="rules">站内取数</option></select></label><label for="ec-question">输入行情问题</label><textarea id="ec-question" rows="2" maxlength="2000" required placeholder="例如，510300 当前成交多少？"></textarea><div class="ec-compose-foot"><small data-chat-state>使用本页数据，记录保存在本浏览器。</small><button type="submit">提问</button></div></form></section><div class="ec-launch"><button type="button" data-open aria-label="打开行情问答" aria-controls="ec-chat" aria-expanded="false">行情问答</button><button type="button" data-compact aria-label="折叠问答入口" aria-pressed="false">‹</button></div>';
    document.body.append(wrapper);
    const panel=$(wrapper,'.ec-chat'),launch=$(wrapper,'[data-open]'),compact=$(wrapper,'[data-compact]'),input=$(wrapper,'textarea'),log=$(wrapper,'.ec-chat-log');
    const form=$(wrapper,'form'),mode=$(wrapper,'select'),state=$(wrapper,'[data-chat-state]');
    const allowedLinks=new Set(['market-overview','etf-watchlist','etf-monitor','etf-turnover','margin-changes','market-volume','gold-trends','share-trends','data-method']);
    const loaded=read('chat',[]);let entries=(Array.isArray(loaded)?loaded:[]).filter(e=>e && typeof e.q==='string' && typeof e.a==='string').slice(-24),pending=false,revision=0;
    function addMode(value,title){
      if([...mode.options].some(o=>o.value===value))return;
      mode.add(new Option(title,value));mode.parentElement.hidden=false;
    }
    const modelOptions={expectedInputs:[{type:'text',languages:['zh']}],expectedOutputs:[{type:'text',languages:['zh']}]};
    async function deviceCheck(){
      try{const result=await window.LanguageModel?.availability?.(modelOptions);
        if(['available','downloadable','downloading'].includes(result))addMode('device',result==='available'?'设备 AI':'设备 AI（需下载）');
      }catch{ /* The browser may have no Chinese-language model. */ }
    }
    function draw(){
      log.replaceChildren();
      for(const e of entries){
        log.append(node('p',e.q,'ec-question'),node('p',e.a,'ec-answer'));
        const refs=node('div','','ec-refs');
        for(const [id,title] of (Array.isArray(e.links)?e.links:[]).filter(r=>Array.isArray(r)&&allowedLinks.has(r[0]))){
          const link=node('a',String(title));link.href='#'+id;link.onclick=()=>opened(false);refs.append(link);
        }
        log.append(refs);
      }
      log.scrollTop=log.scrollHeight;
    }
    function opened(open){
      panel.hidden=!open;launch.setAttribute('aria-expanded',String(open));
      if(open){deviceCheck();input.focus({preventScroll:true});log.scrollTop=log.scrollHeight;}
      else launch.focus({preventScroll:true});
    }
    launch.onclick=()=>opened(panel.hidden);$(wrapper,'[data-close]').onclick=()=>opened(false);
    wrapper.onkeydown=e=>{if(e.key==='Escape'&&!panel.hidden){e.preventDefault();opened(false);}};
    function collapse(value){
      wrapper.classList.toggle('ec-mini',value);compact.textContent=value?'›':'‹';
      compact.setAttribute('aria-pressed',String(value));compact.setAttribute('aria-label',value?'展开问答入口':'折叠问答入口');
      if(value&&!panel.hidden)opened(false);
    }
    collapse(read('compact',false)===true);
    compact.onclick=()=>{const next=!wrapper.classList.contains('ec-mini');collapse(next);store('compact',next);};
    $(wrapper,'[data-clear]').onclick=()=>{revision++;entries=[];store('chat',[]);draw();state.textContent='已清空本浏览器的问答记录。';};
    async function ask(q){
      if(pending||!q.trim())return;
      const ver=revision;pending=true;form.querySelector('[type=submit]').disabled=true;
      state.textContent='正在读取…';
      try{
        const answer=observations(D,q);
        if(mode.value!=='rules'){
          const context=[answer.text,observations(D,'重点池原站核对').text,observations(D,'份额与市场量能').text].join('\n');
          if(mode.value==='device'){
            let session;
            try{session=await window.LanguageModel.create(modelOptions);
              answer.text=await session.prompt('根据本页公开观测用中文回答问题。保留日期、来源与单位，缺失值请直说。\n'+context+'\n问题：'+q);}
            finally{session?.destroy();}
          }else{const result=await api('ask',{question:q,context});answer.text=result.text;}
        }
        if(ver!==revision)return;
        entries.push({q,a:answer.text,links:answer.links});entries=entries.slice(-24);
        const saved=store('chat',entries);input.value='';draw();state.textContent=saved?'已保存在本浏览器。':'记录仅在本次页面中保留。';
      }catch(err){state.textContent=err.message||'回答暂时不可用，请重试。';}
      finally{pending=false;form.querySelector('[type=submit]').disabled=false;}
    }
    mode.onchange=()=>{state.textContent=mode.value==='server'?'提问时将把问题与公开行情上下文发给本机配置的模型服务。':mode.value==='device'?'使用设备模型。首次提问可能需要浏览器下载模型。':'使用本页数据，记录保存在本浏览器。';};
    form.onsubmit=e=>{e.preventDefault();ask(input.value.trim());};
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();form.requestSubmit();}};
    for(const text of ['重点池买卖方向如何？','最近份额有什么变化？','黄金和融资数据怎么样？']){
      const b=node('button',text);b.type='button';b.onclick=()=>{input.value=text;form.requestSubmit();};$(wrapper,'.ec-examples').append(b);
    }
    draw();return {addMode};
  }
  function mount(D){
    if(document.getElementById('ec-chat'))return;
    const chat=assistant(D),host=document.getElementById('message-board');
    if(host)inbox(host,chat);
  }
  function inbox(host,chat){
    host.innerHTML='<div class="section-head"><div><h2>私密留言</h2><p data-mode>进入本站收件箱给站长留言，使用同一 ChatGPT 账号查看回复。</p></div></div><div class="ec-board"><form class="ec-compose"><label for="ec-message">本浏览器草稿</label><textarea id="ec-message" maxlength="1000" rows="4" required></textarea><div class="ec-compose-foot"><small data-count>0 / 1000</small><button type="submit">保存草稿</button></div></form><section class="ec-my"><h3>我的留言与回复</h3><p data-my-hint>留言和回复保存在本站独立的 ChatGPT Sites 收件箱，仅你和站长可查看。</p><button type="button" data-refresh hidden>刷新留言</button><div data-items></div><a class="ec-inbox-link" href="https://etf-observatory-inbox.narutowy.chatgpt.site/" target="_blank" rel="noopener noreferrer">进入本站私密收件箱 ↗</a></section></div><p data-status role="status" class="note"></p><details class="ec-admin" hidden><summary>本机站长管理</summary><p>在运行服务的机器执行 <code>python tools/community.py admin</code>，使用生成的一次性管理码登录。</p><form data-login><label>管理码 <input type="password" required autocomplete="off"></label><button>登录</button></form><div data-admin-tools hidden><button type="button" data-admin-refresh>刷新收件箱</button> <button type="button" data-logout>退出管理</button><div data-admin-items></div></div></details>';
    const form=$(host,'.ec-compose'),input=$(host,'#ec-message'),status=$(host,'[data-status]'),save=$(form,'button'),admin=$(host,'.ec-admin');
    const copy=node('button','复制草稿');copy.type='button';copy.className='ec-copy';
    $(form,'.ec-compose-foot').insertBefore(copy,save);
    copy.onclick=async()=>{try{await navigator.clipboard.writeText(input.value);status.textContent='草稿已复制，可粘贴到本站收件箱。';}catch{input.focus();input.select();status.textContent='已选中草稿，可使用系统复制操作。';}};
    const count=()=>{$(host,'[data-count]').textContent=input.value.length+' / 1000';};
    const key='draft';input.value=String(read(key,'')).slice(0,1000);count();
    let live=false,sending=false,nonce='',previousBody='';
    input.oninput=()=>{count();store(key,input.value);};
    const report=err=>{status.textContent=err.message||'暂时无法连接收件箱。';};
    async function refresh(adminMode=false){
      const container=$(host,adminMode?'[data-admin-items]':'[data-items]'),result=await api(adminMode?'admin/messages':'messages');
      container.replaceChildren();
      if(!result.items.length)container.append(node('p','暂时没有留言。','note'));
      for(const message of result.items){
        const article=node('article','','ec-mail');article.append(node('small',cnTime(message.created)+'（北京时间）'),node('p',message.body));
        if(message.reply)article.append(node('b','站长回复 · '+cnTime(message.replied)),node('p',message.reply,'ec-reply'));
        if(adminMode){
          const reply=document.createElement('form'),label=node('label','回复这条留言'),field=document.createElement('textarea'),b=node('button',message.reply?'更新回复':'发送回复');
          field.maxLength=2000;field.required=true;field.value=message.reply||'';label.append(field);reply.append(label,b);
          reply.onsubmit=async e=>{e.preventDefault();b.disabled=true;try{await api('admin/reply',{id:message.id,reply:field.value});status.textContent='回复已保存。';await Promise.all([refresh(true),refresh()]);}catch(err){report(err);}finally{b.disabled=false;}};
          article.append(reply);
        }
        container.append(article);
      }
    }
    function setAdmin(active){$(host,'[data-login]').hidden=active;$(host,'[data-admin-tools]').hidden=!active;if(!active)$(host,'[data-admin-items]').replaceChildren();}
    $(host,'[data-login]').onsubmit=async e=>{e.preventDefault();const field=$(e.target,'input');try{await api('admin/login',{code:field.value});field.value='';await refresh(true);setAdmin(true);status.textContent='已进入本机站长收件箱。';}catch(err){report(err);}};
    $(host,'[data-logout]').onclick=async()=>{try{await api('admin/logout',{});setAdmin(false);status.textContent='已退出管理。';}catch(err){report(err);}};
    $(host,'[data-admin-refresh]').onclick=()=>refresh(true).catch(report);
    $(host,'[data-refresh]').onclick=()=>refresh().catch(report);
    form.onsubmit=async e=>{
      e.preventDefault();const body=input.value.trim();if(!body||sending)return;
      if(!live){status.textContent=store(key,input.value)?'草稿已保存在此浏览器，尚未投递。':'浏览器存储不可用，请复制文字另存。';return;}
      sending=true;save.disabled=true;input.readOnly=true;
      try{
        if(!nonce||previousBody!==body){nonce=crypto.randomUUID();previousBody=body;}
        await api('messages',{body,nonce});nonce='';input.value='';store(key,'');count();status.textContent='已送达本机站长收件箱。';
        await refresh();
      }catch(err){report(err);}finally{sending=false;save.disabled=false;input.readOnly=false;}
    };
    if(local)api('status').then(async service=>{
      if(service.model)chat.addMode('server','本机配置的模型');
      if(!service.inbox)return;
      await refresh();live=true;save.textContent='发送私密留言';
      $(form,'label').textContent='给本机站长留言';copy.hidden=true;
      $(host,'[data-mode]').textContent='留言送达此台电脑的站长收件箱。仅本站管理员和当前浏览器可查看内容。';
      $(host,'[data-my-hint]').textContent='使用此浏览器查看回复。清除站点数据会丢失此收件箱的访问凭据。';
      $(host,'[data-refresh]').hidden=false;admin.hidden=false;
      try{await refresh(true);setAdmin(true);}catch{setAdmin(false);}
    }).catch(()=>{status.textContent='本机收件箱未连接，当前可保存草稿。';});
  }
  return {mount};
})();
