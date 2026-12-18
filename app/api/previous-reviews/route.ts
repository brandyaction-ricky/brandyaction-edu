import { getOperatorUser } from '@/lib/operator-permissions';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { FREE_SOURCE, PAID_SOURCE, maskReviewContacts } from '@/lib/previous-reviews';

const reply = (value: unknown, status = 200) => Response.json(value, {
  status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' },
});
const denied = () => reply({ error: '상품 후기 관리 권한이 필요합니다.' }, 403);
const invalid = () => reply({ error: '변경할 후기와 설정을 확인해 주세요.' }, 400);
const conflict = () => reply({ error: '다른 관리자가 변경했습니다. 목록을 새로고침해 주세요.' }, 409);
const columns = 'source,source_id,source_title,author,rating,body,written_at,featured_slot';
const sources = [FREE_SOURCE, PAID_SOURCE];

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const course = params.get('course') || '';
  const manage = params.get('manage') === '1';
  let source = params.get('source') || '';
  try {
    if (manage) {
      if (!await getOperatorUser('members')) return denied();
      if (!sources.includes(source)) return invalid();
    } else {
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(course)) return invalid();
      const db = await createClient();
      const { data, error } = await db.from('courses').select('category,list_price,product_type:metadata->>productType')
        .eq('id', course).eq('status', 'published').is('archived_at', null).maybeSingle();
      if (error) throw error;
      if (!data || data.category === 'digital' || data.product_type === 'digital') return reply([]);
      source = data.list_price === 0 ? FREE_SOURCE : PAID_SOURCE;
    }
    // Both snapshots have fewer than 150 rows. Keep raw contacts and moderation state off the public wire.
    const query = createAdminClient().from('previous_course_reviews').select(`${columns},hidden`).eq('source', source);
    if (!manage) {
      query.eq('hidden', false);
      if (source === PAID_SOURCE) query.eq('course_id', course);
    }
    const { data, error } = await query.order('featured_slot', { nullsFirst: false })
      .order('written_at', { ascending: false }).order('source_position').order('source_id');
    if (error) throw error;
    return reply(data.map(row => ({
      source: row.source, source_id: row.source_id, source_title: row.source_title, rating: row.rating,
      author: maskReviewContacts(row.author), body: maskReviewContacts(row.body),
      written_at: row.written_at, featured_slot: row.featured_slot,
      ...(manage ? { hidden: row.hidden } : {}),
    })));
  } catch {
    return reply({ error: '이전 과정 후기를 불러오지 못했습니다.' }, 503);
  }
}

export async function PATCH(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return denied();
  try {
    if (!await getOperatorUser('members')) return denied();
    const input = await request.json().catch(() => null);
    if (!sources.includes(input?.source) || typeof input.wasHidden !== 'boolean' ||
        ![null, 1, 2, 3].includes(input.wasSlot) || !Number.isSafeInteger(input.id) ||
        typeof input.hidden !== 'boolean' || ![null, 1, 2, 3].includes(input.slot) ||
        (input.hidden && input.slot !== null)) return invalid();
    const change = createAdminClient().from('previous_course_reviews')
      .update({ hidden: input.hidden, featured_slot: input.slot })
      .eq('source', input.source).eq('source_id', input.id).eq('hidden', input.wasHidden);
    if (input.wasSlot === null) change.is('featured_slot', null);
    else change.eq('featured_slot', input.wasSlot);
    const { data, error } = await change.select('source_id').maybeSingle();
    if (error?.code === '23505') return conflict();
    if (error) throw error;
    return data ? reply({ ok: true }) : conflict();
  } catch {
    return reply({ error: '후기 설정을 저장하지 못했습니다.' }, 503);
  }
}
