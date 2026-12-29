import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { bankDatabase, checkout, manage, admin } from './support/bank-database.mjs';

const source = ts.transpileModule(readFileSync('lib/bank-evidence-notice.ts','utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const chat = { type:'private', id:12345 };
const config = { VERCEL_ENV:'production', EDU_EVIDENCE_BOT_TOKEN:'fake', EDU_EVIDENCE_CHAT_ID:String(chat.id) };
const ok = (result) => Response.json({ok:true,result});
const success = () => ok({message_id:7, chat});
const busy = () => Response.json({ok:false,error_code:429,parameters:{retry_after:120}},{status:429});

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
  function setup(send = success, lookup = () => ok(chat), env = config) {
    const calls = [], messages = [], exports = {};
    const fetch = async (url, init) => {
      calls.push(url.split('/').pop());
      if (calls.at(-1) === 'getChat') return lookup();
      messages.push(JSON.parse(init.body));
      return send();
    };
    new Function('exports','process','fetch','console',source)(exports,{env},fetch,{warn(){}});
    return { calls, messages, fire:(id = null) => exports.notifyBankEvidence({rpc},id) };
  }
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
    assert.deepEqual(mock.calls,['getChat','sendMessage']);
    const number = await scalar('select order_number as value from orders');
    assert.deepEqual(mock.messages,[{
      text:'증빙 발급 대기 · 지출증빙용 현금영수증\n주문번호 '+number+'\n실입금액 1,950,000원',
      protect_content:true,chat_id:'12345',
      reply_markup:{inline_keyboard:[[{text:'주문 열기',url:'https://brandyaction-edu.com/admin/orders?order='+orderId}]]},
    }]);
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
    assert.match(next.messages[0].text,/세금계산서/);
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
    const mock = setup(success,async () => { await manage(db,admin,orderId,'issue'); return ok(chat); });
    await mock.fire();
    assert.deepEqual(mock.calls,['getChat']);
  });
  await run('Preview and missing credentials do not claim',async () => {
    for (const env of [{VERCEL_ENV:'preview'},{EDU_EVIDENCE_CHAT_ID:'-12345'},{EDU_EVIDENCE_BOT_TOKEN:''}]) {
      const mock = setup(success,undefined,{...config,...env});
      await mock.fire();
      assert.deepEqual(mock.calls,[]);
      assert.equal(await state(),'pending');
    }
  });
  for (const invalid of [{...chat,type:'group'},{...chat,id:98765}]) {
    await run('refuse group or mismatched user '+invalid.id,async () => {
      const mock=setup(success,()=>ok(invalid));
      await mock.fire();
      assert.equal(await state(),'failed');
      assert.equal(mock.messages.length,0);
    });
  }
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
