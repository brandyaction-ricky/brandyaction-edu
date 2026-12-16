import type { Row } from './platform';

export function phoneNumber(value: unknown, required = false): string | null {
  const raw = String(value ?? '').trim();
  if (!raw && !required) return null;
  if (!/^[0-9+()\s-]+$/.test(raw)) throw new Error('연락처는 숫자와 하이픈으로 입력해 주세요.');
  const digits = raw.replace(/\D/g, '');
  if (!/^0\d{8,10}$/.test(digits)) throw new Error('연락처를 확인해 주세요. 예: 010-1234-5678');
  return digits;
}

export function cohortStatus(cohort: Row, now = Date.now()): string {
  const stored = String(cohort.status || 'upcoming');
  if (['cancelled', 'completed', 'closed'].includes(stored)) return stored;
  const at = (key: string) => cohort[key] ? Date.parse(String(cohort[key])) : NaN;
  if (at('operation_end_at') <= now) return 'completed';
  if (at('operation_start_at') <= now) return 'in_progress';
  if (at('recruitment_end_at') <= now) return 'closed';
  if (at('recruitment_start_at') > now) return 'upcoming';
  return stored;
}

export function cohortPeriod(cohort?: Row): string {
  if (!cohort) return '일정 추후 안내';
  const format = (v: unknown) => v ? new Date(String(v)).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' }) : '';
  return [format(cohort.operation_start_at), format(cohort.operation_end_at)].filter(Boolean).join(' ~ ') || '일정 추후 안내';
}

export function assetPath(value: unknown, supabaseUrl: string): string {
  if (!value) return '';
  const raw = String(value).trim();
  const prefix = `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/course-assets/`;
  return raw.startsWith(prefix) ? raw.slice(prefix.length) : raw;
}

export function validImage(value: unknown): boolean {
  if (typeof value !== 'string' || !value.trim()) return false;
  const raw = value.trim();
  if (/^https:\/\//i.test(raw)) {
    try { const u = new URL(raw); return !u.username && !u.password; } catch { return false; }
  }
  return /^(?:\/?(?:edu|site|images|assets|courses)\/)[A-Za-z0-9_./%-]+\.(?:png|jpe?g|webp|gif|avif)$/i.test(raw) && !raw.includes('..');
}

export function imagePreviewUrl(value: string, supabaseUrl: string): string {
  const raw = value.trim();
  if (!validImage(raw)) return '';
  if (raw.startsWith('/') || /^https:\/\//i.test(raw)) return raw;
  return supabaseUrl ? `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/course-assets/${raw}` : '';
}

export function databaseMessage(code?: string, message?: string): string {
    if (message === "ONGOING_COURSE_FIXED") return "지속 챌린지는 다른 상품으로 옮길 수 없습니다. 같은 상품의 주차를 선택해 주세요.";
  if (message === 'BLOCK_MEDIA_COURSE_MOVE') return '이 학습에는 현재 상품 전용 파일이 있습니다. 다른 상품으로 옮기려면 학습과 파일을 새로 등록해 주세요.';
  if (code === '23505') return '이미 사용 중인 코드·주소·순서입니다. 다른 값을 입력해 주세요.';
  if (code === '23514') return '허용 범위를 벗어난 값입니다. 정원·금액·날짜·상태를 확인해 주세요.';
  if (code === '23503') return '연결된 상품·기수·회원이 없거나 다른 데이터에서 사용 중입니다.';
  if (code === '23502') return '필수 항목을 모두 입력해 주세요.';
  return '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.';
}

// Only dependencies used by the current screen. Analytics is always aggregated by RPC.
export const adminTables: Record<string, string[]> = {
  conversion: [],
  "learning-care": [],
  home: ['courses', 'cohorts', 'mission_submissions', 'edu_questions'],
  products: ['courses', 'cohorts', 'curriculum_weeks', 'curriculum_lessons', 'lesson_contents'], cohorts: ['courses', 'cohorts', 'cohort_sessions', 'cohort_session_contents'],
  learning: ['courses', 'curriculum_weeks', 'curriculum_lessons', 'lesson_contents', 'curriculum_missions', 'mission_quizzes'],
  weeks: ['courses', 'curriculum_weeks'],
  contents: ['courses', 'curriculum_weeks', 'curriculum_lessons', 'lesson_contents'],
  missions: ['courses', 'curriculum_weeks', 'curriculum_lessons', 'curriculum_missions', 'mission_quizzes'],
  members: ['courses', 'cohorts'],
  reviews: ['courses', 'cohorts', 'enrollments', 'profiles', 'curriculum_missions', 'mission_submissions'],
  questions: ['edu_questions'],
  customers: ['profiles', 'crm_tags', 'crm_member_tags', 'coupons', 'courses', 'cohorts', 'enrollments'],
  staff: ['profiles', 'site_settings'],
  tags: ['crm_tags'], coupons: ['coupons', 'coupon_products', 'coupon_redemptions', 'courses', 'crm_tags'], 'product-reviews': ['courses', 'reviews', 'profiles'],
  banners: ['site_banners'], articles: ['articles', 'article_categories', 'site_settings'], testimonials: ['review_videos'],
  templates: ['crm_templates'], campaigns: ['crm_campaigns', 'crm_templates', 'crm_tags', 'crm_message_logs'],
  automations: ['crm_automations', 'crm_automation_runs', 'crm_templates', 'crm_tags', 'courses', 'cohorts'],
  orders: ['courses', 'cohorts', 'orders', 'order_items', 'payments', 'enrollments', 'edu_refund_requests'],
  landing: [], links: [], analytics: [], metrics: ['site_settings'], seo: ['site_settings'], settings: ['site_settings'],
};

export function adminSelectColumns(section: string, table: string): string {
  if (section === 'products' && table === 'courses') return '*';
  if (table === 'courses') return 'id,title,status,category,list_price,archived_at,display_order,created_at,updated_at';
  if (section === 'questions' && table === 'edu_questions') return 'id,user_id,course_id,lesson_id,learning_context,title,content,answer,status,is_archived,created_at,updated_at,profiles(id,full_name,email),courses(id,title)' + (process.env.NEXT_PUBLIC_EDU_QUESTION_IMAGES_ENABLED === 'true' ? ',image_id' : '');
  if (section === 'reviews' && table === 'mission_submissions') return '*,enrollments!inner(user_id,course_id,cohort_id,profiles!enrollments_user_id_fkey(id,full_name,email),courses(id,title),cohorts!enrollments_cohort_id_fkey(id,name)),curriculum_missions(id,title,instructions)';
  if (section === 'orders') {
    if (table === 'orders') return 'id,order_number,user_id,status,subtotal,discount_amount,total_amount,entry_src,is_test_order,customer_name,customer_email,customer_phone,created_at';
    if (table === 'cohorts') return 'id,course_id,name';
    if (table === 'order_items') return 'id,order_id,course_id,cohort_id,item_name,unit_price';
    if (table === 'enrollments') return 'id,order_item_id,course_id,status,created_at,access_ends_at,revoked_at';
  }
  return '*';
}

export const archiveValues: Record<string, Record<string, unknown>> = {
  products: { status: 'archived' }, cohorts: { status: 'cancelled' },
  learning: { is_published: false }, weeks: { is_published: false }, missions: { is_published: false },
  coupons: { is_active: false }, 'product-reviews': { status: 'hidden', is_featured: false },
  banners: { is_active: false }, articles: { status: 'hidden', is_featured: false },
  testimonials: { is_published: false }, questions: { is_archived: true },
};
// Home, member list and exports share this population (all roles, excluding withdrawal).
export const excludedMemberStatus = 'withdrawn';
