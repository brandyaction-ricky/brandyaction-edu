import test from 'node:test';
import assert from 'node:assert/strict';
import { bankDatabase, checkout, manage, admin, student, staff, cohort } from './support/bank-database.mjs';

test('bank checkout reserves once and separates evidence, access, settlement and manual refund', async (t) => {
  const db = await bankDatabase();
  t.after(() => db.close());
  const scalar = async (sql) => Object.values((await db.query(sql)).rows[0])[0];
  const bank = { depositor: '홍길동', kind: 'personal', evidence: { phone: '01000000000' } };
  const apply = () => checkout(db, bank);
  const card = (code) =>
    db.query(
      `select edu_checkout_with_source($1,$2,'김','a@example.invalid','01000000000','v','v','v',$3,null) as result`,
      [student, cohort, code],
    );
  assert.equal(await scalar("select has_table_privilege('authenticated','edu_bank_deposits','SELECT')"), false);
  await assert.rejects(checkout(db, bank, 123), /BANK_AMOUNT_CHANGED/);
  await assert.rejects(checkout(db, { ...bank, evidence: {} }), /BANK_INVALID/);
  assert.equal(await scalar('select count(*)::int from orders'), 0);
  const a = await apply();
  assert.equal(a.totalAmount, 1950000);
  assert.equal((await apply()).orderId, a.orderId);
  await assert.rejects(card('ZERO_QA'), /BANK_ALREADY_PENDING/);
  assert.equal(await scalar('select count(*)::int from orders'), 1);
  assert.equal(await scalar("select expires_at-created_at=interval '72 hours' from orders"), true);
  assert.equal(await scalar('select count(*)::int from payments'), 0);
  assert.equal(await scalar('select count(*)::int from enrollments'), 0);
  await assert.rejects(manage(db, student, a.orderId, 'confirm', 1950000), /BANK_FORBIDDEN/);
  await assert.rejects(manage(db, staff, a.orderId, 'confirm', 1950000), /BANK_FORBIDDEN/);
  await assert.rejects(manage(db, admin, a.orderId, 'issue'), /BANK_STATE/);
  await manage(db, admin, a.orderId, 'cancel');
  assert.equal(await scalar('select status from coupon_redemptions'), 'released');
  const b = await apply();
  await db.exec(`update edu_bank_deposits set due_at=now()-interval '1 minute' where order_id='${b.orderId}'`);
  await assert.rejects(manage(db, admin, b.orderId, 'confirm', 1950000), /BANK_STATE/);
  assert.equal(await scalar('select edu_expire_bank_deposits()'), 1);
  assert.equal(await scalar('select edu_expire_bank_deposits()'), 0);
  assert.equal(await scalar("select count(*)::int from coupon_redemptions where status='released'"), 2);
  const { orderId: id } = await apply();
  await assert.rejects(manage(db, admin, id, 'confirm', 10), /BANK_STATE/);
  await db.query('insert into site_settings(key,value) values($1,$2)', [
    'edu_staff_permissions_' + staff,
    { orders: true },
  ]);
  for (let i = 0; i < 2; i++) await manage(db, staff, id, 'confirm', 1950000);
  assert.equal(await scalar("select sum(approved_amount)::int from payments where status='done'"), 1950000);
  assert.equal(await scalar("select count(*)::int from enrollments where status='active'"), 1);
  assert.equal(await scalar("select count(*)::int from customer_coupons where status='used'"), 1);
  await assert.rejects(manage(db, admin, id, 'cancel'), /BANK_STATE/);
  await assert.rejects(apply(), /ALREADY_ENROLLED/);
  await manage(db, staff, id, 'issue');
  await manage(db, admin, id, 'issue');
  assert.equal(await scalar('select issued_by from edu_bank_deposits where issued_at is not null'), staff);
  const date = await scalar("select (now() at time zone 'Asia/Seoul')::date::text");
  await assert.rejects(manage(db, staff, id, 'refund', 100000, date, 0), /BANK_FORBIDDEN/);
  await manage(db, admin, id, 'refund', 100000, date, 0);
  await assert.rejects(manage(db, admin, id, 'refund', 100000, date, 0), /BANK_REFUND_INVALID/);
  assert.equal(await scalar('select status from enrollments'), 'active');
  await manage(db, admin, id, 'refund', 1850000, date, 100000);
  assert.equal(await scalar('select status from enrollments'), 'refunded');
  assert.equal((await card('ZERO_QA')).rows[0].result.free, true);
});
