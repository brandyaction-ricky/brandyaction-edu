import type { SupabaseClient } from '@supabase/supabase-js';
import type { Row } from './platform';

// Call only with orders already scoped by user_id or the orders permission.
export async function attachBankDetails(db: SupabaseClient, orders: Row[], userId?: string) {
  const ids = orders
    .filter((o) => String(o.order_number).startsWith('BAE-BANK-') && (!userId || o.user_id === userId))
    .map((o) => o.id);
  if (!ids.length) return;
  const { data, error } = await db
    .from('edu_bank_deposits')
    .select('order_id,depositor,kind,evidence,due_at,confirmed_at,issued_at')
    .in('order_id', ids);
  if (error) throw error;
  for (const entry of data || []) {
    const order = orders.find((o) => o.id === entry.order_id);
    if (order) order.bank = entry;
  }
}
