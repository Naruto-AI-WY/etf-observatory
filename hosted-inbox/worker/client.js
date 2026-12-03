'use strict';
const el=id=>document.getElementById(id);
const status=message=>{el('status').textContent=message;};
const create=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
const date=seconds=>new Date(seconds*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
const after={mine:null,team:null}, epoch={mine:0,team:0};
async function api(path,data){
  const response=await fetch('/api/'+path,{method:data?'POST':'GET',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(14000),...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
  const payload=await response.json();
  if(!response.ok)throw Error(payload.error||'连接失败，请重试。');
  return payload;
}
function error(err){status(err?.message||'暂时无法连接，请重试。');}
function renderRow(row,key){
  const article=document.createElement('article');
  article.append(create('small','留言 · '+date(row.created)+'（北京时间）'),create('p',row.body));
  if(row.reply){const quote=document.createElement('blockquote');quote.append(create('strong','站长回复 · '+date(row.replied)),create('p',row.reply));article.append(quote);}
  else article.append(create('small','等待站长回复'));
  if(key==='team'){
    const f=document.createElement('form'),label=create('label','回复这条留言'),field=document.createElement('textarea'),b=create('button',row.reply?'更新回复':'发送回复');
    field.maxLength=2000;field.rows=2;field.required=true;field.value=row.reply||'';label.append(field);f.append(label,b);
    f.onsubmit=async e=>{e.preventDefault();b.disabled=true;try{await api('admin/reply',{id:row.id,reply:field.value});status('回复已保存。');await Promise.all([list('team'),list('mine')]);}catch(err){error(err);}finally{b.disabled=false;}};
    article.append(f);
  }
  return article;
}
async function list(key,more=false){
  const current=++epoch[key],box=el(key),button=el(key+'-more');
  button.disabled=true;
  try{
    const data=await api((key==='mine'?'messages':'admin/messages')+(more&&after[key]?'?before='+after[key]:''));
    if(current!==epoch[key])return;
    if(!more)box.replaceChildren();
    for(const row of data.items)box.append(renderRow(row,key));
    if(!box.childElementCount)box.append(create('p','暂时没有留言。'));
    after[key]=data.before;button.hidden=!data.before;
  }finally{if(current===epoch[key])button.disabled=false;}
}
let admin=false,nonce='',lastBody='';
el('compose').onsubmit=async e=>{
  e.preventDefault();const field=el('body'),body=field.value.trim(),b=e.target.querySelector('button');
  if(!body||b.disabled)return;
  if(lastBody!==body||!nonce){nonce=crypto.randomUUID();lastBody=body;}
  b.disabled=true;field.readOnly=true;
  try{await api('messages',{body,nonce});field.value='';field.oninput();nonce='';status('留言已送达。');await list('mine');if(admin)await list('team');}
  catch(err){error(err);}finally{b.disabled=false;field.readOnly=false;}
};
el('body').oninput=()=>{el('count').textContent=el('body').value.length+' / 1000';};
for(const k of ['mine','team']){
  document.querySelector('[data-refresh="'+k+'"]').onclick=()=>list(k).catch(error);
  el(k+'-more').onclick=()=>list(k,true).catch(error);
}
async function init(){
  el('retry').hidden=true;
  try{
    const session=await api('session');admin=session.admin;status('');
    el('welcome').hidden=session.signedIn;el('signout').hidden=!session.signedIn;
    el('signed').hidden=!session.signedIn;el('admin').hidden=!session.admin;
    if(session.signedIn)await list('mine');if(admin)await list('team');
  }catch(err){error(err);el('retry').hidden=false;}
}
el('retry').onclick=init;
init();
