import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dist/server/index.js';

test('separate visitor accounts, owner replies, pagination, and retry',async()=>{
  const db=new DatabaseSync(':memory:');
  try {
    db.exec(await readFile(new URL('../drizzle/0000_private_inbox.sql',import.meta.url),'utf8'));
    const env={ETF_INBOX_ADMIN_EMAIL:'owner@example.test', DB:{
      prepare(sql){return {bind(...params){const st=db.prepare(sql);return {
        all:async()=>({results:st.all(...params)}),run:async()=>({meta:st.run(...params)})
      };}};}
    }};
    const origin='https://preview.test';
    async function req(identity,path,data,settings=env) {
      const headers={};
      if(identity){
        headers['oai-authenticated-user-id']='local-test-'+identity;
        headers['oai-authenticated-user-email']=identity+'@example.test';
      }
      if(data){headers['Content-Type']='application/json';headers.Origin=origin;}
      const res=await worker.fetch(new Request(origin+path,{headers,method:data?'POST':'GET',body:data?JSON.stringify(data):undefined}),settings);
      return [res.status,await res.json()];
    }
    assert.deepEqual(await req('','/api/session'),[200,{signedIn:false,admin:false}]);
    assert.equal((await req('','/api/messages'))[0],401);
    assert.equal((await req('','/api/messages',{body:'qa',nonce:crypto.randomUUID()}))[0],401);
    assert.deepEqual(await req('owner','/api/session'),[200,{signedIn:true,admin:true}]);
    assert.equal((await req('owner','/api/admin/messages',null,{DB:env.DB}))[0],403);
    const data={body:'A 的测试留言',nonce:crypto.randomUUID()};
    for(let n=0;n<2;n++) assert.equal((await req('alpha','/api/messages',data))[0],200);
    assert.equal((await req('beta','/api/messages',{body:'B 的测试留言',nonce:data.nonce}))[0],200);
    const [,a]=await req('alpha','/api/messages'),[,b]=await req('beta','/api/messages');
    assert.deepEqual(a.items.map(x=>x.body),[data.body]);
    assert.deepEqual(b.items.map(x=>x.body),['B 的测试留言']);
    assert.equal((await req('alpha','/api/admin/messages'))[0],403);
    assert.equal((await req('beta','/api/admin/reply',{id:a.items[0].id,reply:'测试'}))[0],403);
    const [,all]=await req('owner','/api/admin/messages');
    assert.equal(all.items.length,2);
    assert.equal((await req('owner','/api/admin/reply',{id:a.items[0].id,reply:'已核对'}))[0],200);
    assert.equal((await req('alpha','/api/messages'))[1].items[0].reply,'已核对');
    assert.equal((await req('beta','/api/messages'))[1].items[0].reply,null);
    assert.equal((await req('alpha','/api/messages',{body:'x'.repeat(1001),nonce:crypto.randomUUID()}))[0],400);
    for(let n=0;n<31;n++)await req('alpha','/api/messages',{body:'分页'+n,nonce:crypto.randomUUID()});
    const [,page1]=await req('alpha','/api/messages'),[,page2]=await req('alpha','/api/messages?before='+page1.before);
    assert.equal(page1.items.length,30);
    assert.equal(page2.items.length,2);
    assert.equal(page2.before,null);
    const page=await worker.fetch(new Request(origin+'/'),env);
    assert.equal(page.status,200);
    assert.equal(page.headers.get('Cache-Control'),'private, no-store');
    assert.match(await page.text(),/signin-with-chatgpt/);
  }finally{db.close();}
});
