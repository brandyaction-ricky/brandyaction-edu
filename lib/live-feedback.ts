export const feedbackPermissions = [
  ['show_profile', '닉네임·프로필 사진'],
  ['show_brand', '상호·브랜드명·로고'],
  ['show_channel', '채널 이름·주소'],
  ['show_metrics', '매출·광고비 수치'],
] as const;

export const legacyFeedbackPermissions = [
  ['show_channel', '채널 이름·주소·프로필 사진'],
  ['show_brand', '상호·브랜드명·로고'],
  ['show_face', '얼굴·실명'],
  ['show_metrics', '매출·광고비·분석 수치'],
] as const;

export const feedbackConsentVersion = '2026-12-18';
export const feedbackAudience = { student: '수강 중', graduate: '졸업생' };

export function validFeedbackLink(link: string, driveOnly = false) {
  if (link.length > 1000 || !/^https:\/\/[^/]/i.test(link) || /[\s\\]/.test(link) ||
      Array.from(link).some(c => c.charCodeAt(0) < 32)) return false;
  try {
    const url = new URL(link);
    if (url.protocol !== 'https:' || url.username || url.password) return false;
    if (!driveOnly) return true;
    return url.host === 'drive.google.com' &&
      (/^\/(?:file\/d|(?:drive\/)?(?:u\/\d+\/)?folders)\/[\w-]+(?:\/|$)/.test(url.pathname) ||
       (['/open', '/uc'].includes(url.pathname) && !!url.searchParams.get('id')?.trim()));
  } catch { return false; }
}

export const maxCreativeLinks = 10;

export function feedbackInput(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (input.consent_version !== feedbackConsentVersion || input.edit_consent !== true ||
      input.privacy_consent !== true || 'allow_clips' in input || 'show_face' in input) return null;
  if (typeof input.request_id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.request_id)) return null;
  const { funnel_status, funnel_metrics, creative_urls, landing_url, product_package, question } = input;
  if (typeof funnel_status !== 'string' || !funnel_status.trim() || funnel_status.length > 1500 ||
      typeof funnel_metrics !== 'string' || !funnel_metrics.trim() || funnel_metrics.length > 1500 ||
      typeof product_package !== 'string' || !product_package.trim() || product_package.length > 1500 ||
      typeof question !== 'string' || !question.trim() || question.length > 1500 ||
      typeof landing_url !== 'string' || (landing_url.trim() !== '없음' && !validFeedbackLink(landing_url.trim())) ||
      !Array.isArray(creative_urls) || !creative_urls.length || creative_urls.length > maxCreativeLinks ||
      !creative_urls.every(link => typeof link === 'string')) return null;
  const links = creative_urls.map(link => link.trim());
  const noCreative = links.length === 1 && links[0] === '없음';
  if (!noCreative && !links.every(link => validFeedbackLink(link, true))) return null;

  const visibility: Record<string, boolean> = {};
  for (const [field] of feedbackPermissions) {
    if (typeof input[field] !== 'boolean') return null;
    visibility[field] = input[field];
  }
  return {
    request_id: input.request_id, funnel_status: funnel_status.trim(), funnel_metrics: funnel_metrics.trim(),
    // Keep URL columns link-only. On this version, empty links mean an explicit "없음".
    creative_urls: noCreative ? [] : links, landing_url: landing_url.trim() === '없음' ? '' : landing_url.trim(),
    product_package: product_package.trim(), question: question.trim(),
    edit_consent: true, privacy_consent: true, consent_version: feedbackConsentVersion,
    show_face: false, allow_clips: true, ...visibility,
  };
}
