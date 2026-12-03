import { page, script, style } from './assets.js';

const commonHeaders = {
  'Cache-Control':'private, no-store',
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
};

function respond(body, type, status=200) {
  return new Response(body,{status,headers:{...commonHeaders,'Content-Type':type+'; charset=utf-8'}});
}
function json(body,status=200) {return respond(JSON.stringify(body),'application/json',status);}
function reject(msg,status) {return json({error:msg},status);}
function validId(value) {return Number.isSafeInteger(value) && value > 0;}

async function handle(request,env) {
  const url=new URL(request.url);
  const get=request.method==='GET';
  if(get && url.pathname==='/') return respond(page,'text/html');
  if(get && url.pathname==='/inbox.js') return respond(script,'application/javascript');
  if(get && url.pathname==='/inbox.css') return respond(style,'text/css');
  if(!url.pathname.startsWith('/api/')) return reject('找不到该页面。',404);

  const id=request.headers.get('oai-authenticated-user-id');
  const email=request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  const signedIn=Boolean(id && email);
  const owner=env.ETF_INBOX_ADMIN_EMAIL?.trim().toLowerCase();
  const admin=Boolean(signedIn && owner && email===owner);
  if(get && url.pathname==='/api/session') return json({signedIn,admin});
  if(!signedIn) return reject('请先使用 ChatGPT 登录。',401);
  const adminPage=url.pathname.startsWith('/api/admin/');
  if(adminPage && !admin) return reject('此账户没有站长权限。',403);

  const db=env.DB;
  if(!db) return reject('留言存储尚未连接，请稍后重试。',503);
  const messages=url.pathname==='/api/messages';
  if(get && (messages || url.pathname==='/api/admin/messages')) {
    const before=url.searchParams.get('before');
    if(before!==null && !validId(Number(before))) return reject('分页位置无效。',400);
    const cursor=before===null?Number.MAX_SAFE_INTEGER:Number(before);
    const fields='SELECT id, body, created, reply, replied FROM messages ';
    const sql=adminPage?fields+'WHERE id < ?':fields+'WHERE visitor_id = ? AND id < ?';
    const stmt=db.prepare(sql+' ORDER BY id DESC LIMIT 31');
    const result=await stmt.bind(...(adminPage?[cursor]:[id,cursor])).all();
    const items=result.results.slice(0,30);
    return json({items,before:result.results.length>30?items.at(-1).id:null});
  }
  if(request.method!=='POST' || !(messages || url.pathname==='/api/admin/reply')) return reject('找不到该操作。',404);
  if(request.headers.get('Origin')!==url.origin || request.headers.get('Content-Type')?.split(';')[0]!=='application/json') return reject('请从本站页面提交。',403);
  const tooLarge=()=>reject('请求太长。',413);
  if(Number(request.headers.get('Content-Length'))>20000) return tooLarge();
  const reader=request.body?.getReader();
  if(!reader) return reject('缺少留言内容。',400);
  let size=0, raw='';
  const decoder=new TextDecoder();
  while(true){
    const part=await reader.read();
    if(part.done) break;
    size+=part.value.byteLength;
    if(size>20000){await reader.cancel();return tooLarge();}
    raw+=decoder.decode(part.value,{stream:true});
  }
  let data;
  try{data=JSON.parse(raw+decoder.decode());}catch{return reject('请求内容格式有误。',400);}
  if(!data || typeof data!=='object' || Array.isArray(data)) return reject('请求内容格式有误。',400);
  const text=typeof (messages?data.body:data.reply)==='string'?(messages?data.body:data.reply).trim():'';
  if(!text || text.length>(messages?1000:2000)) return reject('请检查文字长度。',400);
  const now=Math.floor(Date.now()/1000);
  if(messages) {
    if(typeof data.nonce!=='string'||!/^[a-f0-9-]{36}$/i.test(data.nonce)) return reject('提交标识无效，请重新打开页面。',400);
    await db.prepare('INSERT INTO messages (visitor_id, nonce, body, created) VALUES (?, ?, ?, ?) ON CONFLICT(visitor_id, nonce) DO NOTHING').bind(id,data.nonce,text,now).run();
    return json({saved:true});
  }
  if(!validId(data.id)) return reject('留言编号无效。',400);
  const result=await db.prepare('UPDATE messages SET reply=?, replied=? WHERE id=?').bind(text,now,data.id).run();
  return result.meta.changes?json({saved:true}):reject('没有找到这条留言。',404);
}
export default {async fetch(request,env) {
  try{return await handle(request,env);}catch{return reject('收件箱暂时无法读写，请稍后重试。',503);}
}};
