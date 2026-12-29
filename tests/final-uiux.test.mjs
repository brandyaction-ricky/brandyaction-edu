import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import postcss from 'postcss';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const cache = new Map();
let search = new URLSearchParams();
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
function load(file) {
  const absolute = path.isAbsolute(file) ? file : path.join(root, file);
  if (cache.has(absolute)) return cache.get(absolute);
  const compiled = ts.transpileModule(fs.readFileSync(absolute, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const exports = {};
  cache.set(absolute, exports);
  new Function('exports', 'require', compiled)(exports, name => {
    if (name.endsWith('.css')) return {}; // CSS is bundled separately by Next.js.
    if (name === 'next/link') return function LinkStub(props) { return React.createElement('a', props); };
    if (name === 'next/navigation') return { useSearchParams: () => search, usePathname: () => '/order-complete', useRouter: () => ({ push() {}, replace() {}, refresh() {} }) };
    if (name === '@/lib/supabase/client') return { createClient: () => { throw Error('Unexpected authentication mutation during render'); } };
    if (name.startsWith('@/') || name.startsWith('.')) {
      const base = name.startsWith('@/') ? path.join(root, name.slice(2)) : path.resolve(path.dirname(absolute), name);
      const target = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map(extension => base + extension).find(file => fs.existsSync(file) && fs.statSync(file).isFile());
      if (!target) throw Error('Cannot resolve ' + name);
      return load(target);
    }
    return require(name);
  });
  return exports;
}
const html = (component, props) => renderToStaticMarkup(React.createElement(component, props));
const platform = load('lib/platform.ts');
const user = { id: 'user', full_name: '테스트 회원', email: 'member@example.test', role: 'member' };
const course = { id: 'course', slug: 'test-course', title: '등록된 테스트 클래스', summary: '실제 저장된 소개', description: '상세 학습 안내', duration_label: '4주', schedule_label: '매주 화요일', category: 'paid_class', status: 'published', list_price: 100000, metadata: {} };
const cohort = { id: 'cohort', course_id: 'course', name: '테스트 기수', status: 'recruiting', price: 100000, recruitment_start_at: '2020-01-01', recruitment_end_at: '2099-01-01' };
const enrollment = { id: 'enrollment', user_id: 'user', course_id: 'course', cohort_id: 'cohort', status: 'active', access_starts_at: '2020-01-01' };
const lesson = { id: 'lesson', week_id: 'week', title: '첫 번째 학습', day_number: 1, is_published: true };
const mission = { id: 'mission', lesson_id: 'lesson', title: '실행 미션', instructions: '안전한 안내', is_required: true, is_published: true, submission_type: 'text' };
const submission = { id: 'submission', enrollment_id: 'enrollment', mission_id: 'mission', status: 'submitted', attempt_number: 1, submitted_at: '2026-09-01T00:00:00Z', response: { text: '<script>unsafe()</script>', url: 'javascript:alert(1)' } };
const data = { courses: [course], cohorts: [cohort], enrollments: [enrollment], profiles: [user], curriculum_weeks: [{ id: 'week', course_id: 'course', week_number: 1, title: '시작하기', is_published: true }], curriculum_lessons: [lesson], edu_cohort_week_visibility: [{ cohort_id: 'cohort', week_id: 'week', is_published: true }], edu_cohort_lesson_visibility: [{ cohort_id: 'cohort', lesson_id: 'lesson', is_published: true }], curriculum_missions: [mission], mission_submissions: [submission], lesson_contents: [{ lesson_id: 'lesson', body_text: '등록된 학습 본문', resource_path: 'private/test.pdf', resource_name: '학습 자료.pdf' }], articles: [{ id: 'article', slug: 'test-article', title: '테스트 아티클', content_type: 'text', status: 'published', body: [{ type: 'paragraph', text: '콘텐츠' }] }], review_videos: [{ id: 'story', title: '등록된 고객 이야기', reviewer_name: '고객' }], orders: [], admin_summary: [{ id: 'summary', members: 1, activeEnrollments: 1, pendingReviews: 1, openQuestions: 0 }] };
const send = async () => { throw Error('Unexpected write during render'); };
test('member operations expose track progress on demand only when the learning feature is enabled', () => {
  const { AdminWorkflows } = load('app/ui/admin-workflows.tsx');
  const previous = process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED;
  try {
    process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED = 'true';
    assert.match(html(AdminWorkflows, { section: 'members', data, pending: false, send }), /과정별 진도 보기/);
    process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED = 'false';
    assert.doesNotMatch(html(AdminWorkflows, { section: 'members', data, pending: false, send }), /과정별 진도 보기/);
  } finally { if (previous === undefined) delete process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED; else process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED = previous; }
});

test('lesson text activates named and bare links while preserving existing copy', () => {
  const { LessonText } = load('app/ui/final/lesson-text.tsx');
  const markup = html(LessonText, { text: '[1. 클로드 설치하기]\n\n1. [클로드 다운로드 페이지](https://claude.com/download)를 엽니다.\n2. https://example.test/guide(a(b))?q=1&lang=ko.\n3. [내 클래스](/my)에서 이어갑니다.' });
  assert.match(markup, /\[1\. 클로드 설치하기\]\n\n1\. <a href="https:\/\/claude.com\/download" target="_blank" rel="noopener noreferrer">클로드 다운로드 페이지<\/a>를 엽니다/);
  assert.match(markup, /href="https:\/\/example.test\/guide\(a\(b\)\)\?q=1&amp;lang=ko"/);
  assert.match(markup, /<\/a>\.\n3\./);
  assert.match(markup, /href="\/my"/);
  assert.match(html(LessonText, { text: '[자료](https://example.test/guide(a(b)))' }), /href="https:\/\/example.test\/guide\(a\(b\)\)"/);
  assert.match(html(LessonText, { text: '(https://example.test/download).' }), /<\/a>\)\./);
});

test('question answers activate safe links without executing HTML', () => {
  const { AnswerText } = load('app/ui/final/lesson-text.tsx');
  const markup = html(AnswerText, { text: '문의: http://example.test/help. <script>alert(1)</script> [다음 단계](https://example.test/next)' });
  assert.match(markup, /<a href="http:\/\/example\.test\/help" target="_blank" rel="noopener noreferrer">http:\/\/example\.test\/help<\/a>\./);
  assert.match(markup, /href="https:\/\/example\.test\/next"/);
  assert.doesNotMatch(markup, /<script>/);
  assert.doesNotMatch(html(AnswerText, { text: '[위험](javascript:alert(1))' }), /<a /);
});

test('lesson text never turns unsafe destinations or HTML into executable markup', () => {
  const { LessonText } = load('app/ui/final/lesson-text.tsx');
  for (const destination of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', '//example.test', '/\\example.test', 'https://', 'https://example.test/\u0001']) {
    const markup = html(LessonText, { text: `[위험한 링크](${destination})` });
    assert.doesNotMatch(markup, /<a[\s>]|<script[\s>]/);
    assert.match(markup, /위험한 링크/);
  }
  assert.doesNotMatch(html(LessonText, { text: '<img src=x onerror=alert(1)> <script>alert(1)</script>' }), /<(img|script)[\s>]/);
  assert.equal(html(LessonText, { text: '[미완성](주소\n기존 본문' }), '<span class="lesson-text-links">[미완성](주소\n기존 본문</span>');
});

test('saved lesson markdown renders the same clickable link in classroom and editor preview', () => {
  const bodyText = '1. [클로드 다운로드 페이지](https://claude.com/download)를 엽니다.';
  const lessonData = { ...data, lesson_contents: [{ lesson_id: 'lesson', body_text: bodyText }] };
  const { Classroom } = load('app/ui/final/classroom.tsx');
  const { LearningEditor } = load('app/ui/final/learning-editor.tsx');
  for (const markup of [
    html(Classroom, { path: ['learn', 'enrollment', 'lesson'], data: lessonData, pending: false, send, loading: false }),
    html(LearningEditor, { data: lessonData, row: lesson, pending: false, send, back() {} }),
  ]) assert.match(markup, /<a href="https:\/\/claude.com\/download" target="_blank" rel="noopener noreferrer">클로드 다운로드 페이지<\/a>/);
  assert.equal(lessonData.lesson_contents[0].body_text, bodyText);
});

test('shared week field accepts and serializes zero without lowering the lesson day minimum', () => {
  const { FieldControl, formValues } = load('app/ui/final/admin-editors.tsx');
  const section = platform.sections.find(item => item.key === 'weeks');
  const markup = html(FieldControl, { section, row: { week_number: 0 }, field: section.fields.find(item => item.key === 'week_number'), data, pending: false });
  assert.match(markup, /min="0"/);
  assert.match(markup, /value="0"/);
  const form = new FormData();
  form.set('week_number', '0');
  assert.equal(formValues(section, form).week_number, 0);
  const day = html(FieldControl, { section, row: { day_number: 1 }, field: { key: 'day_number', label: '일차', type: 'number' }, data, pending: false });
  assert.match(day, /min="1"/);
});

test('final design styles are isolated, reproducible and exclude prototype runtime', () => {
  assert.equal(read('app/ui/final/tokens.css'), read('design-reference/source/shared/tokens.css'));
  for (const [area, scope] of [['frontend', '.edu-front'], ['admin', '.edu-admin']]) {
    const source = [`${area}/src/interface.css`, 'shared/tokens.css', 'shared/components.css', `${area}/src/experience.css`].map(file => read('design-reference/source/' + file)).join('\n');
    const rules = postcss.parse(source);
    rules.walkRules(rule => {
      if (rule.parent.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
      rule.selectors = rule.selectors.map(selector => [':root', 'body', 'html'].includes(selector) ? scope : /^(?:body|html)(?=[.\s:#[])/.test(selector) ? selector.replace(/^(body|html)/, scope) : `${scope} ${selector}`);
    });
    assert.equal(read(`app/ui/final/${area}.css`), `/* Generated from final UIUX source; run node scripts/build-uiux-css.mjs. */\n${rules.toString().trimEnd()}\n`);
  }
  const layout = read('app/layout.tsx');
  assert.ok(layout.includes('./ui/final/frontend.css') && layout.includes('./ui/final/admin.css') && !layout.includes('@/features/admin-ui/styles/admin-system.css'));
  const adminLayout = read('app/admin/layout.tsx');
  for (const file of ['product-editor.css','learning-editor.css','admin-system.css']) {
    assert.ok(!layout.includes(file) && adminLayout.includes(file));
  }
  assert.doesNotMatch(layout, /ui\/(design|platform)\.css/);
  for (const file of fs.readdirSync(path.join(root, 'app/ui/final')).filter(file => file.endsWith('.tsx'))) assert.doesNotMatch(read('app/ui/final/' + file), /dangerouslySetInnerHTML|design-reference\/source|data-demo=/);
});
test('admin controls, date filters and data tables share consistent sizing', () => {
  const system = read('app/ui/final/admin-system.css');
  const admin = read('app/ui/final/admin.css');
  const tracking = read('app/ui/landing/tracking-admin.css');
  assert.match(system, /--admin-control-height:40px/);
  assert.match(system, /--admin-control-height-sm:36px/);
  assert.match(system, /--admin-table-head-height:44px/);
  assert.match(system, /--admin-table-row-height:44px/);
  assert.match(admin, /\.edu-admin \.date-range input\[type=date\]\{[^}]*height:40px;min-height:40px/);
  assert.match(admin, /\.edu-admin \.date-range>\.btn\{height:40px;min-height:40px/);
  assert.match(admin, /\.edu-admin button:focus-visible[^}]*outline:2px solid var\(--ba-info\);outline-offset:2px/);
  assert.match(tracking, /\.edu-admin \.tracking-inline-select\{[^}]*height:40px;min-height:40px/);
});

test('task-based admin categories and scoped navigation render from the admin UI feature', () => {
  const { AdminShell, adminNavigationIcon, finalAdminGroups } = load('features/admin-ui.ts');
  const { Overview } = load('app/ui/final/admin-shell.tsx');
  assert.equal(finalAdminGroups.length, 8);
  const keys = finalAdminGroups.flatMap(([, items]) => items);
  assert.equal(keys.length, new Set(keys).size);
  assert.ok(finalAdminGroups.every(([, items]) => items.length <= 6));
  const props = { current: 'overview', available: platform.sections, user: { ...user, role: 'admin' }, pendingReviews: 1, openQuestions: 2, mobile: false, setMobile() {}, logout: async () => {} };
  const markup = html(AdminShell, { ...props, children: React.createElement(Overview, { data, available: platform.sections }) });
  const navigationMarkup = markup.match(/<nav aria-label="관리자 카테고리">[\s\S]*?<\/nav>/)?.[0] || '';
  assert.match(navigationMarkup, /href="\/admin\/campus\/webinars"[\s\S]*?웨비나·캠퍼스 관리/);
  assert.match(navigationMarkup, /상품·판매 설정/);
  assert.match(navigationMarkup, /커리큘럼 편집/);
  assert.match(navigationMarkup, /수강생 현황/);
  assert.ok(navigationMarkup.includes('href="/admin/next-cohort"'));
  const limited = html(AdminShell, { ...props, user: { ...user, role:'staff' }, available:platform.sections.filter(x=>x.key!=='customers') });
  assert.ok(!limited.includes('href="/admin/next-cohort"'));
  assert.doesNotMatch(navigationMarkup, /href="\/admin\/weeks"/);
  assert.match(navigationMarkup, /href="\/admin\/learning"/);
  assert.match(navigationMarkup, /href="\/admin\/questions"[\s\S]*?미답변 2건[\s\S]*?>2<\/span>/);
  assert.match(markup, /href="\/admin\/questions"[^>]*>[\s\S]*?질문함<\/a>/);
  for (const [label] of finalAdminGroups) assert.ok(markup.includes(label));
  assert.match(markup, /class="nav-group"/); assert.match(markup, /lucide/);
  assert.match(markup, /aria-label="운영 메뉴 바로가기"/);
  assert.ok(markup.indexOf('지금 처리할 일') < markup.indexOf('aria-label="운영 메뉴 바로가기"'));
  const expectedIcons = {
    products: 'package', cohorts: 'calendar-days',
    contents: 'film', missions: 'clipboard-check', members: 'user-round-check', reviews: 'file-check-corner',
    questions: 'message-circle-question-mark', customers: 'contact-round', tags: 'tags', coupons: 'ticket-percent',
    'product-reviews': 'star', banners: 'panels-top-left', articles: 'newspaper',
    testimonials: 'quote', orders: 'receipt-text', conversion: 'target',
    landing: 'chart-line', analytics: 'chart-no-axes-combined',
    campaigns: 'send',
    templates: 'messages-square', automations: 'workflow', seo: 'search-check', settings: 'sliders-horizontal', staff: 'shield-check',
  };
  for (const [key, icon] of Object.entries(expectedIcons)) {
    assert.ok(adminNavigationIcon(key));
    assert.match(markup, new RegExp(`href="/admin/${key}"[\\s\\S]*?lucide-${icon}`), key);
  }
  const restricted = html(AdminShell, { ...props, available: platform.sections.filter(row => row.key === 'products') });
  assert.doesNotMatch(restricted, /href="\/admin\/campus\/webinars"/);
  assert.doesNotMatch(restricted, /href="\/admin\/(questions|customers|members|orders)"/);
});
test('home customer stories carousel and accessible profile dropdown are present', () => {
  const platformSource = read('app/ui/platform.tsx');
  assert.match(platformSource, /<StoryCarousel stories=\{rows\("review_videos"\)\} \/>/);
  assert.match(platformSource, /aria-label="내 프로필 메뉴"/);
  assert.match(platformSource, /aria-expanded=\{profileMenuOpen\}/);
  for (const href of ['/my', '/my/profile', '/my/coupons', '/my/orders', '/my/classes'])
    assert.ok(platformSource.includes(`href="${href}"`));
  assert.match(read('app/ui/final/story-carousel.tsx'), /이전 고객 이야기[\s\S]*다음 고객 이야기/);
  const frontendCss = read('app/ui/final/frontend.css');
  assert.match(frontendCss, /\.edu-front \.profile-menu\{position:absolute;/);
  assert.doesNotMatch(frontendCss, /\.edu-front \.edu-front \.profile-menu/);
});
test('three signup methods and product detail variants use the final publishing structures', () => {
  const { AuthView, ProductDetail, ArticlesView, StoriesView } = load('app/ui/final/public-views.tsx');
  const authCss = read('app/ui/google-id-signin.css');
  const frontendCss = read('app/ui/final/frontend.css');
  assert.match(frontendCss, /\.form-card\.auth-card>\.auth-social-stack,[^}]*\.form-card\.auth-card>\.email-auth\{width:100%;max-width:400px;margin-inline:auto\}/);
  assert.match(frontendCss, /\.form-card\.auth-card>\.email-auth\{margin-bottom:16px\}/);
  assert.match(frontendCss, /\.auth-social-stack>\.btn,[^}]*\.auth-social-stack>\.google-id-signin,[^}]*\.email-auth>\.btn\{width:100%;max-width:400px;box-sizing:border-box\}/);
  assert.match(frontendCss, /\.auth-card>h1,[^}]*\.auth-card>\.lead\{text-align:center\}/);
  assert.match(authCss, /\.google-id-button\{display:flex;justify-content:center;overflow:hidden\}/);
  for (const signup of [false, true]) {
    const markup = html(AuthView, { signup, pending: false, social: send, next: '/my' });
    assert.match(markup, /form-card auth-card/); assert.match(markup, /카카오로 계속하기/); assert.match(markup, /Google로 계속하기/); assert.doesNotMatch(markup, /type="password"/);
    assert.match(markup, new RegExp(signup ? '이메일로 회원가입' : '이메일로 로그인'));
  }
  assert.match(html(ProductDetail, { course, data }), /product-layout/);
  assert.match(html(ProductDetail, { course: { ...course, list_price: 0, category: 'free' }, data }), /free-body/);
  assert.match(html(ProductDetail, { course: { ...course, category: 'digital' }, data }), /product-layout/);
  const resourceId = '11111111-1111-4111-8111-111111111111';
  const currentFree = { ...course, list_price: 0, category: 'free', metadata: { detail_images: [{ path: 'https://cdn.example/current-detail.webp', name: '상세', alt: '' }], product_resources: [{ id: resourceId, name: '무료 자료.pdf', scope: 'public' }] } };
  const campaignData = { ...data, landing_configs: [{ id: course.id, enabled: true, kakao_url: 'https://open.kakao.com/o/testRoom', cta_label: '참여하기', custom_sections: false, sections: [], course_snapshot: { title: '발행 당시 제목', metadata: {} } }] };
  const campaign = html(ProductDetail, { course: currentFree, data: campaignData });
  assert.match(campaign, /current-detail\.webp/); assert.match(campaign, /무료 자료\.pdf/); assert.match(campaign, /resource=11111111/);
  assert.match(campaign, /class="campaign-sticky"[\s\S]*?class="btn primary large full"/);
  assert.doesNotMatch(campaign, /campaign-cta-copy|무료 클래스 · 바로 참여/);
  assert.match(html(ArticlesView, { data, user, loading: false }), /테스트 아티클/);
  assert.match(html(StoriesView, { data, loading: false }), /등록된 고객 이야기/);
});
test('a published paid product uses its upcoming cohort for CTA and the actual deadline', () => {
  const { ProductDetail } = load('app/ui/final/public-views.tsx');
  const upcoming = { ...cohort, id: 'upcoming-cohort', status: 'upcoming', recruitment_start_at: '2098-12-01T00:00:00Z', recruitment_end_at: '2099-01-31T00:00:00Z' };
  const markup = html(ProductDetail, { course, data: { ...data, cohorts: [upcoming], enrollments: [] } });
  assert.match(markup, /login\?next=%2Fcheckout%3Fcohort%3Dupcoming-cohort/);
  assert.match(markup, /2099/);
  assert.doesNotMatch(markup, /다음 모집 준비 중|이용·환불 안내/);
});
test('article hub includes the managed free-video banner and representative thumbnails', () => {
  const { ArticlesView } = load('app/ui/final/public-views.tsx');
  const banner = { id: 'edu_article_banner', value: { enabled: true, title: '회원 무료 영상', videos: [{ title: '첫 영상', url: 'https://youtu.be/dQw4w9WgXcQ', available: true }] } };
  const category = { id: 'category-marketing', name: '마케팅', slug: 'marketing', is_active: true, display_order: 0 };
  const articleData = { ...data, article_banner: [banner], article_categories: [category], articles: [{ ...data.articles[0], category_id: category.id, cover_image_url: 'https://cdn.example/thumb.webp', cover_image_alt: '대표 이미지' }] };
  const markup = html(ArticlesView, { data: articleData, user, loading: false });
  assert.match(markup, /회원 무료 영상/);
  assert.match(markup, /article-thumbnail/);
  assert.match(markup, /thumb\.webp/);
  assert.match(markup, /article-card-grid/);
  assert.match(markup, /마케팅/);
  assert.doesNotMatch(markup, /class="tag">(?:인사이트|영상)</);
  const platformSource = read('app/ui/platform.tsx');
  assert.doesNotMatch(platformSource, /THE WAY WE LEARN|시청에서 멈추지 않는/);
  assert.match(platformSource, /<SiteFooter\b/);
  assert.match(platformSource, /learning-footer-links/);
  assert.doesNotMatch(platformSource, /className="wrap flex gap8 mb24"/);
  assert.doesNotMatch(read('app/ui/final/home-hero.tsx'), /지식을 넘어, 실행이 남는 학습|LEARN\. APPLY\. REPEAT/);
  const footerSource = read('app/ui/final/site-footer.tsx');
  const footerStyles = read('app/ui/final/site-footer.css');
  assert.match(footerSource, /제2026-충남천안-1825호/);
  assert.match(footerSource, /policies\/refund/);
  assert.match(footerSource, /policies\/privacy#advertising/);
  assert.match(footerStyles, /\.edu-front \.learning-footer-links/);
});

test('product HTML takes precedence over old images and both layouts retain the product CTA destination and label with the shared primary style', () => {
  const integrationStyles = read('app/ui/final/integration.css');
  assert.match(integrationStyles, /\.bottom-cta\.single-cta \.btn \{[^}]*max-width: none/);
  const { ProductDetail } = load('app/ui/final/public-views.tsx');
  const changed = { ...course, category: 'free', list_price: 0, metadata: { detail_html: '<h1>원본 디자인</h1>', detail_html_document: '<style>.hero{color:red}</style><h1 class="hero">원본 디자인</h1>', detail_images: [{ path: 'https://cdn.example/old-detail.webp' }], cta_price_label: '지금 무료', cta_label: '새로운 참여 버튼', cta_url: 'https://example.test/webinar', cta_color: '#123456' } };
  for (const campaigns of [[], [{ id: course.id, enabled: true, kakao_url: 'https://open.kakao.com/o/legacy', cta_label: '예전 버튼', sections: [] }]]) {
    const markup = html(ProductDetail, { course: changed, data: { ...data, enrollments: [], landing_configs: campaigns } });
    assert.match(markup, /상품 HTML 상세페이지/);
    assert.doesNotMatch(markup, /old-detail.webp|예전 버튼/);
    assert.match(markup, /새로운 참여 버튼/);
    assert.match(markup, campaigns.length ? /class="campaign-sticky"/ : /bottom-cta single-cta/);
    assert.doesNotMatch(markup, /class="cta-price"[^>]*>지금 무료/);
    assert.match(markup, /href="https:\/\/example.test\/webinar"/);
    assert.doesNotMatch(markup, /background-color:#123456/);
    assert.match(markup, /class="btn primary[^"]*"[^>]*data-product-cta/);
  }
  const emptyFreeMarkup = html(ProductDetail, { course: changed, data: { ...data, enrollments: [], landing_configs: [], lesson_contents: [] } });
  assert.doesNotMatch(emptyFreeMarkup, /free-downloads|클래스와 함께 사용할 자료|신청·구매 후 제공되는 자료/);
  const paidMarkup = html(ProductDetail, { course, data });
  assert.match(paidMarkup, /bottom-cta product-mobile-cta/);
  assert.match(paidMarkup, /class="cta-price"/);
  const { formValues } = load('app/ui/final/admin-editors.tsx');
  const form = new FormData(); form.set('title', '이름만 변경');
  assert.deepEqual(formValues(platform.sections.find(row => row.key === 'products'), form), { title: '이름만 변경' });
  const editorMarkup = html(load('app/ui/final/admin-editors.tsx').ProductEditor, { data, row: changed, pending: false, send: async () => {}, back: () => {} });
  assert.match(editorMarkup, /버튼 옆 안내 문구/);
  assert.match(editorMarkup, /name="cta_price_label"/);
});
test('article management renders the connected three-video banner editor', () => {
  const { ArticleBannerEditor } = load('app/ui/final/article-banner-editor.tsx');
  const markup = html(ArticleBannerEditor, { settings: [], send, pending: false });
  assert.match(markup, /회원 무료강의 상단 영역/);
  assert.match(markup, /무료강의 3강 설정/);
  assert.equal((markup.match(/YouTube URL/g) || []).length, 3);
  assert.match(read('app/ui/platform.tsx'), /아티클 콘텐츠[\s\S]*노출·무료강의 설정/);
  assert.match(read('app/api/platform/route.ts'), /if \(!bannerResult\.error\)[\s\S]*사업자를 위한 마케팅·AI 매출 진단/);
  assert.ok(platform.sections.find(row => row.key === 'articles').fields.some(field => field.key === 'cover_image_path'));
});
test('all member screens render real data, with no authentication or payment writes', () => {
  const { MemberViews } = load('app/ui/final/member-views.tsx');
  for (const section of ['dashboard', 'classes', 'missions', 'questions', 'orders', 'coupons', 'resources', 'profile', 'reviews']) {
    const markup = html(MemberViews, { section, data, user, pending: false, send, logout: send });
    assert.match(markup, /account-layout/, section);
    assert.doesNotMatch(markup, /href="(?:undefined|null|javascript:)/, section);
  }
});
test('dashboard completed lesson count matches visible active-enrollment progress', () => {
  const { MemberViews } = load('app/ui/final/member-views.tsx');
  const secondEnrollment = { id: 'enrollment-two', user_id: 'user', course_id: 'course-two', cohort_id: 'cohort-two', status: 'active', access_starts_at: '2020-01-01' };
  const progressData = {
    ...data,
    courses: [...data.courses, { ...course, id: 'course-two', slug: 'second-course', title: '두 번째 테스트 클래스' }],
    cohorts: [...data.cohorts, { ...cohort, id: 'cohort-two', course_id: 'course-two', name: '두 번째 테스트 기수' }],
    enrollments: [enrollment, secondEnrollment],
    curriculum_weeks: [...data.curriculum_weeks, { id: 'week-two', course_id: 'course-two', week_number: 1, title: '두 번째 시작하기', is_published: true }],
    curriculum_lessons: [...data.curriculum_lessons, { id: 'lesson-two', week_id: 'week-two', title: '두 번째 학습', day_number: 1, is_published: true }],
    edu_cohort_week_visibility: [...data.edu_cohort_week_visibility, { cohort_id: 'cohort-two', week_id: 'week-two', is_published: true }],
    edu_cohort_lesson_visibility: [...data.edu_cohort_lesson_visibility, { cohort_id: 'cohort-two', lesson_id: 'lesson-two', is_published: true }],
    lesson_progress: [
      { enrollment_id: 'enrollment', lesson_id: 'lesson', completed_at: '2026-09-20T00:00:00Z' },
      { enrollment_id: 'enrollment', lesson_id: 'removed-lesson', completed_at: '2026-09-19T00:00:00Z' },
      { enrollment_id: 'historic-enrollment', lesson_id: 'lesson', completed_at: '2026-09-18T00:00:00Z' },
      { enrollment_id: 'enrollment-two', lesson_id: 'lesson-two', completed_at: '2026-09-17T00:00:00Z' },
    ],
  };
  const markup = html(MemberViews, {
    section: 'dashboard',
    data: progressData,
    user,
    pending: false,
    send,
    logout: send,
  });
  const classesMarkup = html(MemberViews, { section: 'classes', data: progressData, user, pending: false, send, logout: send });
  assert.equal((classesMarkup.match(/1 \/ 1개 학습 완료/g) || []).length, 2);
  const completedStat = markup.split('<a class="member-stat"').find((item) => item.includes('<span>학습 완료</span>'));
  assert.ok(completedStat, '학습 완료 대시보드 통계가 렌더링되어야 합니다.');
  assert.match(completedStat, /<strong>2<small>개<\/small><\/strong>/);
});
test('classroom, mission, checkout and completion preserve authorized workflow entry points', () => {
  const { Classroom } = load('app/ui/final/classroom.tsx');
  assert.match(html(Classroom, { path: ['learn', 'enrollment', 'lesson'], data, pending: false, send, loading: false }), /learning-layout/);
  assert.match(html(Classroom, { path: ['learn', 'enrollment', 'lesson', 'mission'], data, pending: false, send, loading: false, missionId: 'mission' }), /mission-guide/);
  const { ResourceRow } = load('app/ui/final/primitives.tsx');
  const resource = html(ResourceRow, { content: data.lesson_contents[0] });
  assert.match(resource, /\/api\/platform\/resource\?lesson=lesson/); assert.doesNotMatch(resource, /private\/test/);
  search = new URLSearchParams('cohort=cohort');
  const { Checkout } = load('app/ui/final/checkout.tsx');
  const checkout = html(Checkout, { data, user, send, pending: false });
  assert.match(checkout, /checkout-layout/);
  assert.match(checkout, /<button[^>]*type="button"[^>]*aria-describedby="checkout-agreement-help"[^>]*>[^<]*필수 항목 한 번에 선택/s);
  assert.match(checkout, /value="CARD"/);
  assert.doesNotMatch(checkout, /VIRTUAL_ACCOUNT|가상계좌/);
  assert.match(checkout, /<input[^>]*checked=""[^>]*value="CARD"/);
  assert.match(checkout, /카드·간편결제/);
  assert.match(checkout, /무통장입금/);
  assert.doesNotMatch(checkout, /입금 후 카카오톡 채널 문의/);
  assert.match(read('app/api/platform/route.ts'), /paidCourseReadinessIssues[\s\S]*판매 준비가 완료되지 않았습니다/);
  search = new URLSearchParams('order=order');
  const { OrderResult } = load('app/ui/order-result.tsx');
  const result = html(OrderResult, { data: { ...data, orders: [{ id: 'order', status: 'paid', total_amount: 0 }] }, refresh: send });
  assert.match(result, /completion/); assert.match(result, /무료 클래스 신청이 완료/);
  search = new URLSearchParams();
});
test('catalogues and separate editors render without dropping existing fields', () => {
  const { AdminCatalog } = load('app/ui/final/admin-catalog.tsx');
  for (const key of ['products', 'cohorts', 'learning', 'missions', 'questions', 'customers', 'tags', 'coupons', 'product-reviews', 'banners', 'articles', 'testimonials']) {
    const section = platform.sections.find(row => row.key === key);
    assert.ok(html(AdminCatalog, { section, data, selection: [], setSelection() {}, edit() {}, archive() {}, pending: false, loading: false, pagination: null, setPage() {}, exportCsv() {} }).length > 100, key);
  }
  const props = { data, selection: [], setSelection() {}, edit() {}, archive() {}, pending: false, loading: false, pagination: null, setPage() {}, exportCsv() {} };
  const weekMarkup = html(AdminCatalog, { ...props, data: { ...data, courses: [...data.courses, { id: 'other-course', title: '다른 상품' }], curriculum_weeks: [...data.curriculum_weeks, { id: 'other-week', course_id: 'other-course', week_number: 1, title: '다른 상품 주차' }, { id: 'third-week', course_id: 'course', week_number: 2, title: '두 번째 주차' }] }, send, section: platform.sections.find(row => row.key === 'weeks') });
  assert.match(weekMarkup, /aria-label="주차 상품"/);
  assert.match(weekMarkup, /class="week-group-heading"[\s\S]*?1주차[\s\S]*?2주차/);
  assert.match(weekMarkup, /다른 상품 주차 아래로 이동/);
  assert.match(weekMarkup, /weeks-create[\s\S]*?새로 등록/);
  assert.match(weekMarkup, /weeks-table-workspace/);
  assert.doesNotMatch(weekMarkup, /<caption[^>]*>주차 구성 목록<\/caption>/);
  assert.match(read('app/ui/final/admin.css'), /weeks-table-workspace[\s\S]*?flex:1 1 auto[\s\S]*?overflow-x:auto/);
  assert.match(read('app/ui/final/admin.css'), /weeks-table-workspace \.week-group-heading th\{[^}]*background:#f2f3f5/);
  const products = html(AdminCatalog, { ...props, section: platform.sections.find(row => row.key === 'products') });
  assert.match(products, /admin-filter-bar admin-pilot-filter/);
  assert.ok(products.indexOf('aria-label="판매 상태"') < products.indexOf('placeholder="상품명 검색"'));
  assert.match(products, /상품 등록/);
  assert.match(products, /admin-table-density--standard/);
  assert.match(products, /전체 상품/); assert.match(products, /연결 기수/); assert.match(products, /<th>자료<\/th>/);
  assert.match(products, /공개 점검/); assert.match(read('app/api/platform/route.ts'), /archivedProducts/);
  assert.match(products, /상품 표시 범위/); assert.match(products, /삭제된 상품/);
  assert.match(products, /catalog-actions/); assert.match(products, /등록된 테스트 클래스 삭제/); assert.match(products, /등록된 테스트 클래스 수정/);
  assert.ok(products.indexOf('등록된 테스트 클래스 수정') < products.indexOf('등록된 테스트 클래스 삭제'));
  assert.doesNotMatch(products, /PRD-|\/classes\/test-course/);
  assert.doesNotMatch(products, />삭제<\/button>|>수정<\/button>/);
  const cohorts = html(AdminCatalog, { ...props, section: platform.sections.find(row => row.key === 'cohorts') });
  assert.doesNotMatch(cohorts, /<caption[^>]*>기수·회차 관리 목록<\/caption>/);
  const catalogSource = read('app/ui/final/admin-catalog.tsx');
  assert.match(catalogSource, /action: "restore-products"/); assert.match(catalogSource, /복원\s*<\/AdminButton>/);
  const countedProducts = html(AdminCatalog, { ...props, data: { ...data, product_summary: [{ id: 'product-summary', total: 12, published: 7, upcoming: 3, draft: 2 }] }, section: platform.sections.find(row => row.key === 'products') });
  for (const value of ['12', '7', '3', '2']) assert.match(countedProducts, new RegExp(`>${value}개<`));
  assert.doesNotMatch(products, /목록 내보내기 · 선택 관리|삭제 항목 포함|현재 페이지 CSV|상품은 가격·판매·자료의 단위/);
  const bannerData = { ...data, site_banners: [{ id: 'banner-2', title: '두 번째', display_order: 2, is_active: true }, { id: 'banner-1', title: '첫 번째', display_order: 1, is_active: true }] };
  const banners = html(AdminCatalog, { ...props, data: bannerData, send, section: platform.sections.find(row => row.key === 'banners') });
  assert.ok(banners.indexOf('첫 번째') < banners.indexOf('두 번째'));
  assert.match(banners, /첫 번째 아래로 이동|두 번째 위로 이동/);
  assert.doesNotMatch(banners, /배너 노출 기준|연결 페이지 확인|목록 내보내기 · 선택 관리/);
  const tagMarkup = html(AdminCatalog, { ...props, data: { ...data, crm_tags: [{ id: 'tag', name: '무료 1강', tag_kind: 'automatic', rule_key: 'free_lesson_1', is_active: true }] }, section: platform.sections.find(row => row.key === 'tags') });
  assert.match(tagMarkup, /무료강의 1강 시청|조건설정/);
  assert.doesNotMatch(tagMarkup, /자동 태그 적용 흐름|조건 변경 시 영향/);
  const couponMarkup = html(AdminCatalog, { ...props, data: { ...data, coupons: [{ id: 'coupon', name: '첫 구매', code: 'WELCOME10', discount_type: 'percentage', discount_value: 10, minimum_order_amount: 100000, product_scope: 'paid', issue_target: 'all', is_active: true }], coupon_redemptions: [{ id: 'use', coupon_id: 'coupon', status: 'used' }] }, section: platform.sections.find(row => row.key === 'coupons') });
  assert.match(couponMarkup, /발급 중|사용 횟수|1 \/ ∞|설정/);
  const platformSource = read('app/ui/platform.tsx');
  const pageSource = read('app/[[...path]]/page.tsx');
  assert.match(platformSource, /무료강의 3강 시청[\s\S]*결제 완료[\s\S]*미션 수행[\s\S]*회원가입/);
  assert.match(platformSource, /쿠폰 등록·설정/);
  assert.match(platformSource, /<CouponFields/);
  assert.match(read('app/ui/final/coupon-fields.tsx'), /최소 주문 금액[\s\S]*회원별 사용 횟수/);
  const learning = html(AdminCatalog, { ...props, section: platform.sections.find(row => row.key === 'learning') });
  assert.match(learning, /learning-layout/); assert.match(learning, /학습 구성/); assert.match(learning, /lesson-list-item/);
  const missions = html(AdminCatalog, { ...props, section: platform.sections.find(row => row.key === 'missions') });
  assert.match(missions, /mission-week-pills/); assert.match(missions, /일차별 미션/); assert.match(missions, /mission-row/);
  const groupedMissions = html(AdminCatalog, { ...props, data: { ...data, courses: [...data.courses, { id: 'other-course', title: '다른 상품' }], curriculum_weeks: [...data.curriculum_weeks, { id: 'other-week', course_id: 'other-course', week_number: 1, title: '다른 상품 주차' }] }, section: platform.sections.find(row => row.key === 'missions') });
  assert.match(groupedMissions, /mission-week-picker/);
  assert.equal((groupedMissions.match(/class="mission-product-group"/g) || []).length, 2);
  assert.match(groupedMissions, /다른 상품[\s\S]*?1개 주차/);
  assert.match(missions, /콘텐츠 편집/); assert.match(missions, /learning-editor\?id=lesson/);
  const questionMarkup = html(AdminCatalog, { ...props, data: { ...data, edu_questions: [{ id: 'question', title: '답변 필요한 질문', content: '질문 내용', answer: null, status: 'open', created_at: '2026-09-24' }] }, section: platform.sections.find(row => row.key === 'questions') });
  assert.match(questionMarkup, /question-admin-card/); assert.match(questionMarkup, /답변하기/);
  const customers = html(AdminCatalog, { ...props, section: platform.sections.find(row => row.key === 'customers') });
  assert.match(customers, /마케팅 수신 동의/); assert.match(customers, /수강 중인 클래스/); assert.match(customers, /전체 클래스/);
  const { ProductEditor } = load('app/ui/final/admin-editors.tsx');
  const { LearningEditor } = load('app/ui/final/learning-editor.tsx');
  const markup = html(ProductEditor, { data, row: course, pending: false, send, back() {} });
  assert.match(markup, /name="detail_images"/);
  assert.match(markup, /이미지 상세페이지/);
  assert.match(markup, /HTML 상세페이지/);
  assert.match(markup, /name="detail_html_document"/);
  assert.match(markup, /상품 삭제/);
  assert.match(markup, /신청 버튼/);
  assert.match(markup, /광고 성과 측정/);
  assert.match(markup, /name="cta_color"/);
  assert.match(markup, /name="meta_pixel_id"/);
  assert.match(markup, /name="recruitment_start_at"/);
  assert.match(markup, /name="recruitment_end_at"/);
  assert.doesNotMatch(markup, /name="recruitment_(?:start|end)_at"[^>]*disabled/);
  const newProduct = html(ProductEditor, { data, pending: false, send, back() {} });
  assert.match(newProduct, /상품을 저장하면 기본 기수가 생성되고 입력한 모집 일정이 함께 적용됩니다/);
  assert.match(newProduct, /multiple=""/);
  assert.match(newProduct, /상세 이미지를 업로드하세요/);
  assert.match(read('app/ui/final/integration.css'), /\.detail-gallery-upload > \.upload-label \{ align-self: center;/);
  const htmlProduct = html(ProductEditor, { data, row: { ...course, metadata: { detail_html_document: '<h1>상세</h1>' } }, pending: false, send, back() {} });
  assert.match(htmlProduct, /accept="\.html,\.htm,text\/html"/);
  assert.match(htmlProduct, /HTML 파일이 등록되었습니다/);
  assert.doesNotMatch(markup, /상품 주소 \(slug\)|검색 결과에 표시할 설명|class="snippet"/);
  assert.doesNotMatch(markup, /200,000자|권장 제작 기준/);
  assert.doesNotMatch(markup, /상세 본문 · HTML|본문 미리보기|텍스트 상세 설명|무료 라이브 CTA·이미지 관리/);
  assert.match(markup, /id="product-tab-curriculum"/);
  assert.doesNotMatch(markup, /id="product-tab-(?:resources|missions)"/);
  assert.doesNotMatch(markup, /자료를 연결할 학습 만들기/);
  assert.match(markup, /editor-savebar/);
  const productEditorSource = read('app/ui/final/admin-editors.tsx');
  assert.match(productEditorSource, /현재 화면에서 계속 수정할 수 있습니다/);
  assert.match(productEditorSource, /setDirty\(false\);[\s\S]*if \(!row\?\.id\) back\(\)/);
  assert.doesNotMatch(productEditorSource, /setDirty\(false\);\s*back\(\)/);
  assert.match(platformSource, /loading && id && !edited/);
  assert.match(platformSource, /cachedAdminUser: User \| null/);
  assert.match(platformSource, /initialUser \|\| \(admin \? cachedAdminUser : null\)/);
  assert.match(platformSource, /if \(admin\) cachedAdminUser = result\.user/);
  assert.doesNotMatch(pageSource, /<Platform[^>]*\bkey=/);
  assert.match(pageSource, /<Platform path=\{path\} user=\{null\}\/>/);
  assert.match(read('design-reference/source/admin/src/experience.css'), /\.metric-value small\{display:inline-block;margin-left:var\(--space-1\)\}/);
  for (const field of platform.sections.find(row => row.key === 'products').fields.filter(field => !['slug', 'course_code', 'seo_title', 'seo_description', 'detail_html'].includes(field.key))) assert.ok(markup.includes(`name="${field.key}"`), field.key);
  const learningMarkup = html(LearningEditor, { data, row: lesson, pending: false, send, back() {} });
  assert.match(learningMarkup, /editor-/); assert.doesNotMatch(learningMarkup, /통과 기준|name="pass_percent"/);
  assert.match(platformSource, /AI 답변 생성/); assert.match(platformSource, /답변 등록/);
  assert.match(platformSource, /answer-draft/);
  const participantSource = read('app/ui/admin-workflows.tsx');
  assert.match(participantSource, /<AdminFilterBar className="admin-pilot-filter admin-pilot-member-filter"[\s\S]*?label="빠른 상태 필터"/);
  assert.match(participantSource, /<AdminDataTable label="회원별 미션 현황 표"[\s\S]*?검토 필요[\s\S]*?최근 활동/);
  assert.match(participantSource, /<AdminDrawer title=\{t\(selectedMember[\s\S]*?participant-drawer-missions/);
  assert.match(read('app/ui/final/integration.css'), /\.participant-table thead th \{ position: sticky/);
  assert.match(read('app/ui/final/integration.css'), /\.question-answer-editor/);
});
test('submission review keeps queue and inspector, escaping text and unsafe links', () => {
  const { SubmissionReview } = load('app/ui/final/submission-review.tsx');
  const markup = html(SubmissionReview, { data, send, pending: false });
  for (const className of ['review-shell', 'queue', 'review-main', 'answers', 'inspector']) assert.ok(markup.includes(`class="${className}"`));
  assert.match(markup, /&lt;script&gt;/); assert.doesNotMatch(markup, /href="javascript:/);
  assert.match(markup, /승인 후 다음/); assert.match(markup, /최대 50건/);
});

test('mission ownership controls and archive states remain explicit', () => {
  const { MissionTargetFields } = load('app/ui/final/mission-target-fields.tsx');
  const extra = { ...data, courses: [...data.courses, { id: 'other-course', title: '다른 상품' }], curriculum_weeks: [...data.curriculum_weeks, { id: 'other-week', course_id: 'other-course', week_number: 1 }], curriculum_lessons: [...data.curriculum_lessons, { id: 'other-lesson', week_id: 'other-week', title: '다른 상품 학습' }] };
  const target = html(MissionTargetFields, { data: extra, context: { courseId: 'course', weekId: 'week' } });
  assert.match(target, /첫 번째 학습/);
  assert.doesNotMatch(target, /다른 상품 학습/);
  const edit = html(MissionTargetFields, { data: extra, row: mission });
  assert.match(edit, /id="mission-course"[^>]*disabled/);
  const { AdminCatalog } = load('app/ui/final/admin-catalog.tsx');
  const props = { section: platform.sections.find(item => item.key === 'missions'), data: { ...data, curriculum_missions: [{ ...mission, is_published: false, archived_at: '2026-09-25' }] }, selection: [], setSelection() {}, edit() {}, archive() {}, pending: false, loading: false, pagination: null, setPage() {}, exportCsv() {}, send };
  const active = html(AdminCatalog, props);
  assert.match(active, /보관된 미션만 있습니다/);
  assert.doesNotMatch(active, /class="mission-row/);
  const archived = html(AdminCatalog, { ...props, missionScope: { courseId: '', weekId: '', state: 'archived' } });
  assert.match(archived, /비공개로 복구/);
  assert.doesNotMatch(archived, />미션 설정</);
});

test('reviewed submissions do not show unchecked temporary approval checks', () => {
  const { SubmissionReview } = load('app/ui/final/submission-review.tsx');
  const reviewed = { ...submission, status: 'approved', reviewed_at: '2026-09-25T00:00:00Z', reviewer_feedback: '기존 피드백 유지' };
  search = new URLSearchParams({ submission: reviewed.id });
  const markup = html(SubmissionReview, { data: { ...data, mission_submissions: [reviewed] }, pending: false, send });
  search = new URLSearchParams();
  assert.match(markup, /저장하지 않았던 항목은 기록 없음으로 구분/);
  assert.match(markup, /기존 피드백 유지/);
  assert.doesNotMatch(markup, /이번 검토 전 확인|필수 답변이 모두 작성됨/);
});
test('participant matrix uses latest attempts, required missions and enrollment boundaries', () => {
  const { participantMatrix } = load('lib/participant-matrix.ts');
  const missions = [{ id: 'm1', lesson_id: 'l1' }, { id: 'm2', lesson_id: 'l1' }];
  const result = participantMatrix([{ id: 'e1' }, { id: 'e2' }], [{ id: 'l1' }, { id: 'l2' }], missions, [
    { id: 's1', enrollment_id: 'e1', mission_id: 'm1', attempt_number: 1, status: 'approved' },
    { id: 's2', enrollment_id: 'e1', mission_id: 'm1', attempt_number: 2, status: 'changes_requested' },
    { id: 's3', enrollment_id: 'e1', mission_id: 'm2', attempt_number: 1, status: 'approved' },
  ]);
  assert.equal(result.e1[0].status, 'changes_requested'); assert.equal(result.e1[0].submissionId, 's2'); assert.equal(result.e1[0].approved, 1);
  assert.equal(result.e2[0].status, 'empty'); assert.equal(result.e1[1].status, 'none');
});

test('campaign class keeps published content and one responsive sticky CTA', () => {
  const { ProductDetail } = load('app/ui/final/public-views.tsx');
  const { defaultConfig } = load('lib/landing.ts');
  const course = { ...data.courses[0], list_price: 0 };
  const cfg = { ...defaultConfig(course.id), layout_ver: 1, revision: 1, kakao_url: 'https://open.kakao.com/o/testRoom', custom_sections: true, sections: [{ id: 'proof', title: '고객 이야기', body: '<script>unsafe()</script>', image: 'https://cdn.example/proof.webp' }], course_snapshot: { title: '발행한 제목', summary: '발행 당시 소개' } };
  const markup = html(ProductDetail, { course, data: { ...data, landing_configs: [cfg] } });
  assert.match(markup, /data-landing-cta="sticky_cta"/);
  assert.match(markup, /data-product-cta="sticky_cta"/);
  assert.doesNotMatch(markup, /data-landing-cta="(?:hero_cta|final_cta)"|data-section="(?:hero|final)"|무료 라이브에서 만나요/);
  assert.equal((markup.match(/href="https:\/\/open.kakao.com\/o\/testRoom"/g) || []).length, 1);
  assert.match(markup, /campaign-layout/); assert.match(markup, /aria-label="무료 클래스 신청"/);
  assert.match(read('lib/landing-browser.ts'), /'autoConfig', false/);
  assert.match(read('app\/ui\/landing\/free-class.tsx'), /ProductConversionClickTracker/);
  assert.match(read('app\/ui\/final\/product-detail-html.tsx'), /dispatchEvent\(new CustomEvent\(PRODUCT_CTA_EVENT/);
  assert.doesNotMatch(markup, /campaign-cta-copy|카카오 오픈채팅으로 이동하며 사이트 수강 내역에는 자동 반영되지 않습니다/);
  const landingCss = read('app/ui/landing/landing.css');
  assert.match(landingCss, /grid-template-columns:minmax\(0,860px\) 320px/);
  assert.match(landingCss, /\.campaign-sticky\{position:sticky/);
  assert.match(landingCss, /@media\(max-width:900px\)[^{]*\{[^}]*\.edu-front \.campaign-layout\{display:block/);
  assert.match(landingCss, /\.campaign-sticky\{position:fixed;inset:auto 0 0/);
  assert.match(read('app/ui/platform.tsx'), /free-class-detail-page/);
  assert.match(read('app/ui/final/frontend.css'), /@media\(max-width:680px\)\{\.edu-front\.free-class-detail-page>\.site-header\{display:none\}\}/);
  assert.match(markup, /발행한 제목/); assert.doesNotMatch(markup, /등록된 테스트 클래스/);
  assert.match(markup, /data-section="proof"/); assert.match(markup, /loading="lazy"/);
  assert.match(markup, /&lt;script&gt;/); assert.doesNotMatch(markup, /<script>|checkout/);
  assert.doesNotMatch(markup, /data-section="materials"|무료 라이브 참여 안내|참여 링크와 강의 관련 안내/);
  assert.doesNotMatch(html(ProductDetail, { course, data: { ...data, landing_configs: [{ ...cfg, enabled: false }] } }), /data-landing-cta/);
  const untracked = html(ProductDetail, { course, data: { ...data, enrollments: [], landing_configs: [{ ...cfg, enabled: false }] } });
  assert.equal((untracked.match(/href="https:\/\/open.kakao.com\/o\/testRoom"/g) || []).length, 1);
  assert.doesNotMatch(untracked, /href="\/(?:apply|signup)/);
  // No review CTA until a published review exists.
  const loginHrefs = [...untracked.matchAll(/href="(\/login[^\"]*)"/g)].map(match => match[1]);
  assert.deepEqual(loginHrefs, []);
  assert.doesNotMatch(untracked, /id="product-reviews"/);
  assert.match(untracked, /href="https:\/\/open.kakao.com\/o\/testRoom"[^>]*data-product-cta="sticky_cta"/);
  const missing = html(ProductDetail, { course, data: { ...data, enrollments: [], landing_configs: [{ ...cfg, kakao_url: '' }] } });
  assert.match(missing, /disabled="">참여 링크 준비 중/);
  assert.doesNotMatch(missing, /href="\/apply/);
  const metadataCta = html(ProductDetail, { course: { ...course, metadata: { cta_url: 'https://example.com/join' } }, data: { ...data, landing_configs: [{ ...cfg, kakao_url: '' }] } });
  assert.match(metadataCta, /data-landing-cta="sticky_cta"/); assert.match(metadataCta, /href="https:\/\/example.com\/join"/);
  const paid = html(ProductDetail, { course: { ...course, list_price: 10000 }, data: { ...data, landing_configs: [cfg] } });
  assert.doesNotMatch(paid, /href="https:\/\/open.kakao.com\/o\/testRoom"/);
});

test('paid product offers remain open with no published curriculum', () => {
  const { ProductDetail } = load('app/ui/final/public-views.tsx');
  for (const curriculum of [
    { curriculum_weeks: [], curriculum_lessons: [] },
    { curriculum_weeks: [{ ...data.curriculum_weeks[0], is_published: false }], curriculum_lessons: [{ ...lesson, is_published: false }] },
  ]) {
    const markup = html(ProductDetail, { course, data: { ...data, ...curriculum, enrollments: [], lesson_contents: [] } });
    assert.match(markup, /href="\/login\?next=%2Fcheckout/);
    assert.doesNotMatch(markup, /수강 신청을 준비하고 있습니다/);
    assert.doesNotMatch(markup, /등록된 학습 본문/);
  }
});

test('paid products hide mismatched free-class HTML and block checkout until ready', () => {
  const { ProductDetail } = load('app/ui/final/public-views.tsx');
  const mismatched = { ...course, duration_label: '', schedule_label: '', metadata: { detail_html_document: '<h1>무료 라이브 강의</h1><a href="https://open.kakao.com/o/room">무료강의 대기방 입장</a>' } };
  const markup = html(ProductDetail, { course: mismatched, data: { ...data, enrollments: [], curriculum_weeks: [], curriculum_lessons: [] } });
  assert.doesNotMatch(markup, /무료강의 대기방 입장/);
  assert.match(markup, /클래스 상세 안내를 준비하고 있습니다/);
  assert.doesNotMatch(markup, /무료 클래스 안내와 외부 참여 링크는 노출하지 않습니다/);
  assert.doesNotMatch(markup, /학습 기간 · 일정 안내 · 공개 커리큘럼/);
  assert.match(markup, /수강 신청을 준비하고 있습니다/);
  assert.match(markup, /<button type="button" class="btn primary full large disabled" disabled="">다음 모집 준비 중/);
  assert.doesNotMatch(markup, /<a[^>]+href="\/classes"[^>]*>다음 모집 준비 중/);
});

test('landing report separates repeated clicks, missing actuals, direct traffic and per-version reach', () => {
  const { LandingDashboard } = load('app/ui/landing/dashboard.tsx');
  const { defaultConfig } = load('lib/landing.ts');
  const dimension = { campaign: 'campaign', adset: 'set', creative: 'ad', traffic: 'direct', layout_ver: 1 };
  const report = { config: defaultConfig(course.id), groups: [{ ...dimension, sessions: 400, clicks: 100, converted: 80, alive: 2, bounced: 120, completed_no_click: 3, avg_depth: 1.5, top_exit: 'hero' }], sections: [{ ...dimension, section: 'hero', reached: 400, dwell_ms: 3000 }, { ...dimension, section: 'final', reached: 200, dwell_ms: 1000 }], snapshots: [{ layout_ver: 1, sections: ['hero', 'final'], created_at: '2026-09-14T00:00:00Z', note: '첫 발행' }], actuals: [{ day: '2026-09-14', joins: null, payments: null, live_peak: null, exits: null }], meta: [{ day: '2026-09-14', campaign: 'campaign', adset: 'set', creative: 'ad', impressions: 987654, link_clicks: 900, spend: 10000 }], daily: [], ctas: [], environment: [], options: [], last_event_at: null };
  const markup = html(LandingDashboard, { report, filtered: true, traffic: 'direct' });
  assert.match(markup, /20\.0%/); assert.match(markup, /50\.0%/);
  assert.match(markup, /클릭 100회/); assert.match(markup, /클릭 세션 80회/);
  assert.doesNotMatch(markup, /987,654|위너 후보<\/span>|링크클릭 대비 세션 갭이 기준/);
  assert.match(markup, /카카오 누적 입장<\/span><strong>—/);
});

test('rich lesson format is versioned, preserves legacy whitespace and normalizes empty content', () => {
  const body = load('lib/lesson-body.ts');
  const legacy = '첫 줄\n\n1. [링크](https://example.test/guide)\n2. 다음 줄';
  assert.equal(body.parseLessonDocument(legacy), null);
  const doc = body.lessonDocumentForEditor(legacy);
  assert.equal(doc.content.length, 4);
  assert.equal(doc.content[1].content.length, 0);
  assert.equal(doc.content[2].content[1].marks[0].attrs.href, 'https://example.test/guide');
  const saved = body.serializeLessonDocument(doc);
  assert.deepEqual(body.parseLessonDocument(saved), doc);
  assert.equal(body.serializeLessonDocument({ type: 'doc', content: [{type:'paragraph'}] }), '');
  assert.equal(body.lessonBodyHasText(saved), true);
  assert.equal(body.lessonBodyHasText(body.LESSON_BODY_PREFIX + JSON.stringify({type:'doc',content:[{type:'paragraph'}]})), false);
});

test('rich lesson renderer allows headings and safe marks but rejects scripts, arbitrary CSS and unsafe links', () => {
  const { LessonText } = load('app/ui/final/lesson-text.tsx');
  const { LESSON_BODY_PREFIX } = load('lib/lesson-body.ts');
  const text = LESSON_BODY_PREFIX + JSON.stringify({type:'doc',content:[
    {type:'heading',attrs:{level:2,onclick:'unsafe()'},content:[{type:'text',text:'큰 제목'}]},
    {type:'heading',attrs:{level:3},content:[{type:'text',text:'작은 제목'}]},
    {type:'paragraph',content:[{type:'text',text:'<script>evil()</script>',marks:[{type:'bold'},{type:'textStyle',attrs:{fontSize:'20px',color:'red',background:'url(evil)'}},{type:'link',attrs:{href:'javascript:alert(1)'}}]}]},
    {type:'paragraph',content:[{type:'text',text:'bad size',marks:[{type:'textStyle',attrs:{fontSize:'9999px'}}]}]},
    {type:'image',attrs:{src:'x',onerror:'bad()'}},
  ]});
  const markup = html(LessonText, {text});
  assert.match(markup, /<h2>큰 제목<\/h2>/); assert.match(markup, /<h3>작은 제목<\/h3>/);
  assert.match(markup, /font-size:20px/); assert.match(markup, /<strong>&lt;script&gt;/);
  assert.doesNotMatch(markup, /<script|<img|<a |onclick|onerror|9999px|color:red|url\(evil/);
});

test('lesson toggles round trip safely with H1, inline summary formatting and nested content', () => {
  const { LessonText } = load('app/ui/final/lesson-text.tsx');
  const body = load('lib/lesson-body.ts');
  const doc = { type: 'doc', content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: '학습 제목' }] },
    { type: 'details', attrs: { open: true, onclick: 'unsafe()' }, content: [
      { type: 'detailsSummary', content: [{ type: 'text', text: '자세한 ' }, { type: 'text', text: '안내', marks: [{ type: 'bold' }] }] },
      { type: 'detailsContent', content: [{ type: 'paragraph', content: [{ type: 'text', text: '<script>안전한 원문</script>' }] }] },
    ] },
  ] };
  const saved = body.serializeLessonDocument(doc), parsed = body.parseLessonDocument(saved);
  assert.equal(body.serializeLessonDocument(parsed), saved);
  assert.equal(parsed.content[0].attrs.level, 1);
  assert.equal(parsed.content[1].attrs, undefined);
  assert.equal(body.lessonBodyPlainText(saved), '학습 제목\n자세한 안내\n<script>안전한 원문</script>');
  const markup = html(LessonText, { text: saved });
  assert.match(markup, /<h1>학습 제목<\/h1>/);
  assert.match(markup, /<details><summary>자세한 <strong>안내<\/strong><\/summary>/);
  assert.match(markup, /&lt;script&gt;안전한 원문&lt;\/script&gt;/);
  assert.doesNotMatch(markup, /onclick| open=|<script>/);
  assert.equal(body.normalizeLessonDocument({ type: 'doc', content: [{ type: 'details', content: [{ type: 'paragraph' }] }] }), null);
});

test('positioning lesson images preserves rich list nodes, stable question IDs and private asset references', () => {
  const { positionLessonImage } = load('lib/lesson-image-position.ts');
  const body = load('lib/lesson-body.ts');
  const nodes = [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Heading' }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Keep list', marks: [{ type: 'bold' }] }] }] }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'After' }] },
  ];
  const blocks = [{ id: 'body', type: 'text', content: body.serializeLessonDocument({ type: 'doc', content: nodes }) }, { id: 'image', type: 'image', assetId: 'private-asset' }, { id: 'question', type: 'question', question: { label: 'Keep answer ID', kind: 'text' } }];
  const before = structuredClone(blocks);
  const result = positionLessonImage(blocks, blocks[1], { blockId: 'body', textBoundary: 2 }, 'after');
  assert.deepEqual(result.map(block => block.id), ['body', 'image', 'after', 'question']);
  assert.deepEqual(body.parseLessonDocument(result[0].content).content, nodes.slice(0, 2));
  assert.deepEqual(body.parseLessonDocument(result[2].content).content, nodes.slice(2));
  assert.deepEqual(result[1], blocks[1]); assert.deepEqual(result[3], blocks[2]); assert.deepEqual(blocks, before);
  assert.throws(() => positionLessonImage(blocks, blocks[1], { blockId: 'body', textBoundary: 9 }, 'after'));
  assert.throws(() => positionLessonImage(blocks, blocks[1], { blockId: 'missing' }, 'after'));
  assert.throws(() => positionLessonImage(blocks, blocks[1], { blockId: 'body', textBoundary: 1 }, 'question'));
  assert.equal(positionLessonImage(blocks, blocks[1], { blockId: 'image' }, 'after'), blocks);
  assert.deepEqual(positionLessonImage(blocks, blocks[1], { blockId: 'body', textBoundary: 0 }, 'after').map(block => block.id), ['image', 'body', 'question']);
  assert.deepEqual(positionLessonImage(blocks, blocks[1], { blockId: 'body', textBoundary: 3 }, 'after').map(block => block.id), ['body', 'image', 'question']);
});

test('colored lesson links honor the selected color for both explicit and automatic links', () => {
  const { LessonText } = load('app/ui/final/lesson-text.tsx');
  const { serializeLessonDocument } = load('lib/lesson-body.ts');
  const style = {type:'textStyle',attrs:{color:'#c51e2c',backgroundColor:'#fef08a'}};
  const text = serializeLessonDocument({type:'doc',content:[{type:'paragraph',content:[
    {type:'text',text:'참고 자료',marks:[{type:'link',attrs:{href:'https://example.test'}},style]},
    {type:'text',text:' https://example.test/guide',marks:[style]},
  ]}]});
  const markup = html(LessonText,{text});
  assert.equal((markup.match(/<a [^>]*style="color:#c51e2c"/g)||[]).length,2);
  assert.match(markup,/background-color:#fef08a/);
});
