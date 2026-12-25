import { Classroom } from '../../../app/ui/final/classroom';
import { MemberViews } from '../../../app/ui/final/member-views';
import type { Row } from '../../../lib/platform';
import type { LessonGate } from '../../../lib/learning-overview';
import { withExistingCohortVisibility } from './cohort-visibility';
import { EncouragementEditor } from '../../../app/ui/final/member-encouragement';
import { QuestionAnswerHistory } from '../../../app/ui/final/question-thread';
import theme from '../../../app/ui/final/member-theme.module.css';

export function LearningOverviewFixture() {
  const params = new URLSearchParams(location.search), scenario = params.get('scenario');
  const enrollment: Row = { id: 'sample-enrollment', user_id: 'sample-user', course_id: 'sample-course', cohort_id: 'sample-cohort', status: 'active' };
  const gates: LessonGate[] = ['daily', 'learning'].flatMap(track => Array.from({ length: 30 }, (_, index) => ({
    lessonId: `${track}-${index + 1}`, track: track as 'daily' | 'learning', dayNumber: index + 1,
    isUnlocked: scenario === 'complete' || (scenario !== 'locked' && index < (track === 'daily' ? 5 : 2)),
    automaticApproval: false, reason: track === 'daily' ? '운영자가 다음 주차를 열면 시작할 수 있습니다.' : '이전 학습을 완료해 주세요.',
  })));
  gates.push({ lessonId: 'intro', track: null, dayNumber: null, isUnlocked: true, automaticApproval: false, reason: '' }, { lessonId: 'ongoing', track: null, dayNumber: null, ongoing: true, isUnlocked: true, automaticApproval: false, reason: '' });
  if (scenario === 'single') gates.splice(0, gates.length, { lessonId: 'intro', track: null, dayNumber: null, isUnlocked: true, automaticApproval: false, reason: '' });
  const progress = gates.filter(gate => gate.ongoing || (gate.track && (scenario === 'complete' || (scenario !== 'locked' && Number(gate.dayNumber) <= (gate.track === 'daily' ? 5 : 1))))).map(gate => ({ id: 'p-' + gate.lessonId, enrollment_id: enrollment.id, lesson_id: gate.lessonId, completed_at: '2026-01-01' }));
  const data: Record<string, Row[]> = {
    enrollments: [enrollment], courses: [{ id: 'sample-course', title: '합성 문샷 과정', category: 'paid_class' }], cohorts: [{ id: 'sample-cohort', name: '합성 기수' }],
    curriculum_weeks: [{ id: 'sample-week', course_id: enrollment.course_id, week_number: 0, is_published: true }],
    curriculum_lessons: gates.map(gate => ({ id: gate.lessonId, week_id: 'sample-week', day_number: gate.track === 'learning' ? Number(gate.dayNumber) + 30 : gate.dayNumber || 0, title: gate.track ? `${gate.track === 'daily' ? '데일리' : '학습'} ${gate.dayNumber}일차` : gate.ongoing ? '매주 실천 기록' : '온보딩 안내', is_published: true })),
    lesson_progress: progress,
    learning_overviews: scenario === 'missing' ? [] : [{ id: enrollment.id, status: scenario === 'error' ? 'error' : 'ready', lessons: gates }],
  };
  const alumniLessonRoute = location.pathname.startsWith('/learn/alumni-sample');
  if (scenario === 'alumni' || alumniLessonRoute) {
    enrollment.id = 'alumni-sample';
    data.courses[0].title = 'AI 문샷 챌린지';
    Object.assign(data.cohorts[0], { name: '4기', status: 'completed' });
    Object.assign(data.curriculum_weeks[0], { week_number: 5, title: '마케팅 운영' });
    data.curriculum_lessons = [
      { id: 'reading-21', title: '첫 광고 집행하기', day_number: 1, curriculum_day_number: 21 },
      { id: 'reading-23', title: '고객 관리 담당자 채용하기', day_number: 3, curriculum_day_number: 23 },
    ].map(row => ({ ...row, week_id: 'sample-week', is_published: !(params.has('hidden') && row.id === 'reading-23') }));
    if (params.has('progress32')) {
      for (let i = 3; i <= 32; i++) data.curriculum_lessons.push({ id: 'extra-' + i, week_id: 'sample-week', title: '복습 수업 ' + i, is_published: true, day_number: i+1 });
    }
    if (params.has('unavailable')) data.alumni_progress_unavailable = [{ id: enrollment.id }];
    // Simulate the next route's fresh member snapshot after a confirmed save.
    if (alumniLessonRoute && location.pathname.endsWith('/reading-23') && params.has('saved')) {
      data.alumni_practice_lessons = [{ id: 'reading-21', enrollment_id: enrollment.id }];
    }
    if (params.has('recorded')) {
      data.alumni_practice_lessons = ['reading-21', 'reading-21', 'hidden'].map(id => ({ id, enrollment_id: enrollment.id }));
      data.alumni_practice_lessons.push({ id: 'reading-23', enrollment_id: 'other' });
      data.lesson_progress = [{ id: 'finished', lesson_id: 'reading-21', enrollment_id: enrollment.id, completed_at: '2026-01-01' }];
    }
    if (alumniLessonRoute) return <main className="edu-front"><Classroom path={location.pathname.split('/').filter(Boolean)} data={withExistingCohortVisibility(data)} loading={false} pending={false} send={async () => ({})} missionId={null} blockLearningEnabled/></main>;
  }
  if (params.has('orderDays')) data.orders = [
    { id: 'before', order_number: 'DAY-ONE', created_at: '2026-12-24T14:59:59Z' },
    { id: 'after', order_number: 'DAY-TWO', created_at: '2026-12-24T15:00:00Z' },
  ];
  if (params.has('couponStates')) data.customer_coupons = [
    { id: 'available', status: 'available', coupon: { name: '기한 미정 쿠폰', discount_type: 'percentage', discount_value: 10, code: 'SAMPLE' } },
    { id: 'used', status: 'used', coupon: { name: '사용한 쿠폰', discount_type: 'percentage', discount_value: 100, code: 'USED' } },
    { id: 'revoked', status: 'revoked', coupon: { name: '회수된 쿠폰', discount_type: 'percentage', discount_value: 10, code: 'REVOKED' } },
  ];
  if (scenario === 'empty') {
    data.curriculum_weeks = [];
    data.curriculum_lessons = [];
    data.learning_overviews = [{ id: enrollment.id, status: 'ready', lessons: [] }];
  }
  if (scenario === 'single') data.courses[0].has_resources = true;
  if (scenario === 'multiple') {
    data.courses[0].thumbnail_url = '/brandy-action-logo.png';
    data.enrollments.push({ ...enrollment, id: 'second', course_id: 'second-course', cohort_id: 'second-cohort' }, { ...enrollment, id: 'expired', status: 'revoked' });
    data.courses.push({ id: 'second-course', title: '독립된 다른 과정' });
    data.cohorts.push({ id: 'second-cohort', course_id: 'second-course', name: '별도 기수' });
    data.curriculum_weeks.push({ id: 'second-week', course_id: 'second-course', week_number: 1, is_published: true });
    data.curriculum_lessons.push({ id: 'second-lesson', week_id: 'second-week', day_number: 1, title: '두 번째 과정 시작', is_published: true });
    data.learning_overviews.push({ id: 'second', status: 'ready', lessons: [{ ...gates[0], lessonId: 'second-lesson' }] });
  }
  return <main className="edu-front"><MemberViews section={params.get('view') || 'dashboard'} data={withExistingCohortVisibility(data)} user={{ id: 'sample-user', full_name: '학습 QA 회원', email: 'learner@example.test', role: params.get('role') === 'admin' ? 'admin' : params.get('role') === 'staff' ? 'staff' : 'member', phone: null }} pending={false} send={async () => ({})} logout={async () => {}} blockLearningEnabled={scenario !== 'legacy'}/>{params.has('comments') && <div className={theme.workspace}><div className="wrap account-main"><EncouragementEditor/><QuestionAnswerHistory questionId="22222222-2222-4222-8222-222222222222" fallback="합성 답변"/></div></div>}</main>;
}
