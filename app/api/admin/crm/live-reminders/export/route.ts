import { getOperatorUser } from '@/lib/operator-permissions';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  arrivalLiveReminderConsentVersion, arrivalLiveReminderEvent, arrivalLiveReminderRetentionAt,
} from '@/features/campus/arrival/live-reminder-consent';
import { arrivalLiveReminderEnabled, arrivalLiveReminderReady } from '@/features/campus/arrival/live-reminder-server';
import { reminderWorkbook } from '@/features/campus/arrival/reminder-workbook';

const headers = {'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff'};
const expired = () => Date.now() >= Date.parse(arrivalLiveReminderRetentionAt);
const reject = (status: number) => new Response(null, {status, headers});

export async function POST(request: Request) {
  const url = new URL(request.url);
  if (!arrivalLiveReminderEnabled()) return reject(404);
  if (request.headers.get('origin') !== url.origin || url.search) return reject(403);

  try {
    const actor = await getOperatorUser('marketing');
    if (!actor?.permissions.members) return reject(403);
    if (expired()) return reject(410);
    if (!arrivalLiveReminderReady()) return reject(503);

    // Capture a fixed audience at click time. Offset pagination keeps phone
    // numbers out of query strings, including the Supabase request logs.
    const db = createAdminClient();
    const cutoff = new Date(Math.min(Date.now(), Date.parse(arrivalLiveReminderEvent.startsAt))).toISOString();
    const phones: string[] = [];
    let total: number | null = null;
    do {
      const {data, count, error} = await db.from('edu_campus_arrival_live_reminders')
        .select('phone', {count: total === null ? 'exact' : undefined})
        .eq('event_id', arrivalLiveReminderEvent.id)
        .eq('consent_version', arrivalLiveReminderConsentVersion)
        .lt('consented_at', cutoff)
        .order('phone', {ascending: true})
        .range(phones.length, phones.length + 499)
        .abortSignal(AbortSignal.timeout(8000));
      if (error || !data || expired()) return reject(expired() ? 410 : 503);
      total ??= count;
      if (total === 0) return reject(204);
      if (total === null || !data.length) return reject(503);
      for (const row of data) {
        if (phones.length && row.phone <= phones[phones.length - 1]) return reject(503);
        phones.push(row.phone);
      }
    } while (phones.length < total);
    if (phones.length !== total) return reject(503);

    const file = reminderWorkbook(phones);
    if (expired()) return reject(410);
    const audit = await db.from('audit_logs').insert({
      actor_user_id: actor.id, action: 'arrival.reminders_exported', entity_type: 'moonshot_live',
      entity_id: arrivalLiveReminderEvent.id,
      after_data: {count: total, consent_version: arrivalLiveReminderConsentVersion, cutoff},
    }).abortSignal(AbortSignal.timeout(6000));
    if (audit.error) return reject(503);
    if (expired()) return reject(410);
    return new Response(new Uint8Array(file), {headers: {
      ...headers,
      'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition':'attachment; filename="moonshot-7-20270119-solapi.xlsx"',
      'X-Recipient-Count': String(total),
    }});
  } catch {
    return reject(503);
  }
}
