'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {ddl,validStars,install,withRatings}=require('../pilot-ratings');
test('stars must be integers 1 through 5',()=>{
 for(const x of [0,6,1.5,'5',null,undefined,NaN])assert.equal(validStars(x),false);
 for(let i=1;i<=5;i++)assert.equal(validStars(i),true);
});
test('only the paid booking customer can rate once; unconfirmed and refunded ratings do not inflate totals',{skip:!process.env.ROUTEDROP_TEST_DATABASE_URL},async()=>{
 const {Pool}=require('pg');const pool=new Pool({connectionString:process.env.ROUTEDROP_TEST_DATABASE_URL,ssl:false});const c=await pool.connect();
 try{
  await c.query('BEGIN');await c.query('CREATE TEMP TABLE listings(id BIGINT PRIMARY KEY,business_id BIGINT NOT NULL)');
  await c.query('CREATE TEMP TABLE deferred_bookings(id BIGINT PRIMARY KEY,listing_id BIGINT NOT NULL,customer_id BIGINT NOT NULL,status TEXT,paid_at TIMESTAMPTZ,confirmed_at TIMESTAMPTZ)');
  await c.query(ddl[0].replace('CREATE TABLE IF NOT EXISTS','CREATE TEMP TABLE'));
  await c.query("INSERT INTO listings VALUES(1,11),(2,22); INSERT INTO deferred_bookings VALUES(1,1,10,'paid',now(),now()),(2,1,10,'work_completed',null,null),(3,1,10,'paid',now(),null),(4,2,10,'paid',now(),now())");
  let handler;install({post:(...args)=>handler=args.at(-1)},{pool:c,requireDb:()=>{},requireUser:()=>()=>{},safe:f=>f,forbidden:(res,error,code)=>res.status(code).json({error})});
  async function rate(id,user,stars){let status=200,result;const res={status(n){status=n;return this},json(data){result={status,data};return this}};await handler({params:{id:String(id)},user:{id:user},body:{stars}},res);return result;}
  assert.equal((await rate(1,99,5)).status,409);assert.equal((await rate(2,10,5)).status,409);assert.equal((await rate(3,10,5)).status,409);assert.equal((await rate(1,10,0)).status,400);
  assert.equal((await rate(1,10,4)).status,201);assert.equal((await rate(1,10,5)).status,409);
  const rows=await withRatings(c,[{business_id:11},{business_id:22}]);assert.equal(rows[0].rating,4);assert.equal(rows[0].rating_count,1);assert.equal(rows[1].rating,null);assert.equal(rows[1].rating_count,0);
  await c.query("UPDATE deferred_bookings SET status='refunded' WHERE id=1");assert.equal((await withRatings(c,[{business_id:11}]))[0].rating_count,0);
 }finally{await c.query('ROLLBACK');c.release();await pool.end();}
});
