import { ReplayLibrary } from '../../../app/live-feedback/replays/library';
import { FeedbackView } from '../../../app/live-feedback/feedback-view';
import { FeedbackInbox } from '../../../app/admin/live-feedback/feedback-inbox';
import { MemberViews } from '../../../app/ui/final/member-views';

export function LiveFixture() {
  const params = new URLSearchParams(location.search);
  if (params.has('replays')) return <ReplayLibrary />;
  if (params.has('admin')) {
    const entries = [
      ['김하린', '영상 조회수는 늘었는데 상담 신청은 거의 없어요. 영상 마지막에 상담을 안내하고 있는데, 소개 문구와 링크 위치를 어떻게 바꾸면 좋을까요?', '14:28'],
      ['이도윤', '홈페이지에 방문한 고객이 첫 화면에서 바로 나가요. 어떤 정보를 먼저 보여줘야 할까요?', '13:05'],
      ['박서윤', '비슷한 상품이 많을 때 우리 브랜드의 차별점을 어떻게 설명하면 좋을까요?', '12:40'],
      ['정지호', '무료 자료를 받은 분들이 강의를 신청하도록 자연스럽게 안내하고 싶어요.', '11:17'],
      ['한유진', '광고비는 그대로인데 문의가 줄었어요. 어떤 지표부터 살펴보면 좋을까요?', '09:30'],
    ].map(([name, question, time], i) => ({
      completed_at: i % 2 ? '2026-12-15T16:00:00Z' : null,
      request_id: 'sample-' + i, created_at: '2026-12-14T' + time + ':00+09:00',
      audience: i % 2 ? 'graduate' as const : 'student' as const,
      profiles: { full_name: name, email: i ? 'member' + i + '@example.test' : 'harin@example.test', contact_email: null },
      user_id: 'member-' + i, funnel_status: '광고 → 상담 → 방문', funnel_metrics: '광고 클릭 100 → 상담 20 → 방문 5',
      creative_urls: i ? [] : ['https://drive.google.com/file/d/one/view', 'https://drive.google.com/drive/folders/two'],
      product_package: i === 3 ? '없음' : i ? '' : 'https://drive.google.com/file/d/menu/view',
      landing_url: i > 1 ? '' : 'https://example.test/' + i,
      question: params.has('long') ? 'x'.repeat(1500) : i === 2 || i === 4 ? '' : question,
      consent_version: i === 0 || i === 3 ? '2026-12-18' : '2026-12-15',
      show_profile: i === 0, show_channel: i === 1 || i === 3, show_face: false, show_metrics: false,
      show_brand: i === 0, allow_clips: i !== 2,
    }));
    const all = params.has('empty') ? [] : entries;
    const done = all.filter(entry => entry.completed_at).length;
    return <FeedbackInbox entries={params.has('error') ? null : all} page={1} status="all" people={all.length}
      counts={{ all: all.length, pending: all.length - done, done }} />;
  }
  if (params.has('preview')) return <FeedbackView access="preview" />;
  if (params.has('member')) {
    const type = params.get('member');
    const role = type === 'admin' || type === 'staff' ? type : 'student';
    const user = { id: 'member', full_name: '검수 수강생', role, email: 'test@example.test', phone: null };
    const cohortId = params.has('industry') ? '22222222-2222-4222-8222-222222222222' : 'cohort';
    const data = {
      courses: [{ id: 'course', title: params.has('industry') ? 'AI 문샷 챌린지' : '검수 과정', list_price: 1000, category: params.get('member') === 'free' ? 'free' : 'paid_class' }],
      cohorts: [{ id: cohortId, course_id: 'course', name: params.has('industry') ? '6기' : '', status: type === 'graduate' || type === 'expired' ? 'completed' : 'active' }],
      enrollments: role !== 'student' ? [] : [{ id: 'enrollment', user_id: user.id, course_id: 'course', cohort_id: cohortId, status: type === 'expired' ? 'expired' : 'active' }],
    };
    return <div className="edu-front"><MemberViews user={user} section={params.get('section') || 'dashboard'}
      data={data} pending={false} send={async () => ({})} logout={async () => {}} /></div>;
  }
  return <FeedbackView access={params.has('guest') ? 'guest' : params.has('denied') ? 'denied' : 'student'} />;
}
