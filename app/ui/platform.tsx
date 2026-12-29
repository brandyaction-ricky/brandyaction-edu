"use client";
import { MOONSHOT_SUPPORT_URL } from '@/lib/purchase-onboarding';
import { rememberAccountHint } from '@/lib/recent-account-hint';
import { readJson } from '@/lib/read-json';
import { memberDirectoryScope } from '@/lib/member-directory';
import { MobileRefresh } from './final/mobile-refresh';
import { articleDiscoveryVisible, contentVisibility } from '@/lib/content-visibility';
import { NextClassBanner } from './final/next-class-banner';
import { learningOverview } from '@/lib/learning-overview';
import { curriculumDay } from '@/lib/curriculum-days';
import { useLessonProgression } from './final/use-lesson-progression';
import { MemberErasureQueue } from './final/member-erasure-queue';
import { TipsErasureMonitorNotice } from './final/tips-erasure-monitor-notice';
import { TipsSourceNotice } from './final/tips-source-notice';
import { QuestionImage } from './final/question-image';
import { QuestionThreadDialog } from './final/question-thread';
import { LearningNoticeBar } from './final/learning-notice';
import { disableDevicePush, synchronizePushAccount } from "@/lib/web-push-client";
import { campusLoginReturn, campusReturnCookie } from '@/lib/oauth-callback';
import { defaultPolicies } from "@/lib/legal-policies";
import { createMutationGate } from "@/lib/mutation-gate";
import { sectionScopes } from "@/lib/operator-scopes";
import { emptyOrderListScope, type OrderListScope } from "@/lib/admin-order-list";
import {
  labels,
  object,
  safeNext,
  safeUrl,
  sections,
  text as t,
  type Field,
  type Row,
  type Section,
  type User,
} from "@/lib/platform";
import { isRecruiting, localDateTime, recordId, hasLearningAccess } from "@/lib/platform-rules";
import { catalogTypes, courseAvailability, sortedCatalog } from '@/lib/course-catalog';
import { useCatalogClock, useCatalogLocation } from './final/use-course-catalog';
import { PublicMobileMenu } from './final/public-mobile-menu';
import catalogStyles from './final/course-catalog.module.css';
import './final/public-header.css';
import { listedProducts } from "@/lib/product-visibility";
import { publicReadParams } from "@/lib/public-platform-plan";
import { archiveValues } from "@/lib/qa-rules";
import { couponKstUtc } from "@/lib/coupon-rules";
import { CouponFields } from "./final/coupon-fields";
import { createClient } from "@/lib/supabase/client";
import { getSupabasePublicConfig } from "@/lib/supabase/config";
import { ArrowRight, CalendarDays, CreditCard, LayoutDashboard, LogOut, Menu, Plus, Search, Ticket, UserRound, X } from "lucide-react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useMemo,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ComponentProps,
  type ReactNode,
} from "react";
import { standaloneAdmin } from '@/lib/admin-workflow-sections';
import { BlocksField, UploadField } from "./editor-fields";
import { clearAdminCare, prefetchAdminCare } from '@/lib/learning-care-client';
import type { MissionScope } from "./final/admin-catalog";
import { MissionTargetFields, type MissionContext } from "./final/mission-target-fields";
import { useAdminDialog, useRouteDialog, useUnsavedWarning } from "@/features/admin-ui";
import { ArticleBannerEditor } from "./final/article-banner-editor";
import { ArticleCategoryManager } from "./final/article-category-manager";
import {
  AdminHeading,
  AdminShell,
  Overview,
  finalAdminTitles,
  sectionDescription,
} from "./final/admin-shell";
import { enrollmentLessons } from "./final/enrollment-lessons";
import { FloatingLearningQuestion } from './final/floating-learning-question';
import { MentorReplyBell } from './final/mentor-reply-bell';
import { MemberVisitRecorder } from "./final/member-visit-recorder";
import {
  ArticleCard,
  Brand,
  CourseCard,
  Empty,
  Heading,
  courseType,
} from "./final/primitives";
import { StoryCarousel } from "./final/story-carousel";
import {
  ArticlesView,
  AuthView,
  ProductDetail,
  StoriesView,
} from "./final/public-views";
import { OrderResult } from "./order-result";
import { SiteFooter } from "./final/site-footer";
import { PrivacyPolicy } from "./privacy-policy";
import { HomeHero } from "./final/home-hero";
import { MarketingWorkspaceNav } from "./marketing-workspace-nav";
import {
  AdminButton,
  AdminEmptyState,
  AdminIconButton,
  AdminInlineError,
  AdminLinkButton,
  AdminLoadingState,
  AdminStatusBadge,
  AdminQuickFilter,
  AdminToast,
  adminSectionEyebrow,
} from "@/features/admin-ui";
// Keep authoring code out of the initial bundle for unrelated admin menus.
const editorLoading = () => <AdminLoadingState title="편집기를 준비하고 있습니다." />;
const StaffCurriculumReview = dynamic(() => import('./final/staff-curriculum-review').then(m => m.StaffCurriculumReview), { loading: () => <p role="status">검수할 수업을 열고 있어요.</p> });
const MemberViews = dynamic(() => import('./final/member-views').then(m => m.MemberViews), { loading: () => <p role="status">내 학습 정보를 열고 있어요.</p> });
const ConversionReview = dynamic(() => import('./conversion-review').then(m => m.ConversionReview), { loading: () => <AdminLoadingState /> });
const AdminCatalog = dynamic(() => import('./final/admin-catalog').then(module => module.AdminCatalog), { loading: () => <AdminLoadingState /> });
const CustomerWorkspace = dynamic(() => import('./final/customer-workspace').then(module => module.CustomerWorkspace), { loading: () => <AdminLoadingState /> });
const Checkout = dynamic(() => import('./final/checkout').then(module => module.Checkout), { loading: () => <p role="status">결제 정보를 준비하고 있습니다.</p> });
const CampusEntryBar = dynamic(() => import('@/features/campus/ui/entry-bar').then(module => module.CampusEntryBar));
const Classroom = dynamic(() => import('./final/classroom').then(module => module.Classroom), { loading: () => <p role="status">수업을 준비하고 있습니다.</p> });
const ProductEditor = dynamic(() => import('./final/admin-editors').then(module => module.ProductEditor), { loading: editorLoading });
const CurriculumEditor = dynamic(() => import('./final/curriculum-editor').then(module => module.CurriculumEditor), { loading: editorLoading });
const LearningEditor = dynamic(() => import('./final/learning-editor').then(module => module.LearningEditor), { loading: editorLoading });
const AdminWorkflows = dynamic(() => import('./admin-workflows').then(module => module.AdminWorkflows), { loading: () => <AdminLoadingState /> });
const AdminLearningCare = dynamic(() => import('./final/learning-care').then(module => module.AdminLearningCare), { loading: () => <AdminLoadingState /> });
type Data = Record<string, Row[]>;
type AdminRead = {
  ok: boolean;
  status: number;
  result: Record<string, unknown>;
  serverTiming: string | null;
};
const adminNavigationReads = new Map<
  string,
  { expiresAt: number; promise: Promise<AdminRead> }
>();

function readAdminSection(
  userId: string,
  section: string,
  page: number,
  record = "",
  forceNetwork = false,
  scopeQuery = "",
) {
  const key = `${userId}:${section}:${page}:${record}:${scopeQuery}`;
  // Start the independently authorized dashboard read alongside the menu read,
  // including hover/focus prefetch, instead of waiting for the shell to mount.
  if (section === 'learning-care' && userId !== 'anonymous') {
    if (forceNetwork) clearAdminCare();
    prefetchAdminCare(userId);
  }
  const cached = adminNavigationReads.get(key);
  if (!forceNetwork && cached && (!cached.expiresAt || cached.expiresAt > Date.now()))
    return cached.promise;
  if (cached) adminNavigationReads.delete(key);

  const query = new URLSearchParams({
    admin: "1",
    section,
    page: String(page),
  });
  if (record) query.set("record", record);
  new URLSearchParams(scopeQuery).forEach((value, key) => query.set(key, value));
  const entry = {
    expiresAt: 0,
    promise: fetch(`/api/platform?${query}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    }).then(
      async (response): Promise<AdminRead> => ({
        ok: response.ok,
        status: response.status,
        result: await response.json(),
        serverTiming: response.headers.get("Server-Timing"),
      }),
    ),
  };
  adminNavigationReads.set(key, entry);
  void entry.promise.then(
    (read) => {
      if (adminNavigationReads.get(key) !== entry) return;
      if (!read.ok || (read.result.user as User | null)?.id !== userId) {
        adminNavigationReads.delete(key);
        return;
      }
      entry.expiresAt = Date.now() + 5000;
    },
    () => {
      if (adminNavigationReads.get(key) === entry)
        adminNavigationReads.delete(key);
    },
  );
  while (adminNavigationReads.size > 20) {
    const oldestKey = adminNavigationReads.keys().next().value;
    if (oldestKey) adminNavigationReads.delete(oldestKey);
    else break;
  }
  return entry.promise;
}

// Preserve only the last server-verified operator identity during client-side
// admin navigation. Every read and write is still authorized by the server.
let cachedAdminUser: User | null = null;
const nav = [
  ["/classes?type=free", "무료 클래스"],
  ["/classes", "전체 클래스"],
  ["/stories", "고객 이야기"],
  ["/articles", "아티클"],
];
export function Platform({
  path,
  user: initialUser,
  adminContent,
  classroomCampus,
  preview,
}: {
  path: string[];
  user: User | null;
  adminContent?: ReactNode;
  classroomCampus?: { returnTo?: string; fromLesson?: string };
  // Server-read name and summary of a public class/article, shown (and crawled) while the page loads.
  preview?: { title: string; summary: string };
}) {
  const router = useRouter();
  const admin = path[0] === "admin";
  const account = path[0] === "my";
  const learning = path[0] === "learn";
  useEffect(() => {
    // Load only the route's UI in parallel with its own authorized data read.
    if (account) void import('./final/member-views').catch(() => {});
    if (learning) void import('./final/classroom').catch(() => {});
  }, [account, learning]);
  const [support, setSupport] = useState({ email: "", url: "" });
  const [loadedData, setData] = useState<Data>({});
  const [user, setUser] = useState(() =>
    initialUser || (admin ? cachedAdminUser : null),
  );
  useEffect(() => {
    if (!admin && user?.email) rememberAccountHint(user.email);
  }, [admin, user?.email]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [accessDenied, setAccessDenied] = useState(false);
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const memberTrigger = useRef<HTMLButtonElement>(null);
  const memberMenu = useRef<HTMLElement>(null);
  const catalogSearch = useRef<HTMLInputElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [articleFilter, setArticleFilter] = useState("전체");
  const [publicSearch, setPublicSearch] = useState("");
  const [publicPage, setPublicPage] = useState(1);
  const [adminPaging, setAdminPaging] = useState({ section: "", page: 1 });
  const searchParams = useSearchParams();
  const linkedOrder = path[0] === "admin" && path[1] === "orders" ? searchParams.get("order")?.toLowerCase() : "";
  const [orderFilters, setOrderScope] = useState<OrderListScope>(emptyOrderListScope);
  const orderScope = useMemo(() => linkedOrder ? { ...emptyOrderListScope, order: linkedOrder } : orderFilters, [linkedOrder, orderFilters]);
  const changeOrderScope = useCallback((scope: OrderListScope) => {
    const filters = { ...scope };
    delete filters.order;
    setOrderScope(filters);
    setAdminPaging({ section: '', page: 1 });
    if (linkedOrder) router.replace("/admin/orders");
  }, [linkedOrder, router]);
  const [pagination, setPagination] = useState<{
    page: number;
    pageSize: number;
    total: number;
  } | null>(null);
  const [loadedReadKey, setLoadedReadKey] = useState("");
  const routeKey = path.join("/") + "?" + searchParams.toString();
  const classList = path[0] === 'classes' && path.length === 1;
  const catalogLocation = useCatalogLocation(classList, loadedData.catalog_counts?.[0]);
  const [editor, setEditor] = useRouteDialog<{
    route: string;
    section: Section;
    row?: Row;
    context?: MissionContext;
  }>(routeKey);
  const missionScopeSource = `${searchParams.get("course") || ""}:${searchParams.get("week") || ""}`;
  const initialMissionScope: MissionScope = { courseId: searchParams.get("course") || "", weekId: searchParams.get("week") || "", state: "active" };
  const [missionFilter, setMissionFilter] = useState({ source: missionScopeSource, scope: initialMissionScope });
  const missionScope = missionFilter.source === missionScopeSource ? missionFilter.scope : initialMissionScope;
  const setMissionScope = (scope: MissionScope) => setMissionFilter({ source: missionScopeSource, scope });
  const [selection, setSelection] = useState<string[]>([]);
  const [articleAdminTab, setArticleAdminTab] = useState<"content" | "banner">("content");
  const alive = useRef(true);
  const readRequest = useRef<AbortController | null>(null);
  const mutationGate = useRef(createMutationGate<Record<string, unknown>>());
  const adminSection =
    adminContent !== undefined
      ? "home"
      : path[1] === "product-editor"
        ? "products"
        : path[1] === "learning-editor"
          ? "learning"
          : path[1] || "home";
  const editorRecordId = ["product-editor", "learning-editor"].includes(path[1])
    ? searchParams.get("id") || ""
    : "";
  const customerScope = memberDirectoryScope(searchParams);
  const scopeQuery = adminSection === 'learning' && path[1] === 'learning' ? 'part=picker' : adminSection === "customers" ? new URLSearchParams({ member: searchParams.get("member") || "", memberQuery: customerScope.query, memberStatus: customerScope.status, memberCourse: customerScope.course }).toString() : adminSection === "orders" ? new URLSearchParams(orderScope).toString() : adminSection === "missions" ? new URLSearchParams({ course: missionScope.courseId, week: missionScope.weekId, missionState: missionScope.state }).toString() : ["customers", "questions", "reviews"].includes(adminSection) ? new URLSearchParams({ member: searchParams.get("member") || "", submission: searchParams.get("submission") || "", question: searchParams.get("question") || "", questionState: searchParams.get("questionState") || "active" }).toString() : "";
  const pagingKey = adminSection + "?" + scopeQuery;
  const adminPage = adminPaging.section === pagingKey ? adminPaging.page : 1;
  // An editor's one-record response is not a catalog response, even though both
  // belong to the same section. Keep rows, totals and actions behind this key.
  const adminReadKey = JSON.stringify([adminSection, adminPage, editorRecordId, scopeQuery]);
  const hasCurrentAdminRead = loadedReadKey === adminReadKey;
  const publicParams = publicReadParams(path, searchParams, classList ? catalogLocation.page : publicPage, classList ? catalogLocation.query : publicSearch, path[0] === "articles" ? articleFilter : catalogLocation.filter);
  const memberParams = new URLSearchParams({ view: "member", section: account ? (path[1] || "dashboard") : learning ? "learn" : "order-result" });
  if (learning) {
    memberParams.set("enrollment", path[1] || "");
    if (path[2]) memberParams.set("lesson", path[2]);
  }
  const publicParamsString = publicParams?.toString() || (account || learning || ["order-complete", "applied", "payment"].includes(path[0]) ? memberParams.toString() : "view=identity");
  const publicReadKey = JSON.stringify([routeKey, publicParamsString]);
  const data = admin ? (hasCurrentAdminRead ? loadedData : {}) : (loadedReadKey === publicReadKey ? loadedData : {});
  const catalogNow = useCatalogClock(data.cohorts || [], classList || path.length === 0 || path[0] === 'stories');
  const staffCurriculumReview = learning && !!user && ['admin', 'staff'].includes(user.role) && path.length <= 3;
  useEffect(() => {
    if (staffCurriculumReview) void import('./final/staff-curriculum-review').catch(() => {});
    if (!admin) return;
    if (adminSection === 'conversion') void import('./conversion-review').catch(() => {});
    else if (adminSection === 'learning') void import('./final/curriculum-editor').catch(() => {});
    else if (adminSection === 'learning-care') void import('./final/learning-care').catch(() => {});
    else if (standaloneAdmin.includes(adminSection)) void import('./admin-workflows').catch(() => {});
  }, [admin, adminSection, staffCurriculumReview]);
  const questionEnrollment = learning ? (data.enrollments || []).find(row => row.id === path[1] && hasLearningAccess(row)) : undefined;
  const questionLessons = questionEnrollment ? enrollmentLessons(data, questionEnrollment) : [];
  const questionLesson = questionLessons.find(row => row.id === path[2]) || questionLessons[0];
  const questionProgression = useLessonProgression(learning ? path[1] || '' : '', learning && !staffCurriculumReview && process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED === 'true');
  const questionGate = questionProgression.lessons?.find(item => item.lessonId === questionLesson?.id);
  const questionDayLabel = questionGate?.ongoing ? '지속 챌린지' : `${questionGate?.dayNumber ?? curriculumDay(data, questionLesson)}일차`;
  const questionContext = questionEnrollment && questionLesson ? { enrollmentId: String(questionEnrollment.id), lessonId: String(questionLesson.id), label: [questionDayLabel, t(questionLesson, 'title')].filter(Boolean).join(' · '), recent: true } : undefined;
  const resumeQuestionLessons = new Map<string, string>();
  if (account && process.env.NEXT_PUBLIC_EDU_QUESTION_HUB_ENABLED === 'true') {
    for (const enrollment of data.enrollments || []) {
      const next = learningOverview(data, enrollment).groups.find(group => group.key !== 'ongoing' && group.next)?.next;
      if (next) resumeQuestionLessons.set(enrollment.id, next.id);
    }
  }
  const setAdminPage = (update: number | ((page: number) => number)) =>
    setAdminPaging((current) => ({
      section: pagingKey,
      page:
        typeof update === "function"
          ? update(current.section === pagingKey ? current.page : 1)
          : update,
    }));
  const refresh = useCallback(async (forceNetwork = false, background = false) => {
    readRequest.current?.abort();
    const controller = new AbortController();
    readRequest.current = controller;
    if (!background) {
      setLoading(true);
      setError("");
      setAccessDenied(false);
    }
    try {
      const started = performance.now();
      if (!admin && (account || learning)) {
        // Start the browser client's persistent-session/refresh lifecycle and
        // wait for a stored session to recover before the server read. The
        // server still verifies the user; never authorize from getSession().
        const { error: sessionError } = await createClient().auth.getSession();
        if (sessionError) throw new Error('로그인 정보를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.');
        if (controller.signal.aborted || !alive.current) return;
      }
      const response = admin
        ? await readAdminSection(
            cachedAdminUser?.id || "anonymous",
            adminSection,
            adminPage,
            editorRecordId,
            forceNetwork,
            scopeQuery,
          )
        : await (async () => {
            const { response, data: result } = await readJson(`/api/platform?${publicParamsString}`, { signal: controller.signal });
            return {
              ok: response.ok,
              status: response.status,
              result,
              serverTiming: response.headers.get("Server-Timing"),
            };
          })();
      const result = response.result as {
        user: User | null;
        data?: Data;
        support?: { email: string; url: string };
        pagination?: { page: number; pageSize: number; total: number } | null;
        error?: string;
      };
      if (admin && process.env.NEXT_PUBLIC_APP_ENV !== "production") {
        console.debug("[edu navigation] " + JSON.stringify({ section: adminSection, durationMs: Math.round(performance.now() - started), serverTiming: response.serverTiming }));
      }
      if (controller.signal.aborted || !alive.current) return;
      if (admin && [401, 403].includes(response.status)) {
        adminNavigationReads.clear();
        clearAdminCare();
        cachedAdminUser = result.user || null;
        setUser(cachedAdminUser);
        setData({});
        setAccessDenied(response.status === 403);
        return;
      }
      if ((account || learning) && response.status === 401) {
        setUser(null);
        setData({});
        setPagination(null);
        setLoadedReadKey(publicReadKey);
        return;
      }
      if (!response.ok) throw new Error(result.error);
      if (alive.current) {
        setError("");
        setData(result.data || {});
        setLoadedReadKey(admin ? adminReadKey : publicReadKey);
        setSupport(result.support || { email: "", url: "" });
        if (admin && cachedAdminUser?.id !== result.user?.id) {
          adminNavigationReads.clear();
          clearAdminCare();
        }
        if (admin) cachedAdminUser = result.user;
        setUser(result.user);
        setPagination(result.pagination || null);
      }
    } catch (e) {
      if (alive.current && !controller.signal.aborted) {
        if (background) setNotice((e as Error).message);
        else setError((e as Error).message);
      }
    } finally {
      if (alive.current && !controller.signal.aborted && !background) setLoading(false);
    }
  }, [account, admin, adminPage, adminSection, editorRecordId, learning, scopeQuery, adminReadKey, publicReadKey, publicParamsString]);
  const prefetchAdminSection = useCallback(
    (section: string) => {
      if (!admin || !user?.id || section === adminSection) return;
      const page =
        adminPaging.section === section ? adminPaging.page : 1;
      void readAdminSection(user.id, section, page, '', false, section === 'learning' ? 'part=picker' : '');
      if (section === "conversion") void import('./conversion-review').then(m => m.prefetchConversionReview(user.id)).catch(() => {});
    },
    [admin, adminPaging, adminSection, user],
  );
  useEffect(() => {
    alive.current = true;
    const timer = setTimeout(() => void refresh(), 0);
    return () => {
      clearTimeout(timer);
      alive.current = false;
      readRequest.current?.abort();
    };
  }, [refresh]);
  useEffect(() => {
    if ((!account && !learning) || loading) return;
    // Installed apps can retain a suspended page for hours. Re-read after a
    // return so an old sign-in screen does not outlive the recovered session.
    const visible = () => { if (document.visibilityState === 'visible') void refresh(true, true); };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) void refresh(true, true); };
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('pageshow', restored);
    return () => {
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('pageshow', restored);
    };
  }, [account, learning, loading, refresh]);
  useEffect(() => {
    if (query === publicSearch) return;
    const timer = setTimeout(() => { setPublicPage(1); setPublicSearch(query); }, 300);
    return () => clearTimeout(timer);
  }, [query, publicSearch]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!mobile || admin) return;
    function dismiss(event: Event) {
      const el = event.target as Node;
      if (!memberMenu.current?.contains(el) && !memberTrigger.current?.contains(el)) setMobile(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.isComposing) return;
      setMobile(false);
      memberTrigger.current?.focus();
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [mobile, admin]);
  useEffect(() => {
    if (!profileMenuOpen) return;
    const closeOnOutsidePointer = (event: Event) => {
      if (!profileMenuRef.current?.contains(event.target as Node))
        setProfileMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) {
        setProfileMenuOpen(false);
        profileMenuRef.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("focusin", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("focusin", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [profileMenuOpen]);
  useEffect(() => {
    if (!loading && !error) void synchronizePushAccount(user?.id || null).catch(() => {});
  }, [loading, error, user?.id]);
  const send = (body: Record<string, unknown>, success = "저장했습니다.") =>
    mutationGate.current(body, async (payload) => {
      setPending(true);
      setNotice("");
      try {
        const response = await fetch(
          body.workflow ? "/api/platform/workflows" : "/api/platform",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          },
        );
        const result = await response.json();
        if (!response.ok) throw Object.assign(new Error(result.error || '요청을 처리하지 못했습니다.'), { status: response.status, code: result.code });
        setNotice(result.message || success);
        adminNavigationReads.clear();
        clearAdminCare();
        await refresh(true);
        return result;
      } catch (e) {
        setNotice((e as Error).message);
        throw e;
      } finally {
        setPending(false);
      }
    });
  async function archive(section: Section, ids: string[]) {
    if (!ids.length || ids.length > 50) {
      setNotice("최대 50개까지 선택해 주세요.");
      return;
    }
    if (
      !window.confirm(
        section.key === "coupons" ? `선택한 쿠폰 ${ids.length}개를 비활성화할까요? 사용 내역은 유지되며 다시 활성화할 수 있습니다.` : section.key === "products" ? `선택한 상품 ${ids.length}개를 삭제할까요? 상품·커리큘럼 선택 목록에서 숨겨집니다. 커리큘럼과 주문·수강 기록, 파일은 보관됩니다. 상품·판매 설정에서 ‘삭제된 상품’을 선택한 뒤 ‘복원’을 누르면 다시 편집할 수 있습니다.` : section.key === "questions" ? `질문 ${ids.length}개를 보관할까요? 보관하면 수강생에게 질문이 보이지 않고 추가 답변도 중단됩니다. 질문과 답변 기록은 삭제되지 않으며 관리자 보관 탭에서 확인할 수 있습니다.` : `${section.title} ${ids.length}개를 보관·숨김 처리할까요? 연결된 주문과 학습 기록, 파일은 삭제하지 않습니다. 기수 보관은 모집을 취소합니다.`,
      )
    )
      return;
    try {
      await send(
        { action: "archive", section: section.key, ids },
        section.key === "coupons" ? "쿠폰을 비활성화했습니다." : section.key === "products" ? "상품과 커리큘럼을 목록에서 숨겼습니다. 기존 내용과 주문·수강 기록은 보관됩니다." : "보관·숨김 처리했습니다.",
      );
      setSelection([]);
      setEditor(null);
    } catch {}
  }
  const rows = (key: string) => data[key] || [];
  // Keep the full published set for direct URLs, orders and learning access.
  const allCourses = rows("courses");
  const courses = listedProducts(allCourses);
  const recruitingCourses = courses.filter((c) =>
    rows("cohorts").some((g) => g.course_id === c.id && isRecruiting(g)),
  );
  const orderedCourses = sortedCatalog(courses, rows('cohorts'), catalogNow);
  const availableCourses = orderedCourses.filter(course => courseAvailability(course, rows('cohorts'), catalogNow).state !== 'closed');
  const closedCourses = orderedCourses.filter(course => courseAvailability(course, rows('cohorts'), catalogNow).state === 'closed');
  const free =
    recruitingCourses.find((c) => t(c, "category") === "free") ||
    courses.find((c) => t(c, "category") === "free");
  const freeOpen = !!free && recruitingCourses.some((c) => c.id === free.id);
  const selected = allCourses.find((c) => c.slug === path[1] || c.id === path[1]);
  const freeClassDetail =
    path[0] === "classes" &&
    path.length > 1 &&
    !!selected &&
    courseType(selected) === "무료 클래스";
  async function social(provider: "google" | "kakao") {
    setPending(true);
    setNotice("");
    try {
      const { publicUrl, publishableKey } = getSupabasePublicConfig();
      const r = await fetch(publicUrl + "/auth/v1/settings", {
        headers: { apikey: publishableKey },
      });
      if (!r.ok) throw new Error("로그인 설정을 확인하지 못했습니다.");
      const settings = await r.json();
      if (settings.external?.[provider] !== true)
        throw new Error(
          "로그인 서비스를 준비하고 있습니다. 잠시 후 다시 시도해 주세요.",
        );
      const next = safeNext(new URLSearchParams(location.search).get("next"));
      // Only Kakao opts into Sync. Google and the anonymous free-class CTA are unchanged.
      let syncOptions: { scopes?: string } = {};
      if (provider === "kakao") {
        try {
          const response = await fetch("/api/auth/kakao-sync", { cache: "no-store", signal: AbortSignal.timeout(2500) });
          if (response.ok) {
            const config = await response.json();
            const scopes = String(config.options?.scopes || "").split(",")
              .filter((scope) => scope === "plusfriends" || scope === "phone_number");
            if (scopes.length) syncOptions = { scopes: scopes.join(",") };
          }
        } catch { /* Fall back to the existing Kakao login. */ }
      }
      const campus = campusLoginReturn(next);
      document.cookie = campusReturnCookie + '=' + encodeURIComponent(campus || '') +
        '; Path=/; SameSite=Lax; Max-Age=' + (campus ? 600 : 0) + (location.protocol === 'https:' ? '; Secure' : '');
      const { error } = await createClient().auth.signInWithOAuth({
        provider,
        options: {
          ...syncOptions,
          redirectTo:
            location.origin + "/auth/callback?next=" + encodeURIComponent(next) + "&provider=" + provider,
        },
      });
      if (error) throw error;
    } catch {
      setNotice(
        "소셜 로그인에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
      );
      setPending(false);
    }
  }
  const logout = async () => {
    setPending(true);
    await disableDevicePush().catch(() => {});
    const { error } = await createClient().auth.signOut({ scope: "local" });
    if (error) {
      setNotice("로그아웃에 실패했습니다.");
      setPending(false);
      return;
    }
    cachedAdminUser = null;
    adminNavigationReads.clear();
    clearAdminCare();
    setUser(null);
    router.replace("/login");
    router.refresh();
    setPending(false);
  };
  const currentNav = classList && catalogLocation.type === 'free' ? '/classes?type=free' : '/' + path[0];
  // Carry only public browsing state through authentication.
  const browseParams = new URLSearchParams();
  if (classList) {
    if (catalogLocation.type) browseParams.set('type', catalogLocation.type);
    if (catalogLocation.input.trim()) browseParams.set('q', catalogLocation.input.trim());
    if (catalogLocation.page > 1 && catalogLocation.input.trim() === catalogLocation.query) browseParams.set('page', String(catalogLocation.page));
  }
  const loginHref = '/login?next=' + encodeURIComponent('/' + path.map(encodeURIComponent).join('/') + (browseParams.size ? '?' + browseParams : ''));
  const headerLogin = ['classes', 'stories', 'articles'].includes(path[0]) ? loginHref : '/login';
  const resetCatalog = () => {
    catalogLocation.clear();
    catalogSearch.current?.focus();
  };
  const header = (
    <>
      <a className="skip" href="#main">
        본문으로 이동
      </a>
      <header className={'site-header' + (!account && !learning ? ' public-site-header' : '')}>
        <div
          className={
            "wrap " + (account || learning ? "learning-chrome" : "header-inner")
          }
        >
          <Brand />
          {account || learning ? (
            <div className="learning-context">
              <b>나의 학습</b>
              <span>배움을 실행으로 이어가는 공간</span>
            </div>
          ) : (
            <nav className="main-nav" aria-label="주 메뉴">
              {nav.filter(([href]) => href !== "/articles" || articleDiscoveryVisible(data)).map(([href, label]) => (
                <Link
                  href={href}
                  key={href}
                  className={currentNav === href ? "active" : ""}
                  aria-current={currentNav === href ? "page" : undefined}
                >
                  {label}
                </Link>
              ))}
            </nav>
          )}
          <div className="header-user">
            {user ? (
              <>
                {!admin && (account || learning) && process.env.NEXT_PUBLIC_EDU_QUESTION_HUB_ENABLED === 'true' && process.env.NEXT_PUBLIC_EDU_QUESTION_THREADS_ENABLED === 'true' && <MentorReplyBell key={user.id}/>}
                {!admin && process.env.NEXT_PUBLIC_EDU_COMMUNITY_ENABLED === 'true' ? <Link className="link header-questions" href="/community">커뮤니티</Link> : <Link className="link header-questions" href={admin ? "/admin/questions" : "/my/questions?view=mine"}>질문·답변</Link>}
                <Link className="link" href="/my">
                  마이페이지
                </Link>
                <div className="profile-menu-wrap" ref={profileMenuRef}>
                  <button
                    type="button"
                    className="avatar profile-menu-trigger"
                    aria-label="내 프로필 메뉴"
                    aria-controls={profileMenuOpen ? 'member-profile-links' : undefined}
                    aria-expanded={profileMenuOpen}
                    onClick={() => setProfileMenuOpen((open) => !open)}
                  >
                    {(user.full_name || "나").slice(0, 1)}
                  </button>
                  {profileMenuOpen && (
                    <nav id="member-profile-links" className="profile-menu" aria-label="내 프로필 메뉴">
                      <div className="profile-menu-identity">
                        <span className="avatar" aria-hidden="true">{(user.full_name || "나").slice(0, 1)}</span>
                        <span><b>{user.full_name || "회원"}</b><small>{user.email}</small></span>
                      </div>
                      <Link href="/my" onClick={() => setProfileMenuOpen(false)}><LayoutDashboard aria-hidden="true" />마이페이지로 이동</Link>
                      <Link href="/my/profile" onClick={() => setProfileMenuOpen(false)}><UserRound aria-hidden="true" />내 정보 수정</Link>
                      <Link href="/my/coupons" onClick={() => setProfileMenuOpen(false)}><Ticket aria-hidden="true" />내 쿠폰</Link>
                      <Link href="/my/orders" onClick={() => setProfileMenuOpen(false)}><CreditCard aria-hidden="true" />신청·주문 내역</Link>
                      <Link href="/my/classes" onClick={() => setProfileMenuOpen(false)}><CalendarDays aria-hidden="true" />내 클래스</Link>
                      <button type="button" onClick={() => { setProfileMenuOpen(false); void logout(); }}><LogOut aria-hidden="true" />로그아웃</button>
                    </nav>
                  )}
                </div>
              </>
            ) : (
              <Link className="btn header-login" href={headerLogin}>
                로그인
              </Link>
            )}
            {(account || learning) && <button
              ref={memberTrigger}
              className="icon-btn mobile-only"
              aria-label={mobile ? "메뉴 닫기" : "메뉴 열기"}
              aria-controls="member-mobile-navigation"
              aria-expanded={mobile}
              onClick={() => setMobile(!mobile)}
            >
              <Menu />
            </button>}
            {!account && !learning && <PublicMobileMenu key={routeKey} current={currentNav} login={headerLogin}
              links={nav.filter(([href]) => href !== '/articles' || articleDiscoveryVisible(data))}
              signedIn={Boolean(user)} onLogout={() => { void logout(); }}/>}
          </div>
        </div>
        {mobile && (account || learning) && (
          <nav ref={memberMenu} onClick={e => { if ((e.target as Element).closest('a')) setMobile(false); }} id="member-mobile-navigation" className="mobile-nav open" aria-label="모바일 메뉴">
            {nav.filter(([href]) => href !== "/articles" || articleDiscoveryVisible(data)).map(([href, label]) => (
              <Link href={href} key={href}>
                {label}
              </Link>
            ))}
            <Link href="/my">마이페이지</Link>
            {process.env.NEXT_PUBLIC_EDU_COMMUNITY_ENABLED === 'true' ? <Link href="/community">커뮤니티</Link> : <Link href="/my/questions?view=mine">질문·답변</Link>}
            <MobileRefresh />
          </nav>
        )}
      </header>
      {process.env.NEXT_PUBLIC_EDU_LESSON_BLOCKS_ENABLED === 'true' && <LearningNoticeBar/>}
    </>
  );
  const footer =
    account || learning ? (
      <footer className="learning-footer">
        <div className="wrap">
          <span>BRANDYACTION EDU · 나의 배움과 실행</span>
          <nav className="learning-footer-links" aria-label="마이페이지 푸터 안내">
            {safeUrl(support.url) && (
              <a target="_blank" rel="noreferrer" href={safeUrl(support.url)}>
                고객센터
              </a>
            )}
            <Link href="/">홈으로</Link>
          </nav>
        </div>
      </footer>
    ) : (
      <SiteFooter supportEmail={support.email} supportUrl={safeUrl(support.url)} signedIn={Boolean(user)} />
    );
  let body: ReactNode;
  if (path[0] === "login" || path[0] === "signup")
    body = (
      <AuthView
        signup={path[0] === "signup"}
        supportUrl={safeUrl(support.url) || MOONSHOT_SUPPORT_URL}
        pending={pending}
        social={social}
        next={safeNext(searchParams.get("next"))}
        authError={searchParams.get("error")}
      />
    );
  else if ((account || learning) && (loading || (!error && loadedReadKey !== publicReadKey)))
    body = (
      <div className="wrap">
        <section className="member-loading-skeleton" role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">{learning ? "학습실 정보를 불러오는 중입니다." : "나의 학습 정보를 불러오는 중입니다."}</span>
          <div className="member-loading-lines" aria-hidden="true"><span /><span /><span /></div>
          <div className="member-loading-panels" aria-hidden="true"><span /><span /></div>
        </section>
      </div>
    );
  else if ((account || learning) && error)
    body = <div className="wrap"><Empty title="학습 정보를 불러오지 못했습니다." /></div>;
  else if ((account || learning) && !user)
    body = (
      <div className="wrap">
        <Empty title="로그인하고 학습을 이어가세요." />
        <div className="center">
          <Link className="btn primary" href={loginHref}>
            로그인·회원가입 <ArrowRight />
          </Link>
        </div>
      </div>
    );
  else if (admin) body = adminView();
  else if (path.length === 0)
    body = (
      <>
        <HomeHero
          banners={rows("site_banners")}
          freeCourse={free}
          freeOpen={freeOpen}
        />
        <div className="wrap">
          <section className="section recruiting-section">
            <div className="section-head">
              <div>
                <div className="eyebrow">NEXT PROGRAM</div>
                <h2>내 사업에 바로 연결할 클래스</h2>
                <p>혼자 떠안던 마케팅과 반복 업무, 이제 배운 방법으로 하나씩 바꿔보세요.</p>
              </div>
              <Link className="link" href="/classes">
                모든 클래스 <ArrowRight />
              </Link>
            </div>
            <div className="grid3 course-grid">
              {availableCourses.slice(0, 3).map((c) => (
                <CourseCard key={c.id} course={c} cohorts={rows('cohorts')} now={catalogNow} />
              ))}
            </div>
            {!loading && !error && !availableCourses.length && (
              <Empty title="새로운 클래스를 준비하고 있습니다." />
            )}
            {closedCourses.length > 0 && <>
              <h3 className={catalogStyles.sectionTitle}>모집이 끝난 클래스</h3>
              <div className="grid3 course-grid">{closedCourses.slice(0, 3).map(course =>
                <CourseCard defer key={course.id} course={course} cohorts={rows('cohorts')} now={catalogNow}/>)}</div>
            </>}
          </section>
          {contentVisibility(data).articles && rows('articles').length > 0 && <section className="section">
            <div className="section-head">
              <div>
                <div className="eyebrow">INSIGHT TO ACTION</div>
                <h2>일하는 방식을 바꾸는 인사이트</h2>
                <p>읽고 끝내기 아까운 방법들. 오늘 내 업무에 한 가지부터 적용해 보세요.</p>
              </div>
              <Link className="link" href="/articles">
                아티클 전체 보기 <ArrowRight />
              </Link>
            </div>
            <div className="grid3 editorial-grid">
              {rows("articles")
                .slice(0, 3)
                .map((a) => (
                  <ArticleCard defer key={a.id} article={a} />
                ))}
            </div>
          </section>}
          {rows("review_videos").length > 0 && (
            <section className="section results-section">
              <div className="section-head">
                <div>
                  <div className="eyebrow">LEARNING IN PRACTICE</div>
                  <h2>나와 비슷한 사장님들은 어떻게 바꿨을까요?</h2>
                </div>
                <Link className="link" href="/stories">
                  고객 이야기 <ArrowRight />
                </Link>
              </div>
              <StoryCarousel stories={rows("review_videos")} />
            </section>
          )}
        </div>
        {!loading && !error && <div className="wrap"><NextClassBanner courses={courses} cohorts={rows('cohorts')} now={catalogNow}/></div>}
      </>
    );
  else if (path[0] === "classes" && path.length === 1)
    body = (
      <div className="wrap">
        <Heading
          title="배운 오늘, 내 사업에 써먹을 한 가지."
          description="AI 활용부터 마케팅 실행까지. 지금 막힌 일에 맞춰 클래스를 골라보세요."
        />
        <div className="filter-row">
          <div className="chips">
            {Object.entries({ '': '전체', ...catalogTypes }).filter(([key]) => !key || !data.catalog_counts?.[0] || Number(data.catalog_counts[0][key]) > 0).map(([key, label]) => (
              <button
                key={key}
                className={"chip " + (catalogLocation.type === key ? "active" : "")}
                aria-pressed={catalogLocation.type === key}
                onClick={() => catalogLocation.setType(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="search">
            <Search aria-hidden="true" />
            <input
              ref={catalogSearch}
              maxLength={80}
              type="search"
              placeholder="클래스 검색"
              aria-label="클래스 검색"
              value={catalogLocation.input}
              onChange={(e) => catalogLocation.setInput(e.target.value)}
            />
          </label>
        </div>
        {(catalogLocation.type || catalogLocation.input.trim()) && (
          <div className={catalogStyles.filterSummary}>
            <span role="status">{loading || loadedReadKey !== publicReadKey || catalogLocation.input.trim() !== catalogLocation.query
              ? '클래스 검색 중…' : error ? '조회 실패' : `${catalogLocation.filter} · ${pagination?.total ?? courses.length}개`}</span>
            {courses.length > 0 && <button type="button" onClick={resetCatalog}>조건 지우기</button>}
          </div>
        )}
        {availableCourses.length > 0 && <div className={'grid3 course-grid ' + catalogStyles.group}>
          {availableCourses.map((course, index) => <CourseCard defer={index >= 3} key={course.id} course={course} cohorts={rows('cohorts')} now={catalogNow}/>)}
        </div>}
        {closedCourses.length > 0 && <section className={catalogStyles.group} aria-label="모집이 끝난 클래스">
          <h2 className={catalogStyles.sectionTitle}>모집이 끝난 클래스</h2>
          <div className="grid3 course-grid">{closedCourses.map(course => <CourseCard defer key={course.id} course={course} cohorts={rows('cohorts')} now={catalogNow}/>)}</div>
        </section>}
        {!loading && !error && loadedReadKey === publicReadKey && catalogLocation.input.trim() === catalogLocation.query && !courses.length && (
          catalogLocation.query || catalogLocation.type ? (
            <Empty title="검색 조건에 맞는 클래스가 없습니다.">
              <button className="btn" type="button" onClick={resetCatalog}>검색·필터 초기화</button>
            </Empty>
          ) : <Empty title="등록된 클래스가 없습니다." />
        )}
        {pagination && pagination.total > pagination.pageSize && <div className="row center mt24" aria-label="클래스 페이지">
          <button className="btn" type="button" disabled={catalogLocation.page <= 1} onClick={() => catalogLocation.setPage(catalogLocation.page - 1)}>이전</button>
          <span>{catalogLocation.page} / {Math.ceil(pagination.total / pagination.pageSize)}</span>
          <button className="btn" type="button" disabled={catalogLocation.page >= Math.ceil(pagination.total / pagination.pageSize)} onClick={() => catalogLocation.setPage(catalogLocation.page + 1)}>다음</button>
        </div>}
      </div>
    );
  else if (path[0] === "classes" && selected)
    body = <ProductDetail key={selected.id} course={selected} data={data} user={user} />;
  else if (path[0] === "articles")
    body = (
      <ArticlesView slug={path[1]} data={data} user={user} loading={loading} error={Boolean(error)} query={query} onQueryChange={setQuery} type={articleFilter} onTypeChange={value => { setArticleFilter(value); setPublicPage(1); }} pagination={pagination} onPageChange={setPublicPage} />
    );
  else if (path[0] === "stories")
    body = <><StoriesView data={data} loading={loading} error={Boolean(error)} />
      {!loading && !error && <div className="wrap"><NextClassBanner courses={courses} cohorts={rows('cohorts')} now={catalogNow}/></div>}</>;
  else if (account && user)
    body = (
      <MemberViews
        key={user.id + ':' + (path[1] || "dashboard")}
        section={path[1]}
        data={data}
        user={user}
        pending={pending}
        send={send}
        logout={logout}
        order={searchParams.get("order")}
        ongoingLesson={searchParams.get("ongoing") || ""}
      />
    );
  else if (staffCurriculumReview)
    body = <StaffCurriculumReview key={user!.id + ':' + path.join('/')} enrollmentId={path[1]} initialLesson={path[2] || ''} classroomCampus={classroomCampus}/>;
  else if (learning)
    body = (
      <>{classroomCampus && <CampusEntryBar enrollmentId={path[1]} returnTo={classroomCampus.returnTo} fromLesson={classroomCampus.fromLesson}/>}
      <Classroom
        progression={questionProgression}
        key={user?.id}
        path={path}
        data={data}
        pending={pending}
        send={send}
        loading={loading}
        missionId={searchParams.get("mission")}
      /></>
    );
  else if (path[0] === "checkout" || path[0] === "apply") body = checkout();
  else if (["order-complete", "applied", "payment"].includes(path[0]))
    body = <OrderResult data={data} refresh={refresh} />;
  else if (path[0] === "policies") body = path[1] === "privacy" ? <PrivacyPolicy version={path[2]}/> : <Policy kind={path[1]} />;
  else
    body = (
      <div className="wrap">
        {loading || (!error && loadedReadKey !== publicReadKey) ? (
          <section className="page-loading" role="status" aria-live="polite" aria-busy="true">
            <span className="page-loading-spinner" aria-hidden="true" />
            <h1>{preview?.title || (path[0] === "classes" ? "클래스 정보를 불러오는 중입니다." : "페이지 정보를 불러오는 중입니다.")}</h1>
            <p>{preview?.summary || "잠시만 기다려 주세요."}</p>
          </section>
        ) : (
          <>
            <Empty title={error ? "페이지를 불러오지 못했습니다." : "페이지를 찾을 수 없습니다."} />
            {!error && <div className="center">
              <Link className="btn primary" href="/">
                홈으로
              </Link>
            </div>}
          </>
        )}
      </div>
    );
  function checkout() {
    return <Checkout data={data} user={user} pending={pending} send={send} />;
  }
  function adminView() {
    if (accessDenied || (adminContent !== undefined && user?.role === 'staff')) return <div className="wrap"><AdminEmptyState title="이 메뉴에 접근할 운영 권한이 없습니다." action={<div className="row wrap"><Link className="btn primary" href="/admin">운영 홈으로</Link><Link className="btn" href="/my">마이페이지</Link></div>}>현재 계정에 부여된 운영 범위에서 다른 메뉴를 선택해 주세요.</AdminEmptyState></div>;
    if (!["admin", "staff"].includes(user?.role || ""))
      return (
        <div className="wrap">
          {loading ? <AdminLoadingState title="운영자 권한을 확인하고 있습니다." description="활성 계정과 접근 범위를 확인한 뒤 화면을 엽니다."/> : error ? <AdminInlineError onRetry={() => void refresh()}>로그인 정보를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.</AdminInlineError> : <AdminEmptyState title="운영자 로그인이 필요합니다." action={<Link className="btn primary" href={"/login?next=" + encodeURIComponent("/" + routeKey)}>로그인하기</Link>}>관리자 또는 운영 스태프 계정으로 로그인해 주세요.</AdminEmptyState>}
        </div>
      );
    const available = sections.filter(
      (s) =>
        user!.role === "admin" ||
        (s.key !== "staff" &&
          user!.permissions?.[sectionScopes[s.key]] === true),
    );
    const key = adminContent !== undefined ? 'diagnosis-management' : path[1] || "overview";
    const section = available.find(
      (s) =>
        s.key ===
        (key === "product-editor"
          ? "products"
          : key === "learning-editor"
            ? "learning"
            : key),
    );
    const edit = (section: Section, row?: Row, context?: MissionContext) => {
      if (section.key === "products" || section.key === "learning")
        router.push(
          "/admin/" +
            (section.key === "products"
              ? "product-editor"
              : "learning-editor") +
            (row ? "?id=" + row.id : ""),
        );
      else setEditor({ route: routeKey, section, row, context: context || (section.key === "missions" ? missionScope : undefined) });
    };
    const back = () =>
      router.push(
        "/admin/" + (key === "product-editor" ? "products" : "learning"),
      );
    const id = searchParams.get("id");
    const edited =
      section && id ? rows(section.table).find((r) => r.id === id) : undefined;
    return (
      <AdminShell
        current={key}
        available={available}
        user={user!}
        pendingReviews={Number((data.admin_summary || [])[0]?.pendingReviews || 0)}
        openQuestions={Number((data.admin_summary || [])[0]?.openQuestions || 0)}
        mobile={mobile}
        setMobile={setMobile}
        logout={logout}
        prefetchSection={prefetchAdminSection}
      >
        <MarketingWorkspaceNav current={key} available={available} search={searchParams.toString()} prefetchSection={prefetchAdminSection} />
        {!hasCurrentAdminRead && (key !== 'orders' || error) ? (
          error ? <AdminInlineError onRetry={() => void refresh(true)}>화면 정보를 불러오지 못했습니다. 연결 상태를 확인해 주세요.</AdminInlineError> : <AdminLoadingState title="메뉴 내용을 불러오는 중입니다." description="현재 운영 데이터를 안전하게 확인하고 있습니다."/>
        ) : adminContent !== undefined ? (
          adminContent
        ) : key === "overview" ? (
          <Overview data={data} available={available} />
        ) : !section ? (
          <AdminEmptyState title="이 화면에 접근할 운영 권한이 필요합니다.">운영 홈에서 현재 계정에 표시되는 메뉴를 선택해 주세요.</AdminEmptyState>
        ) : key === "learning-care" ? (
          <AdminLearningCare key={user!.id} actorId={user!.id} initialCohortId={searchParams.get("cohort") || ""}/>
        ) : key === "conversion" ? (
          <ConversionReview workspace initialPeriod={searchParams.get("recruitment") || undefined} initialView={searchParams.get("view") === "inquiries" ? "inquiries" : "recruitment"} userId={user!.id} />
        ) : key === "learning" ? (
          <CurriculumEditor actorId={user!.id} data={data} pending={pending} send={send} initialCourseId={searchParams.get("course") || ""} initialLessonId={searchParams.get("lesson") || ""} />
        ) : key === "product-editor" || key === "learning-editor" ? (
          loading && id && !edited ? (
            <AdminLoadingState title="편집 정보를 불러오는 중입니다." description="저장된 항목과 공개 상태를 확인하고 있습니다."/>
          ) : id && !edited ? (
            <AdminEmptyState title="편집할 항목을 찾을 수 없습니다." action={<AdminButton onClick={back}>목록으로 돌아가기</AdminButton>}>삭제되었거나 현재 계정의 운영 범위 밖에 있는 항목일 수 있습니다.</AdminEmptyState>
          ) : key === "product-editor" ? (
            <ProductEditor
              key={edited?.id || "new-product"}
              actorId={user!.id}
              canManageMembers={user?.permissions?.members === true}
              data={data}
              row={edited}
              pending={pending}
              send={send}
              back={back}
            />
          ) : edited ? (
            <CurriculumEditor key={`${user!.id}:${edited.id}`} actorId={user!.id} data={data} pending={pending} send={send} initialCourseId={String((data.curriculum_weeks || []).find(week => week.id === edited.week_id)?.course_id || "")} initialLessonId={String(edited.id)} />
          ) : (
            <LearningEditor
              key={`${user!.id}:new-lesson`}
              actorId={user!.id}
              data={data}
              row={edited}
              pending={pending}
              send={send}
              back={back}
            />
          )
        ) : (
          <>
            {section.key !== "landing" && <AdminHeading
              className={section.key === "members" ? "member-mission-heading" : undefined}
              title={finalAdminTitles[section.key] || section.title}
              description={section.key === "members" ? "회원별 미션 제출 및 승인 현황을 관리합니다." : sectionDescription[section.key]}
              eyebrow={adminSectionEyebrow(section.group, section.key)}
            >
              {section.key === "questions" && user?.role === "admin" && process.env.NEXT_PUBLIC_EDU_COMMUNITY_ENABLED === 'true' && <AdminLinkButton href="/admin/community">커뮤니티 관리</AdminLinkButton>}
              {section.key === "customers" && <AdminLinkButton href="/admin/live-feedback">피드백 라이브 신청 내역</AdminLinkButton>}
              {section.key === "customers" && (
                <AdminButton
                  variant="outline"
                  onClick={() => downloadCsv(rows("profiles"), "customers")}
                >
                  현재 페이지 명단 내보내기
                </AdminButton>
              )}
              {section.key === "articles" && <AdminLinkButton href="/articles" target="_blank">고객 화면 미리보기</AdminLinkButton>}
              {!standaloneAdmin.includes(section.key) &&
                !section.readOnly &&
                section.key !== "weeks" &&
                section.key !== "products" &&
                ![
                  "profiles",
                  "reviews",
                  "mission_submissions",
                  "edu_questions",
                ].includes(section.table) && (
                  <AdminButton variant="primary" onClick={() => edit(section)}>
                    <Plus />
                    {section.key === "products"
                      ? "상품 등록"
                      : section.key === "learning"
                        ? "학습 추가"
                        : section.key === "coupons"
                          ? "쿠폰 만들기"
                        : "새로 등록"}
                  </AdminButton>
                )}
            </AdminHeading>}
            {standaloneAdmin.includes(section.key) ? (
              <AdminWorkflows
                key={section.key + (section.key === 'orders' ? (linkedOrder || '') : scopeQuery) + (section.key === 'members' ? searchParams.toString() : '')}
                section={section.key}
                data={data}
                send={send}
                pending={pending}
                pagination={hasCurrentAdminRead ? pagination : null}
                setPage={setAdminPage}
                orderScope={orderScope}
                onOrderScopeChange={changeOrderScope}
                canCancelZeroOrder={user?.role === "admin"}
                onOrderChanged={() => { adminNavigationReads.clear(); void refresh(true); }}
                loading={loading || !hasCurrentAdminRead}
              />
            ) : (
              <>
              {section.key === "articles" && <AdminQuickFilter label="아티클 관리 구분" items={[{ value: 'content', label: '아티클 콘텐츠' }, { value: 'banner', label: '노출·무료강의 설정' }]} value={articleAdminTab} onChange={value => setArticleAdminTab(value as 'content' | 'banner')}/>}
              {section.key === "articles" && articleAdminTab === "banner" ? <ArticleBannerEditor key={JSON.stringify(object(rows("site_settings").find(row => row.key === "edu_article_banner"), "value"))} settings={rows("site_settings")} send={send} pending={pending} /> : <>{section.key === "articles" && <ArticleCategoryManager categories={rows("article_categories")} articles={rows("articles")} send={send} pending={pending} />}<AdminCatalog
                key={section.key + scopeQuery}
                canManageAiCohorts={user?.role === "admin"}
                section={section}
                data={data}
                selection={selection}
                setSelection={setSelection}
                edit={edit}
                memberScope={section.key === "customers" ? customerScope : undefined}
                onMemberScopeChange={next => { const params = new URLSearchParams(searchParams.toString()); params.delete("member"); for (const [key,value] of Object.entries({ memberQuery: next.query, memberStatus: next.status, memberCourse: next.course })) { if(value)params.set(key,value);else params.delete(key); } setSelection([]); router.replace(`/admin/customers?${params}`); }}
                missionScope={section.key === "missions" ? missionScope : undefined}
                onMissionScopeChange={next => { setMissionScope(next); setAdminPage(1); setSelection([]); }}
                archive={(s, ids) => void archive(s, ids)}
                pending={pending}
                loading={loading}
                pagination={pagination}
                setPage={setAdminPage}
                exportCsv={downloadCsv}
                send={send}
          onQuestionChanged={() => { adminNavigationReads.clear(); void refresh(true); }}
                tools={
                  ["cohorts", "missions", "customers"].includes(section.key) ? (
                    <AdminWorkflows
                      section={section.key}
                      data={data}
                      send={send}
                      pending={pending}
                      selection={selection}
                    />
                  ) : undefined
                }
              /></>}
              </>
            )}
          </>
        )}
        {key === 'customers' && user?.role === 'admin' && <MemberErasureQueue key={notice} />}
        {key === 'customers' && user?.role === 'admin' && <TipsErasureMonitorNotice />}
        {key === 'customers' && user?.role === 'admin' && <TipsSourceNotice />}
      </AdminShell>
    );
  }
  return (
    <div
      className={
        admin
          ? "edu-admin adm adm-shell"
          : "edu-front" + (freeClassDetail ? " free-class-detail-page" : "")
      }
    >
      {!admin && header}
      {(account || learning) && user?.role === 'student' && <MemberVisitRecorder member={user.id}/>}
      <main
        id="main"
        inert={!admin && !!user && profileMenuOpen}
        className={
          path[0] === "classes" && path.length > 1 ? "with-bottom-cta" : ""
        }
      >
        {!admin && error && (
          <div className="error-banner" role="alert">
            {error}
            <button className="btn small" onClick={() => void refresh()}>
              다시 시도
            </button>
          </div>
        )}
        {!admin && loading && (
          <div className="loading-bar" role="status" aria-label="불러오는 중" />
        )}
        {body}
      </main>
      {!admin && footer}
      {!staffCurriculumReview && user && process.env.NEXT_PUBLIC_EDU_QUESTION_HUB_ENABLED === 'true' && (learning || account && (!path[1] || ['classes','questions'].includes(path[1]))) && <FloatingLearningQuestion key={user.id} member={user.id} current={questionContext} resumeLessons={resumeQuestionLessons}/>}
      {notice && (admin ? <AdminToast tone="success">{notice}</AdminToast> : <div className="toast" role="status">{notice}</div>)}
      {editor && editor.route === routeKey && (
        <Editor
          canManagePartners={user?.role === 'admin'}
          onQuestionChanged={() => { adminNavigationReads.clear(); void refresh(true); }}
          key={editor.section.key + (editor.row ? recordId(editor.row) : "new")}
          section={editor.section}
          row={editor.row}
          context={editor.context}
          data={data}
          pending={pending}
          close={() => setEditor(null)}
          archive={
            editor.row && archiveValues[editor.section.key]
              ? () => void archive(editor.section, [recordId(editor.row!)])
              : undefined
          }
          deleteMember={
            editor.row && editor.section.key === "customers"
              ? () => {
                  const member = editor.row!;
                  if (!window.confirm(`${t(member, "full_name") || t(member, "email")} 회원의 탈퇴를 접수할까요? 처리 시 로그인·수강 접근이 차단되고 마이인 진단 기록도 삭제됩니다. 삭제 연동이 꺼져 있으면 접수만 기록합니다. 주문·결제 이력은 보존됩니다.`)) return;
                  void send(
                    { action: "delete-member", id: recordId(member) },
                    "탈퇴 요청을 접수했습니다. 진단 삭제 기록에서 처리 상태를 확인해 주세요.",
                  ).then(() => setEditor(null)).catch(() => undefined);
                }
              : undefined
          }
          save={async (values, requestId) => {
            await send({
              action: "save",
              section: editor.section.key,
              id: editor.row ? recordId(editor.row) : undefined,
              requestId,
              values,
            });
            setEditor(null);
          }}
        />
      )}
    </div>
  );
}
function downloadCsv(rows: Row[], name: string) {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v: unknown) =>
    '"' +
    String(v && typeof v === "object" ? JSON.stringify(v) : (v ?? ""))
      .replace(/^[=+@-]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  const csv =
    "\ufeff" +
    [
      keys.map(cell).join(","),
      ...rows.map((r) => keys.map((k) => cell(r[k])).join(",")),
    ].join("\r\n");
  const url = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export function Editor(props: ComponentProps<typeof LegacyEditor> & { onQuestionChanged?: () => void }) {
  const { onQuestionChanged, ...legacy } = props;
  if (process.env.NEXT_PUBLIC_EDU_QUESTION_THREADS_ENABLED === 'true' && props.section.key === 'questions' && props.row?.id)
    return <QuestionThreadDialog questionId={String(props.row.id)} close={props.close} changed={onQuestionChanged} archive={props.archive} pending={props.pending}/>;
  return <LegacyEditor {...legacy}/>;
}
function LegacyEditor({
  section,
  row,
  context,
  data,
  pending,
  close,
  save,
  archive,
  deleteMember,
  canManagePartners = false,
}: {
  section: Section;
  row?: Row;
  context?: MissionContext;
  data: Data;
  pending: boolean;
  close: () => void;
  save: (values: Record<string, unknown>, requestId?: string) => Promise<void>;
  archive?: () => void;
  deleteMember?: () => void;
  canManagePartners?: boolean;
}) {
  const ref = useAdminDialog();
  const [edited, setEdited] = useState(false);
  const leaveWarning = "저장하지 않은 내용이 있습니다. 변경을 버리고 닫을까요?";
  useUnsavedWarning(edited, "저장하지 않은 내용이 있습니다. 변경을 버리고 이동할까요?");
  function requestClose() {
    if (pending || (edited && !window.confirm(leaveWarning))) return;
    close();
  }
  const requestId = useRef(crypto.randomUUID());
  const [memberTab, setMemberTab] = useState("profile");
  const [error, setError] = useState("");
  useEffect(() => {
    if (error) ref.current?.querySelector<HTMLElement>('[role="alert"]')?.focus();
  }, [error, ref]);
  const [questionAnswer, setQuestionAnswer] = useState(() => t(row, "answer"));
  const [questionAiPending, setQuestionAiPending] = useState(false);
  const [questionAiMessage, setQuestionAiMessage] = useState("");
  const [tagKind, setTagKind] = useState(String(row?.tag_kind || "manual"));
  const [tagRule, setTagRule] = useState(String(row?.rule_key || "free_lesson_1"));
  const customerTags =
    section.key === "customers" && row
      ? (data.crm_member_tags || [])
          .filter((item) => item.member_id === row.id)
          .map((item) => (data.crm_tags || []).find((tag) => tag.id === item.tag_id))
          .filter(Boolean) as Row[]
      : [];
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    const form = new FormData(e.currentTarget);
    try {
      const values: Record<string, unknown> = {};
      if (section.key === "tags") {
        const kind = String(form.get("tag_kind") || "manual");
        values.name = form.get("name") || null;
        values.color = row?.color || "#667ca0";
        values.description = row?.description || null;
        values.tag_kind = kind;
        values.rule_key = kind === "automatic" ? form.get("rule_key") || null : null;
        values.threshold_percent = kind === "automatic" && tagRule.startsWith("free_lesson_") ? Number(form.get("threshold_percent") || 80) : 100;
        values.apply_existing = form.get("apply_existing") === "on";
        values.is_active = form.get("is_active") === "on";
        await save(values, row ? undefined : requestId.current);
        return;
      }
      if (section.key === "coupons") {
        for (const key of ["name", "code", "description", "discount_type", "discount_value", "max_discount_amount", "minimum_order_amount", "product_scope", "issue_target", "target_tag_id", "starts_at", "ends_at", "issue_start_at", "issue_end_at", "usage_limit", "per_user_limit"]) {
          const value = form.get(key);
          values[key] = ["discount_value", "max_discount_amount", "minimum_order_amount", "usage_limit", "per_user_limit"].includes(key) ? (value === "" || value === null ? null : Number(value)) : ["starts_at", "ends_at", "issue_start_at", "issue_end_at"].includes(key) ? couponKstUtc(value) : value || null;
        }
        values.applicable_course_ids = form.getAll("applicable_course_ids");
        values.is_draft = form.get("is_draft") === "on";
        values.is_alumni = form.get("is_alumni") === "on";
        values.is_stackable = form.get("is_stackable") === "on";
        values.is_active = form.get("is_active") === "on";
        values.exclude_free = form.get("discount_type") === "ADMIN_FREE" || form.get("exclude_free") === "on";
        await save(values, row ? undefined : requestId.current);
        return;
      }
      for (const field of section.fields) {
        const value = form.get(field.key);
        if (field.type === "checkbox") values[field.key] = value === "on";
        else if (field.type === "json" || field.type === "blocks")
          values[field.key] = value ? JSON.parse(String(value)) : {};
        else if (field.type === "number")
          values[field.key] =
            value === ""
              ? field.key === "list_price"
                ? 0
                : null
              : Number(value);
        else if (field.type === "datetime-local")
          values[field.key] = value
            ? new Date(String(value)).toISOString()
            : null;
        else values[field.key] = value || null;
      }
      if (section.key === "missions") {
        values.course_id = form.get("course_id");
        values.week_id = form.get("week_id");
        if (!values.course_id || !values.week_id || !values.lesson_id) throw new Error("상품·주차·학습을 순서대로 선택해 주세요.");
      }
      await save(values, row ? undefined : requestId.current);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const generateQuestionAnswer = async () => {
    if (!row?.id || questionAiPending || pending) return;
    setQuestionAiPending(true);
    setQuestionAiMessage("");
    try {
      const response = await fetch("/api/admin/questions/answer-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: row.id }),
      });
      const result = (await response.json()) as {
        draft?: string;
        error?: string;
      };
      if (!response.ok || !result.draft)
        throw new Error(result.error || "AI 답변 초안을 생성하지 못했습니다.");
      setQuestionAnswer(result.draft);
      setEdited(true);
      setQuestionAiMessage("AI 초안을 작성했습니다. 내용을 확인하고 수정한 뒤 답변을 저장해 주세요.");
    } catch (cause) {
      setQuestionAiMessage(cause instanceof Error ? cause.message : "AI 답변 초안을 생성하지 못했습니다.");
    } finally {
      setQuestionAiPending(false);
    }
  };
  const control = (f: Field) => {
    const value =
      section.table === "courses" &&
      ["thumbnail_url", "detail_image_url"].includes(f.key)
        ? object(row, "metadata")[f.key] ||
          object(row, "metadata")[
            f.key === "thumbnail_url" ? "thumbnailUrl" : "detailImageUrl"
          ]
        : row?.[f.key];
    const props = { name: f.key, id: "edit-" + f.key, required: f.required, maxLength: f.maxLength };
    if (section.key === "questions" && f.key === "answer")
      return (
        <textarea
          {...props}
          rows={8}
          value={questionAnswer}
          onChange={(event) => setQuestionAnswer(event.target.value)}
          placeholder="회원에게 전달할 답변을 작성해 주세요."
          disabled={pending}
        />
      );
    if (f.type === "blocks") return <BlocksField name={f.key} value={value} />;
    if (["image", "resource"].includes(f.type || ""))
      return (
        <UploadField
          name={f.key}
          value={String(value || "")}
          image={f.type === "image"}
          disabled={pending}
          optimize={section.key === "banners"}
        />
      );
    if (f.type === "checkbox")
      return (
        <input {...props} type="checkbox" defaultChecked={Boolean(value)} />
      );
    if (["course", "week", "lesson"].includes(f.type || "")) {
      const table =
        f.type === "course"
          ? "courses"
          : f.type === "week"
            ? "curriculum_weeks"
            : "curriculum_lessons";
      return (
        <select {...props} defaultValue={String(value || "")}>
          <option value="">선택하세요</option>
          {(data[table] || []).map((r) => (
            <option key={r.id} value={r.id}>
              {t(r, "title")}
            </option>
          ))}
        </select>
      );
    }
    if (f.type === "article-category")
      return (
        <select {...props} defaultValue={String(value || "")}>
          <option value="">미분류</option>
          {(data.article_categories || []).filter(category => category.is_active !== false || category.id === value).sort((a, b) => Number(a.display_order || 0) - Number(b.display_order || 0)).map(category => <option key={category.id} value={category.id}>{t(category, "name")}</option>)}
        </select>
      );
    if (f.options)
      return (
        <select {...props} defaultValue={String(value || f.options[0])}>
          {f.options.map((o) => (
            <option key={o} value={o}>
              {labels[o] || o}
            </option>
          ))}
        </select>
      );
    if (f.type === "json" || f.type === "textarea")
      return (
        <textarea
          {...props}
          rows={f.type === "json" ? 8 : 5}
          defaultValue={
            f.type === "json"
              ? JSON.stringify(
                  value ?? (f.key === "content_blocks" ? [] : {}),
                  null,
                  2,
                )
              : String(value || "")
          }
        />
      );
    const raw =
      f.type === "datetime-local" && value
        ? localDateTime(value)
        : String(value ?? "");
    return (
      <input
        {...props}
        type={f.type || "text"}
        defaultValue={raw}
        min={
          f.type === "number"
            ? ["capacity", "day_number", "usage_limit"].includes(
                f.key,
              )
              ? 1
              : 0
            : undefined
        }
      />
    );
  };
  return (
    <dialog
      className={"editor-dialog" + (section.key === "customers" && row ? " drawer customer-drawer" : section.key === "tags" ? " drawer tag-settings-drawer" : section.key === "coupons" ? " drawer coupon-settings-drawer" : "")}
      aria-label={section.key === "customers" ? "회원 관리 상세" : section.key === "tags" ? "고객 태그 설정" : section.key === "coupons" ? "쿠폰 등록·설정" : section.title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        requestClose();
      }}
    >
      <form onSubmit={submit} onChangeCapture={event => {
        // Member history and access tools save separately from the profile.
        if (section.readOnly || (section.key === "customers" && row && memberTab !== "profile")) return;
        if (event.target instanceof Element && (section.key !== "customers" || event.target.closest(".editor-fields"))) setEdited(true);
      }}>
        <header className="dialog-head">
          <div>
            <span className="eyebrow">{section.group}</span>
            <h2>
              {section.key === "customers" && row
                ? "회원 관리 상세"
                : section.key === "tags"
                  ? "고객 태그 설정"
                : section.key === "coupons"
                  ? "쿠폰 등록·설정"
                : `${section.title} · ${row ? "상세" : "등록"}`}
            </h2>
          </div>
          <AdminIconButton label="닫기" disabled={pending} onClick={requestClose}><X size={18}/></AdminIconButton>
        </header>
        <div className="dialog-body">
          {section.readOnly ? (
            <dl className="detail-dl">
              {Object.entries(row || {}).map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>
                    {typeof value === "object"
                      ? JSON.stringify(value, null, 2)
                      : String(value ?? "—")}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <>
              {section.key === "banners" && (
                <div className="notice mb24">
                  입력한 제목·설명·버튼이 고객 첫 화면에 그대로 표시됩니다. 행사 날짜가 있는 배너는 노출 종료일도 설정해 주세요. 종료일을 비워 두면 계속 표시됩니다. 배너가 여러 개면 정한 순서대로 바뀝니다.
                </div>
              )}
              {section.key === "customers" && row && (
                <CustomerWorkspace member={row} canManagePartners={canManagePartners} tab={memberTab} onTabChange={setMemberTab}>
                <div className="customer-detail">
                  <div className="customer-account-summary">
                    <div className="setting-line"><span>계정 상태</span><AdminStatusBadge status={row.status === 'suspended' ? 'suspended' : 'active'} label={row.status === 'suspended' ? '이용 제한' : '정상'}/></div>
                    <div className="setting-line"><span>마케팅 수신 동의</span><b>{row.marketing_consent ? "동의" : "미동의"}</b></div>
                    <div className="setting-line"><span>가입일</span><b>{row.created_at ? new Date(String(row.created_at)).toLocaleDateString("ko-KR") : "—"}</b></div>
                  </div>
                  <h3 className="mt24">고객 태그</h3>
                  <div className="tag-list mt8">
                    {customerTags.length ? customerTags.map((tag) => <AdminStatusBadge status="neutral" label={t(tag, 'name')} key={tag.id}/>) : <span className="meta">등록된 태그가 없습니다.</span>}
                  </div>
                  <div className="row mt16 wrap-flex">
                    <AdminLinkButton size="sm" href="/admin/tags">고객 태그 관리</AdminLinkButton>
                    <AdminButton size="sm" onClick={() => setMemberTab("enrollments")}>수강권·미션 진행 보기</AdminButton>
                  </div>
                  <div className="divider" />
                  <h3 className="mb16">회원 정보·계정 상태 수정</h3>
                  <div className="editor-fields">{section.fields.map(field => <div className="field" key={field.key}><label htmlFor={`edit-${field.key}`}>{field.label}</label>{control(field)}{field.key === 'contact_email' && <small>앞으로 보내는 결제·수강 안내에 적용됩니다. 비워 두면 결제 당시 이메일 또는 로그인 이메일을 사용합니다. 로그인 계정은 바뀌지 않으며, 이미 보낸 메일은 다시 보내지 않습니다.</small>}</div>)}</div>
                </div>
                </CustomerWorkspace>
              )}
              {row &&
                ["reviews", "mission_submissions", "edu_questions"].includes(
                  section.table,
                ) && (
                  <div className="notice mb24">
                    <b>
                      {t(row, "title") || t(row, "author_name") || "제출 내용"}
                    </b>
                    <p>
                      {t(row, "content") ||
                        t(row, "body") ||
                        String(object(row, "response").text || "")}
                    </p>
                  </div>
                )}
              {section.key === "tags" ? (
                <div className="tag-settings-form">
                  <div className="field"><label htmlFor="edit-name">태그명 *</label><input id="edit-name" name="name" required maxLength={100} defaultValue={t(row, "name")} /></div>
                  <div className="grid2">
                    <div className="field"><label htmlFor="edit-tag-kind">부여 방식</label><select id="edit-tag-kind" name="tag_kind" value={tagKind} onChange={event => setTagKind(event.target.value)}><option value="automatic">자동</option><option value="manual">수동</option></select></div>
                    <div className="field"><label htmlFor="edit-is-active">사용 상태</label><select id="edit-is-active" name="is_active" defaultValue={row?.is_active === false ? "" : "on"}><option value="on">사용 중</option><option value="">사용 중지</option></select></div>
                  </div>
                  <section className={`tag-rule-box ${tagKind === "manual" ? "tag-rules-disabled" : ""}`}>
                    <h3>자동 태그 조건</h3>
                    <div className="tag-rule-grid mt16"><div className="field"><label htmlFor="edit-rule-key">조건 행동</label><select id="edit-rule-key" name="rule_key" disabled={tagKind === "manual"} required={tagKind === "automatic"} value={tagRule} onChange={event => setTagRule(event.target.value)}><option value="free_lesson_1">무료강의 1강 시청</option><option value="free_lesson_2">무료강의 2강 시청</option><option value="free_lesson_3">무료강의 3강 시청</option><option value="paid_customer">결제 완료</option><option value="mission_completed">미션 수행</option><option value="signed_up">회원가입</option></select></div>{tagRule.startsWith("free_lesson_") && <div className="field"><label htmlFor="edit-threshold-percent">기준 시청률 · %</label><input id="edit-threshold-percent" name="threshold_percent" type="number" min={1} max={100} defaultValue={Number(row?.threshold_percent || 80)} disabled={tagKind === "manual"} /></div>}</div>
                    <p className="meta mt8">수동 태그는 행동 조건을 적용하지 않습니다.</p>
                  </section>
                  <section className="tag-apply-scope"><h3>변경 적용 범위</h3><label className="checkline"><input type="radio" name="apply_existing" value="" defaultChecked />앞으로 발생하는 행동부터 적용</label><label className="checkline"><input type="radio" name="apply_existing" value="on" />기존 회원 기록도 재평가</label></section>
                  <p className="notice amber">조건 미리보기에는 로그인 회원의 확인 가능한 행동만 사용합니다. 기존 기록 재평가는 대상 수에 따라 반영까지 시간이 걸릴 수 있습니다.</p>
                </div>
              ) : section.key === "coupons" ? (
                <CouponFields row={row} data={data} />
              ) : section.key === "questions" ? (
                <div className="question-answer-editor"><QuestionImage key={String(row?.id)} questionId={String(row?.id)} imageId={row?.image_id}/>
                  <div className="question-answer-heading">
                    <div><h3>답변 작성</h3><p>AI 초안은 자동 등록되지 않습니다. 사실을 확인하고 내용을 검수해 주세요.</p></div>
                    <button className="btn question-ai-button" type="button" disabled={pending || questionAiPending || !row?.id} onClick={() => void generateQuestionAnswer()}>
                      {questionAiPending ? "AI 답변 생성 중…" : "✦ AI 답변 생성"}
                    </button>
                  </div>
                  <div className="field"><label htmlFor="edit-answer">답변 *</label>{control(section.fields.find((field) => field.key === "answer")!)}</div>
                  {questionAiMessage && <p className="question-ai-message" role="status" aria-live="polite">{questionAiMessage}</p>}
                  <div className="question-answer-options">
                    {section.fields.filter((field) => field.key !== "answer").map((field) => (
                      <div className="field" key={field.key}><label htmlFor={`edit-${field.key}`}>{field.label}</label>{control(field)}</div>
                    ))}
                  </div>
                </div>
              ) : section.key === "customers" && row ? null : <div className="editor-fields">
                {section.key === "missions" && <MissionTargetFields data={data} row={row} context={context} />}
                {section.fields.filter(f => section.key !== "missions" || f.key !== "lesson_id").map((f) => (
                  <div
                    className={
                      "field " +
                      ([
                        "textarea",
                        "json",
                        "blocks",
                        "image",
                        "resource",
                      ].includes(f.type || "")
                        ? "span2"
                        : "")
                    }
                    key={f.key}
                  >
                    <label htmlFor={"edit-" + f.key}>
                      {f.label}
                      {f.required ? " *" : ""}
                    </label>
                    {control(f)}
                  </div>
                ))}
              </div>}
              {section.table === "lesson_contents" && (
                <p className="meta">
                  영상 URL 또는 자료 경로 중 하나를 등록합니다.
                </p>
              )}
              {error && (
                <p className="notice" role="alert" tabIndex={-1}>
                  {error}
                </p>
              )}
            </>
          )}
        </div>
        <footer className="dialog-foot">
          {deleteMember && memberTab === "profile" && (
            <AdminButton variant="danger" disabled={pending} onClick={deleteMember}>탈퇴 요청 접수</AdminButton>
          )}
          {archive && (
            <AdminButton variant="outline" disabled={pending} onClick={archive}>{section.key === "coupons" ? "비활성화" : "보관·숨김"}</AdminButton>
          )}
          <AdminButton variant="outline" disabled={pending} onClick={requestClose}>닫기</AdminButton>
          {!section.readOnly && !(section.key === "customers" && row && memberTab !== "profile") && (
            <AdminButton variant="primary" type="submit" loading={pending}>
              {section.key === "questions" ? row?.answer ? "답변 수정" : "답변 등록" : section.key === "tags" ? "입력 내용 확인" : "저장하기"}
            </AdminButton>
          )}
        </footer>
      </form>
    </dialog>
  );
}
function Policy({ kind }: { kind: string }) {
  const key =
    kind === "refund" ? "refund" : kind === "privacy" ? "privacy" : "terms";
  const copy = defaultPolicies[key];
  return (
    <div className="wrap">
      <article className="article-detail">
        <h1>
          {key === "refund"
            ? "이용·환불 안내"
            : key === "privacy"
              ? "개인정보 처리방침"
              : "이용약관"}
        </h1>
        <div className="reading-copy mt32">{copy}</div>
      </article>
    </div>
  );
}
