import type { createAdminClient } from './supabase/admin';
import { uuid } from './edu-workflows';

export async function readNoticeHistory(db: ReturnType<typeof createAdminClient>, q: URLSearchParams, cohort: string) {
  const id = q.get('notice');
  if (!uuid(id)) return Response.json({error:'글을 확인해 주세요.'},{status:400});
  const owner = await db.from('edu_curriculum_outline_notices').select('id').eq('id',id).eq('cohort_id',cohort).maybeSingle();
  if (owner.error) throw owner.error;
  if (!owner.data) return Response.json({error:'글을 찾을 수 없습니다.'},{status:404});
  const versions = db.from('edu_outline_notice_versions');
  const headers = {'Cache-Control':'private, no-store'};
  const revision = q.get('version');
  if (revision) {
    if (!uuid(revision)) return Response.json({error:'기록을 확인해 주세요.'},{status:400});
    const result = await versions.select('title,kind,body').eq('notice_id',id).eq('id',revision).maybeSingle();
    if (result.error) throw result.error;
    return Response.json(result.data || {error:'기록을 찾을 수 없습니다.'},{status:result.data?200:404,headers});
  }
  let query = versions.select('id,version_number,created_at,editor_id,editor,source,title,note').eq('notice_id',id);
  if (q.get('mode') !== 'all') query = query.neq('source','autosave');
  for (const key of ['from','to']) {
    const value = q.get(key);
    if (!value) continue;
    const midnight = Date.parse(value+'T00:00:00+09:00');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(midnight))
      return Response.json({error:'날짜를 확인해 주세요.'},{status:400});
    query = key==='from' ? query.gte('created_at',new Date(midnight).toISOString())
      : query.lt('created_at',new Date(midnight+86400000).toISOString());
  }
  const editor = q.get('editor')?.trim();
  if (editor) query = query.ilike('editor','%'+editor.slice(0,100).replace(/[\\%_]/g,'\\$&')+'%');
  const before = q.get('beforeId');
  if (before) {
    if (!uuid(before)) return Response.json({error:'기록 위치를 확인해 주세요.'},{status:400});
    const cursor = await versions.select('version_number').eq('notice_id',id).eq('id',before).single();
    if (cursor.error) throw cursor.error;
    query = query.lt('version_number',cursor.data.version_number);
  }
  const result = await query.order('version_number',{ascending:false}).limit(31);
  if (result.error) throw result.error;
  const rows = result.data.slice(0,30).map(r=>({
    revision:r.id,createdAt:r.created_at,createdBy:r.editor_id,editor:r.editor,title:r.title,
    source:r.source,note:r.note || (r.source==='hide'?'비공개로 전환':''),
    baseline:r.source==='baseline',published:r.source==='publish',
  }));
  const last = rows.at(-1);
  return Response.json({rows,next:result.data.length>30 && last ? {id:last.revision,at:last.createdAt} : null},{headers});
}
