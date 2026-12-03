const {integer,sqliteTable,text,uniqueIndex,index}=require('drizzle-orm/sqlite-core');
const messages=sqliteTable('messages',{
  id:integer('id').primaryKey({autoIncrement:true}),
  visitorId:text('visitor_id').notNull(),
  nonce:text('nonce').notNull(),
  body:text('body').notNull(),
  created:integer('created').notNull(),
  reply:text('reply'),
  replied:integer('replied')
},t=>[uniqueIndex('messages_visitor_nonce').on(t.visitorId,t.nonce),index('messages_visitor_page').on(t.visitorId,t.id)]);
module.exports={messages};
