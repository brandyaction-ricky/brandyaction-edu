// This intake is independent of the editable 6th-cohort experience and its saved dates.
export const arrivalLiveReminderEvent = {
  id: 'moonshot-live-20270119',
  startsAt: '2027-01-19T21:00:00+09:00',
};
export const arrivalLiveReminderConsentVersion = 3;
export const arrivalLiveReminderRetentionAt = '2027-01-20T00:00:00+09:00';
export const arrivalLiveReminderRetentionLabel = '2027년 1월 20일 0시(한국 시간)';

export function reminderPurgeConfigured(value: string | undefined) {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    && Date.parse(value) === Date.parse(arrivalLiveReminderRetentionAt));
}
