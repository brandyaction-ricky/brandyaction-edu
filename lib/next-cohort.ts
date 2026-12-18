import type { Row } from './platform';
import { isPurchasableOffer } from './platform-rules';
import { productConversion } from './product-conversion';

export const nextConsentVersion = '2026-12-18';
export const validCourseId = (id: unknown): id is string =>
  typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);

export function canRequestNext(course: Row, cohorts: Row[], now = Date.now()) {
  const meta = (course.metadata || {}) as Record<string, unknown>;
  return course.status === 'published' && !course.archived_at && course.category === 'paid_class'
    && Number(course.list_price) > 0 && meta.productType !== 'digital' && !productConversion(meta).url
    && !cohorts.some(c => c.course_id === course.id && isPurchasableOffer(course, c, now));
}

export function nextRequest(input: unknown) {
  if (!input || typeof input !== 'object') return null;
  const r = input as Record<string, unknown>;
  if (!validCourseId(r.course) || r.version !== nextConsentVersion || r.privacy !== true || r.kakao !== true ||
    typeof r.fullName !== 'string' || typeof r.phone !== 'string') return null;
  const name = r.fullName.trim();
  const phone = r.phone.replace(/[ -]/g, '');
  if (!name || name.length > 50 || /[\p{Cc}]/u.test(name) || !/^010\d{8}$/.test(phone)) return null;
  return { course_id:r.course, full_name:name, phone, privacy_agreed:true, kakao_agreed:true, consent_version:nextConsentVersion };
}

export type Signup = { full_name:string; phone:string; created_at:string };
export function localSignupDate(iso: string) {
  return new Date(Date.parse(iso) + 9 * 3600000).toISOString().slice(0,16).replace('T', ' ');
}
export function hyphenate(phone:string) {
  return phone.replace(/^(010)(\d{4})(\d{4})$/, '$1-$2-$3');
}

export function signupCSV(rows:Signup[]) {
  const quote = (value:string) => {
    const safe = /^[\s\uFEFF]*[=+@\-]/u.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"','""') + '"';
  };
  return '\uFEFF이름,휴대폰 번호,신청 일시(KST),카카오톡 모집 안내 수신 동의\r\n' +
    rows.map(r => [r.full_name,hyphenate(r.phone),localSignupDate(r.created_at),'동의'].map(quote).join(',')).join('\r\n');
}
