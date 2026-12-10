'use server';

import { notFound, redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { getOperatorUser } from '@/lib/operator-permissions';
import { createAdminClient } from '@/lib/supabase/admin';
import { isCampusId } from '@/features/campus/snapshot';
import { isReferenceCohort, reviewCohortKey } from '@/features/campus/cohort-reader';

export async function saveCampusAccess(form: FormData) {
  const operator = await getOperatorUser('products');
  if (!operator) notFound();
  const cohort = String(form.get('cohort') || '');
  const mode = form.get('mode');
  if (!isCampusId(cohort) || (mode !== 'open' && mode !== 'closed')) notFound();
  const db = createAdminClient();
  const setting = form.get('setting');
  if (setting !== null && setting !== 'office') notFound();
  const changes = setting === 'office' ? {campus_office_open: mode === 'open'} : {campus_open: mode === 'open'};
  const result = await db.from('cohorts').update(changes)
    .eq('id', cohort).is('archived_at', null).select('id').single();
  if (result.error) throw result.error;
  revalidatePath('/admin/campus/study');
  redirect('/admin/campus/study?' + new URLSearchParams({cohort, notice:setting === 'office' ? 'office-saved' : 'campus-saved'}));
}

export async function editReviewCohort(form: FormData) {
  const operator = await getOperatorUser('products');
  if (!operator) notFound();
  const id = String(form.get('cohort') || '');
  const mode = form.get('action');
  if (!isCampusId(id) || !['save', 'remove'].includes(String(mode))) notFound();
  const db = createAdminClient();
  const key = reviewCohortKey(id);
  if (mode === 'remove') {
    const result = await db.from('site_settings').delete().eq('key', key).eq('is_public', false);
    if (result.error) throw result.error;
  } else {
    const label = String(form.get('label') || '').trim();
    if (!label || label.length > 50) redirect('/admin/campus/study?manage=1&notice=name');
    const cohort = await db.from('cohorts').select('id,courses!inner(id)').eq('id',id)
      .is('archived_at',null).is('courses.archived_at',null).maybeSingle();
    if (cohort.error) throw cohort.error;
    if (!cohort.data) notFound();
    const result = await db.from('site_settings').upsert({ key, value: { label }, is_public: false,
      updated_by: operator.id, updated_at: new Date().toISOString() });
    if (result.error) throw result.error;
  }
  revalidatePath('/admin/campus/study');
  redirect('/admin/campus/study?manage=1&notice=' + (mode === 'remove' ? 'removed' : 'saved'));
}
