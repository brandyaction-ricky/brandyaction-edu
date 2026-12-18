import type { AdminContentWidth } from '../components/admin-system';
import {
  Bell,
  CalendarDays,
  Compass,
  Gift,
  ClipboardList,
  MonitorPlay,
  ChartNoAxesCombined,
  ChartLine,
  ClipboardCheck,
  ContactRound,
  Database,
  Film,
  FileCheck2,
  GraduationCap,
  LayoutGrid,
  Link2,
  ListOrdered,
  MessageCircleQuestion,
  MessagesSquare,
  Newspaper,
  Package,
  PanelsTopLeft,
  Quote,
  ReceiptText,
  SearchCheck,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Tags,
  Target,
  TicketPercent,
  UserRoundCheck,
  Workflow,
  type LucideIcon,
} from 'lucide-react';

export type AdminNavigationItem = {
  key: string;
  title: string;
};

const adminNavigationIcons: Record<string, LucideIcon> = {
  'campus-enter': Compass,
  'campus-events': Gift,
  'campus-webinars': MonitorPlay,
  'next-cohort': Bell,
  'live-feedback': ClipboardList,
  'purchase-onboarding': MessagesSquare,
  'learning-care': ChartNoAxesCombined,
  products: Package,
  cohorts: CalendarDays,
  learning: GraduationCap,
  weeks: ListOrdered,
  contents: Film,
  missions: ClipboardCheck,
  members: UserRoundCheck,
  reviews: FileCheck2,
  questions: MessageCircleQuestion,
  customers: ContactRound,
  conversion: Target,
  tags: Tags,
  coupons: TicketPercent,
  'product-reviews': Star,
  banners: PanelsTopLeft,
  articles: Newspaper,
  testimonials: Quote,
  orders: ReceiptText,
  landing: ChartLine,
  links: Link2,
  analytics: ChartNoAxesCombined,
  metrics: Database,
  campaigns: Send,
  templates: MessagesSquare,
  automations: Workflow,
  seo: SearchCheck,
  settings: SlidersHorizontal,
  staff: ShieldCheck,
};

export function adminNavigationIcon(key: string): LucideIcon {
  return adminNavigationIcons[key] || LayoutGrid;
}

export const adminNavigationGroups = [
  ['수강생 지원', ['questions', 'learning-care', 'customers', 'reviews', 'members', 'live-feedback']],
  ['주문과 혜택', ['orders', 'coupons', 'purchase-onboarding']],
  ['클래스 관리', ['learning', 'cohorts', 'products', 'contents', 'missions']],
  ['캠퍼스와 진단', ['campus-enter', 'campus-webinars', 'campus-events', 'diagnosis-management', 'diagnosis']],
  ['홈페이지와 후기', ['banners', 'articles', 'testimonials', 'product-reviews']],
  ['모집과 성과', ['conversion', 'landing', 'links', 'analytics', 'next-cohort']],
  ['메시지 발송', ['campaigns', 'templates', 'automations', 'tags']],
  ['사이트 설정', ['seo', 'settings', 'staff']],
] as const;

export const adminNavigationTitles: Record<string, string> = {
  'diagnosis-management': 'N6 진단 관리',
  diagnosis: 'N6 진단 받기',
  'campus-enter': '캠퍼스 입장',
  'campus-webinars': '웨비나·캠퍼스 관리',
  'campus-events': '당첨자 이벤트 존',
  'next-cohort': '다음 기수 알림 신청',
  'live-feedback': '피드백 라이브 신청 내역',
  'purchase-onboarding': '상품별 결제 안내',
  'learning-care': '수강생 현황',
  products: '상품·판매 설정',
  conversion: '모집·문의 검토',
  landing: '광고·웨비나 성과',
  links: '단축 링크',
  analytics: '전체 유입 성과',
  campaigns: '캠페인 발송',
  templates: '메시지 템플릿',
  automations: '자동 메시지',
  seo: '검색 노출 설정',
  settings: '사이트 운영 설정',
  learning: '커리큘럼 편집',
  weeks: '주차 구성',
  contents: '영상·자료 관리',
  members: '회원별 미션',
  tags: '고객 태그 관리',
  'product-reviews': '상품 후기 관리',
  banners: '메인 배너 관리',
  articles: '아티클 관리',
  testimonials: '고객 후기 관리',
};

// Operators often remember the task rather than the name of the menu.
export const adminNavigationSearchTerms: Record<string, string> = {
  'learning-care': '진도 진행률 학습 독려 알림 푸시',
  learning: '수업 편집 이미지 본문 자동저장 필독글 주말 부록 목차 순서 강의 공지',
  'campus-enter': '공부방 AI 사무실 문샷',
  'campus-webinars': '입장 링크 자료실',
  'campus-events': '전용 자료 초대 링크 중복 쿠폰',
  'next-cohort': '모집 대기 신청자 명단 CSV',
  'live-feedback': '신청서 접수 신청자',
  'purchase-onboarding': '구매자 안내 수강 시작 결제 후 안내 설정',
  staff: '직원 관리자 권한',
  settings: '운영 문의처 카카오 방문 기록 트래킹',
  landing: '광고비 무료 강의 통계',
  members: '미션 진행 상황',
  contents: '동영상 첨부 파일 다운로드',
  products: '상품 가격 판매 모집',
  cohorts: '기수 회차 일정',
  customers: '회원 수강생 연락처 수강권',
  questions: '문의 질문 답변 상담',
  reviews: '제출물 검토 승인 피드백',
  orders: '결제 주문 환불 매출 수강 취소 영수증',
  campaigns: '문자 알림톡 발송 예약',
  templates: '문자 알림톡 문구 양식 템플릿',
  automations: '자동 안내 메시지 발송',
  seo: '검색 공유 제목 설명 인증 검색코드 SEO',
  links: '단축 링크 짧은 주소 줄이기 UTM 고정 링크 카톡방 무료 자료 클릭',
};

const adminGroupEyebrows: Record<string, string> = {
  '클래스 관리': 'CLASS MANAGEMENT',
  '수강생 지원': 'LEARNER SUPPORT',
  '주문과 혜택': 'ORDERS',
  '캠퍼스와 진단': 'CAMPUS',
  '홈페이지와 후기': 'CONTENT',
  '모집과 성과': 'MARKETING',
  '메시지 발송': 'MESSAGES',
  '사이트 설정': 'SETTINGS',
  '고객 관리': 'CUSTOMER MANAGEMENT',
  '콘텐츠 관리': 'CONTENT MANAGEMENT',
  '매출 관리': 'ORDER & REVENUE',
  '주문·매출': 'ORDER & REVENUE',
  '마케팅 관리': 'MARKETING & CONVERSION',
  '마케팅·전환': 'MARKETING & CONVERSION',
};

export function adminSectionEyebrow(group: string, key?: string) {
  if (key === 'staff') return 'ACCESS MANAGEMENT';
  return adminGroupEyebrows[group] || 'OPERATIONS';
}

export const adminSectionDescriptions: Record<string, string> = {
  products: '상품 소개·가격·모집 일정과 판매 상태를 설정합니다.',
  learning: '상품별 주차와 수업을 고르고 문서에 바로 작성합니다.',
  cohorts: '상품의 판매 정보와 실제 교육 일정·정원을 구분해 운영합니다.',
  weeks: '상품별 주차 순서·학습 목표·공개 상태를 관리합니다.',
  contents: '차시별 영상·자료·본문·외부 학습 링크를 관리합니다.',
  missions: '주차별 미션을 구성하고, 학습 자료와 제출 방식을 연결합니다.',
  members: '회원의 진행 상태와 승인 현황을 확인하세요.',
  reviews: '목록을 이동하며 제출 내용을 확인하고 피드백을 남기세요.',
  questions: '학습 중 막힌 지점을 확인하고 답변으로 연결합니다.',
  customers: '회원의 수강·구매 이력과 태그를 함께 관리합니다.',
  conversion: '문의에 필요한 설명을 검토하고 운영자의 결정을 기록합니다.',
  tags: '고객의 수강·구매 행동과 운영 기준으로 태그를 관리합니다.',
  coupons: '할인 금액·기간·수량과 적용 조건을 관리합니다.',
  'product-reviews': '수강 후기를 검토하고 공개 여부와 대표 노출을 관리합니다.',
  banners: '프론트 메인 배너의 문구·이미지·CTA·슬라이드 순서와 노출 기간을 관리합니다.',
  articles: '글·영상 콘텐츠의 편집과 공개 상태를 관리합니다.',
  testimonials: '홈페이지에 노출할 고객 사례와 영상을 관리합니다.',
  orders: '주문·결제·환불 상태와 수강 권한을 함께 확인합니다.',
  landing: '광고 성과를 확인하고, 실측 기록과 캠페인 설정을 관리합니다.',
  links: '긴 주소를 짧게 줄여 공유하고, 도착지와 클릭 수를 관리합니다.',
  analytics: '전체 사이트의 유입 경로와 고객 행동 성과를 확인합니다.',
  metrics: '광고·라이브·결제 실측 데이터를 날짜별로 기록하고 관리합니다.',
  seo: '검색 노출 정보와 측정·인증 코드를 안전하게 관리합니다.',
  settings: '교육 운영 규칙과 광고 측정 설정을 구분해 관리합니다.',
  campaigns: '모집 대상과 발송 결과를 확인하고 캠페인을 운영합니다.',
  templates: '반복 안내에 사용할 승인된 메시지 문구를 관리합니다.',
  automations: '조건별 자동 안내의 사용 상태와 실행 결과를 관리합니다.',
  staff: '운영 스태프별 접근 범위를 확인하고 관리합니다.',
};

export function normalizeAdminSectionKey(current: string) {
  if (current === 'product-editor') return 'products';
  if (['learning-editor', 'learning'].includes(current)) return 'learning';
  if (current === 'weeks') return 'products';
  return current;
}

export function adminContentWidth(section: string): AdminContentWidth {
  if (['learning-care', 'diagnosis-management', 'learning', 'learning-editor', 'landing', 'analytics', 'orders', 'customers', 'conversion', 'members', 'reviews'].includes(section)) return 'wide';
  if (['seo', 'settings', 'staff'].includes(section)) return 'narrow';
  return 'standard';
}

export function adminSectionTitle(current: string, items: AdminNavigationItem[]) {
  if (current === 'product-editor') return '상품 등록·수정';
  if (current === 'learning-editor') return '학습 콘텐츠 편집';
  const selected = normalizeAdminSectionKey(current);
  return adminNavigationTitles[selected] || items.find(item => item.key === selected)?.title || '운영 홈';
}

// Compatibility names for existing admin screens while imports move to the feature API.
export const finalAdminGroups = adminNavigationGroups;
export const finalAdminTitles = adminNavigationTitles;
export const sectionDescription = adminSectionDescriptions;
