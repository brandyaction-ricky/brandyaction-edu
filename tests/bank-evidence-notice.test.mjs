import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { bankDatabase, checkout, manage, admin } from './support/bank-database.mjs';

const source = ts.transpileModule(readFileSync('lib/bank-evidence-notice.ts','utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const config = { VERCEL_ENV:'production', EDU_EVIDENCE_RELAY_SECRET:'x'.repeat(32) };
const callback = ts.transpileModule(readFileSync('app/api/integrations/brandy-os/bank-notice/route.ts','utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const success = () => Response.json({result:'sent',messageId:7});
const busy = () => Response.json({result:'retry',delay:120});
test('deposit notices use persisted claims and one private accounting thread', async (t) => {
  const db = await bankDatabase();
  t.after(() => db.close());
  const scalar = async (sql, args = []) => (await db.query(sql,args)).rows[0].value;
  const rpc = (name, params) => ({
    abortSignal: async () => {
      const keys = Object.keys(params).map((k,i) => k + ' => $' + (i+1));
      return {data:await scalar('select public.' + name + '(' + keys.join(',') + ') as value', Object.values(params))};
    },
  });
  const {orderId} = await checkout(db, {depositor:'검수용',kind:'business',evidence:{registration:'1234567891'}});
  const confirm = () => manage(db,admin,orderId,'confirm',1950000);
  const state = () => scalar('select notice_state as value from edu_bank_deposits');
  const run = async (name, fn) => t.test(name, async () => {
    await db.exec('begin');
    try { await fn(); } finally { await db.exec('rollback'); }
  });
  function setup(send = success, lookup = () => true, env = config) {
    const calls = [], messages = [], exports = {}, route = {};
    const auth = 'Bearer '+config.EDU_EVIDENCE_RELAY_SECRET;
    const request = async (claim,authorization = auth) => route.POST(new Request('https://example.invalid',{
      method:'POST',headers:{authorization},body:JSON.stringify(claim),
    }));
    new Function('exports','require','process',callback)(route, name =>
      name === 'node:crypto' ? {timingSafeEqual:(a,b)=>a.equals(b)} : {createAdminClient:()=>({rpc})}, {env});
    const fetch = async (url, init) => {
      calls.push(url);
      const claim = JSON.parse(init.body);
      if (!await lookup()) return Response.json({result:'waiting'});
      const response = await request(claim,init.headers.Authorization);
      if (response.status === 409) return Response.json({result:'stale'});
      messages.push({claim,proof:await response.json()});
      return send();
    };
    new Function('exports','process','fetch','console',source)(exports,{env},fetch,{warn(){}});
    return { calls, messages, request, fire:(id = null) => exports.notifyBankEvidence({rpc},id) };
  }
  await run('private callback rejects anonymous and malformed claims', async () => {
    const mock = setup();
    assert.equal((await mock.request({id:orderId,attempt:1},'')).status,401);
    assert.equal((await mock.request({id:orderId,attempt:1},'Bearer '+'z'.repeat(32))).status,401);
    assert.equal((await mock.request({id:'invalid',attempt:1})).status,400);
    assert.equal((await mock.request({id:orderId,attempt:1})).status,409);
  });
  await run('no anonymous or member RPC access, no unconfirmed delivery', async () => {
    assert.equal(await scalar("select count(*)::int as value from pg_proc where proname like 'edu_%_bank_notice' and not has_function_privilege('authenticated',oid,'EXECUTE') and not has_function_privilege('anon',oid,'EXECUTE') and has_function_privilege('service_role',oid,'EXECUTE')"),3);
    const mock = setup();
    await mock.fire(orderId);
    assert.deepEqual(mock.calls,[]);
  });
  await confirm();
  await run('overlapping cron, repeated confirmation and retries send once, only approved fields',async () => {
    const mock = setup();
    await Promise.all([mock.fire(orderId),mock.fire(),mock.fire(orderId)]);
    await confirm();
    await mock.fire(orderId);
    assert.deepEqual(mock.calls,['https://brandyaction-os.vercel.app/api/v1/telegram/edu-bank-notice']);
    const number = await scalar('select order_number as value from orders');
    const claim = {id:orderId,attempt:1};
    assert.deepEqual(mock.messages,[{claim,proof:{kind:'business',number,amount:1950000}}]);
    assert.equal((await mock.request(claim)).status,409);
    assert.equal(await state(),'sent');
    assert.equal(await scalar('select issued_at is null as value from edu_bank_deposits'),true);
  });
  await run('invoice retries explicit rate limit only when due',async () => {
    await db.exec("update edu_bank_deposits set kind='invoice'");
    const rejected = setup(busy);
    await rejected.fire();
    assert.equal(await state(),'pending');
    const next = setup();
    await next.fire();
    assert.equal(next.calls.length,0);
    assert.equal(await scalar("select notice_after >= now()+interval '120 seconds' as value from edu_bank_deposits"),true);
    await db.exec("update edu_bank_deposits set notice_after=now()");
    await next.fire();
    await next.fire();
    assert.equal(next.messages.length,1);
    assert.equal(next.messages[0].proof.kind,'invoice');
  });
  await run('no evidence, personal cash receipt, test, refunded or already issued', async () => {
    const mock = setup();
    for (const kind of ['none','personal']) {
      await db.query('update edu_bank_deposits set kind=$1',[kind]);
      await mock.fire();
    }
    await db.exec("update edu_bank_deposits set kind='business';update orders set is_test_order=true");
    await mock.fire();
    await db.exec("update orders set is_test_order=false,status='refunded'");
    await mock.fire();
    assert.deepEqual(mock.calls,[]);
  });
  await run('already issued',async () => {
    const mock = setup();
    await manage(db,admin,orderId,'issue');
    await mock.fire();
    assert.deepEqual(mock.calls,[]);
  });
  await run('issued while chat lookup was pending',async () => {
    const mock = setup(success,async () => { await manage(db,admin,orderId,'issue'); return true; });
    await mock.fire();
    assert.equal(mock.messages.length,0);
  });
  await run('Preview and missing credentials do not claim',async () => {
    for (const env of [{VERCEL_ENV:'preview'},{EDU_EVIDENCE_RELAY_SECRET:'short'},{EDU_EVIDENCE_RELAY_SECRET:''}]) {
      const mock = setup(success,undefined,{...config,...env});
      await mock.fire();
      assert.deepEqual(mock.calls,[]);
      assert.equal(await state(),'pending');
    }
  });
  await run('wait for private chat without exhausting rate-limit retries', async () => {
    const mock = setup(success,()=>false);
    for (let i=0;i<6;i++) {
      await mock.fire();
      assert.equal(await state(),'pending');
      assert.equal(await scalar("select notice_after=now()+interval '15 minutes' as value from edu_bank_deposits"),true);
      await db.exec("update edu_bank_deposits set notice_after=now()");
    }
    assert.equal(mock.messages.length,0);
    const linked = setup();
    await linked.fire();
    assert.equal(linked.messages.length,1);
  });
  for (const send of [() => { throw Error('timeout'); }, () => Response.json({ok:false},{status:502})]) {
    await run('hold ambiguous delivery for reconciliation',async () => {
      const mock = setup(send);
      await mock.fire();
      await mock.fire(orderId);
      assert.equal(await state(),'unknown');
      assert.equal(mock.messages.length,1);
    });
  }
  await run('expired preparation can be reclaimed, sending is never reclaimed', async () => {
    const claim = () => scalar('select edu_claim_bank_notice(null) as value');
    const start = (attempt) => scalar('select edu_begin_bank_notice($1,$2) as value',[orderId,attempt]);
    assert.equal((await claim()).attempt,1);
    await db.exec("update edu_bank_deposits set notice_after=now()");
    assert.equal((await claim()).attempt,2);
    assert.equal(await start(1),null);
    assert.equal((await start(2)).kind,'business');
    await db.exec("update edu_bank_deposits set notice_after=now()-interval '1 day'");
    assert.equal(await claim(),null);
  });
});
