import {
  date,
  money,
  number as num,
  object,
  safeUrl,
  text as t,
  type Row,
} from "@/lib/platform";
import { youtubeThumbnailUrl } from "@/lib/youtube-thumbnail";
import {
  ArrowRight,
  BookOpen,
  Download,
  FileText,
  Play,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { createElement, type ReactNode } from "react";
import type { ColumnNode } from "@/lib/os-articles";
import type { DigitalContentSection, ProductResource } from "@/lib/product-metadata";
import { catalogTitle, courseAvailability, courseSchedule } from '@/lib/course-catalog';
import catalogStyles from './course-catalog.module.css';

export function Badge({
  children,
  color = "",
}: {
  children: ReactNode;
  color?: string;
}) {
  return <span className={"badge " + color}>{children}</span>;
}
export function Empty({
  title = "등록된 내용이 없습니다.",
  children,
}: {
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <BookOpen />
      <h3>{title}</h3>
      {children && <div className="muted">{children}</div>}
    </div>
  );
}
export function Heading({
  title,
  description,
  children,
  eyebrow,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="page-head">
      <div className="between">
        <div>
          {eyebrow && <div className="eyebrow">{eyebrow}</div>}
          <h1>{title}</h1>
          {description && <p>{description}</p>}
        </div>
        {children && <div className="page-actions">{children}</div>}
      </div>
    </div>
  );
}
export function Brand() {
  return (
    <Link href="/" className="brand">
      <img className="brand-logo" src="/brandy-action-logo.png" alt="brandyaction" />
      <small>EDU</small>
    </Link>
  );
}
export function courseType(c: Row) {
  return c.category === "digital" ||
    object(c, "metadata").productType === "digital"
    ? "디지털 상품"
    : num(c, "list_price") === 0
      ? "무료 클래스"
      : "유료 클래스";
}
export function Cover({ course, catalogSchedule, defer = false }: { defer?: boolean; course: Row; catalogSchedule?: string }) {
  const type = courseType(course),
    meta = object(course, "metadata"),
    image = safeUrl(meta.thumbnailUrl || meta.thumbnail_url);
  return (
    <div
      className={
        "cover " + (catalogSchedule !== undefined && !image ? catalogStyles.fallback + ' ' : '') + (image ? "has-image " : "") +
        (type === "무료 클래스"
          ? "red"
          : type === "디지털 상품"
            ? "sand"
            : "dark")
      }
    >
      {image ? (
        <img
          className="course-cover-image"
          loading={defer ? "lazy" : "eager"} decoding="async"
          src={image}
          alt={t(course, "title")}
        />
      ) : (
        <>
          <span className="cover-label">
            {type === "무료 클래스"
              ? "FREE CLASS"
              : type === "디지털 상품"
                ? "WORK TOOLKIT / DIGITAL"
                : "AI MARKETING / CLASS"}
          </span>
          <strong>{catalogSchedule === undefined ? t(course, "title") : catalogSchedule || (type === '디지털 상품' ? '내 업무를 위한 도구' : '다음 배움을 만나보세요')}</strong>
          <div className="cover-bottom">
            <span>BRANDYACTION EDU</span>
            <ArrowRight />
          </div>
          <span className="cover-line" aria-hidden="true" />
        </>
      )}
    </div>
  );
}
export function CourseCard({ course, cohorts = [], now, defer = false }: { defer?: boolean; course: Row; cohorts?: Row[]; now?: number }) {
  const availability = courseAvailability(course, cohorts, now);
  const schedule = courseSchedule(course, cohorts, now);
  const closed = availability.state === 'closed';
  return (
    <Link className={`course-card ${catalogStyles.card} ${closed ? catalogStyles.closed : ''}`} href={"/classes/" + t(course, "slug")}>
      <Cover course={course} catalogSchedule={schedule} defer={defer} />
      <div className="card-body">
        <div className="flex gap8" style={{flexWrap: 'wrap'}}>
          <span className={`${catalogStyles.status} ${availability.state === 'open' ? catalogStyles.open : ''}`}>{availability.label}</span>
          <Badge color={num(course, "list_price") === 0 ? "red" : ""}>
            {courseType(course)}
          </Badge>
          {t(course, "duration_label") && (
            <Badge>{t(course, "duration_label")}</Badge>
          )}
        </div>
        <h3>{catalogTitle(course)}</h3>
        {t(course, 'summary') && <p>{t(course, 'summary')}</p>}
        {schedule && <span className={catalogStyles.schedule}>{schedule}</span>}
        <div className="card-price">
          <span>{closed ? '다음 모집 준비 중' : num(course, "list_price") === 0
            ? "무료"
            : money(num(course, "list_price"))}</span>
          <span className={catalogStyles.cta}>자세히 보기 <ArrowRight className="arrow" /></span>
        </div>
      </div>
    </Link>
  );
}
export function ArticleCard({ article, defer = false }: { article: Row; defer?: boolean }) {
  const thumbnail = safeUrl(
    article.cover_image_url ||
      article.cover_image_path ||
      article.thumbnail_image_url,
  );
  return (
    <Link className="article-card" href={"/articles/" + t(article, "slug")}>
      <div className="article-thumbnail">
        {thumbnail ? (
          <img src={thumbnail} loading={defer ? "lazy" : "eager"} decoding="async" alt={t(article, "cover_image_alt") || t(article, "title")} />
        ) : (
          <span>BRANDYACTION EDU</span>
        )}
      </div>
      <h3>{t(article, "title")}</h3>
      <p className="muted">{t(article, "summary")}</p>
      <span className="meta">
        {date(article.published_at)} <ArrowRight />
      </span>
    </Link>
  );
}
export function Story({ story }: { story: Row }) {
  const thumbnail = safeUrl(story.thumbnail_url) || youtubeThumbnailUrl(safeUrl(story.video_url));
  return (
    <article className="story-card">
      <div className="story-card-cover">
        {thumbnail ? <Image src={thumbnail} alt="" width={640} height={360} sizes="(max-width: 680px) 82vw, (max-width: 900px) 50vw, 33vw" unoptimized /> : <span>BRANDYACTION EDU</span>}
      </div>
      <Badge>개인 실행 사례</Badge>
      <blockquote>“{t(story, "title")}”</blockquote>
      <p>{t(story, "description")}</p>
      <p className="meta">개인 사례이며 결과는 사람마다 다릅니다.</p>
      <div className="who mt24">
        <span className="avatar">
          {t(story, "reviewer_name").slice(0, 1) || <UserRound />}
        </span>
        <span>
          <b>{t(story, "reviewer_name")}</b> · {t(story, "reviewer_role")}
        </span>
      </div>
      {safeUrl(story.video_url) && (
        <a
          className="link mt16"
          href={safeUrl(story.video_url)}
          target="_blank"
          rel="noreferrer"
        >
          이야기 영상 보기 <ArrowRight />
        </a>
      )}
    </article>
  );
}
export function Video({ url }: { url: string }) {
  let embed = "";
  try {
    const u = new URL(url);
    const id =
      u.hostname === "youtu.be"
        ? u.pathname.slice(1)
        : u.hostname === "youtube.com" || u.hostname.endsWith(".youtube.com")
          ? u.searchParams.get("v") || u.pathname.split("/").pop()
          : null;
    if (id && /^[\w-]{11}$/.test(id))
      embed = "https://www.youtube-nocookie.com/embed/" + id;
    else if (u.hostname === "vimeo.com" && /^\/\d+$/.test(u.pathname))
      embed = "https://player.vimeo.com/video" + u.pathname;
  } catch {}
  return embed ? (
    <iframe
      className="real-video"
      src={embed}
      title="강의 영상"
      allow="fullscreen; picture-in-picture"
      allowFullScreen
    />
  ) : /\.(mp4|webm)(\?|$)/i.test(url) ? (
    <video className="real-video" src={safeUrl(url)} controls />
  ) : safeUrl(url) ? (
    <a className="btn" href={safeUrl(url)} target="_blank" rel="noreferrer">
      <Play />
      영상 열기
    </a>
  ) : null;
}
const REACT_ATTRS: Record<string, string> = { class: "className", colspan: "colSpan", rowspan: "rowSpan", allowfullscreen: "allowFullScreen", referrerpolicy: "referrerPolicy" };
function columnNodes(nodes: ColumnNode[]): ReactNode[] {
  return nodes.map((node, i) => {
    if (typeof node === "string") return node;
    const [tag, attrs, children] = node, props: Record<string, unknown> = { key: i };
    for (const [name, value] of Object.entries(attrs)) {
      const key = REACT_ATTRS[name.toLowerCase()] ?? (/^(aria|data)-/.test(name) ? name : name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()));
      props[key] = key === "allowFullScreen" ? true : value;
    }
    return createElement(tag, props, ...columnNodes(children));
  });
}
export function Blocks({ value }: { value: unknown }) {
  return (
    <div className="article-body">
      {(Array.isArray(value) ? value : []).map((b, i) => {
        const content = String(b.text || b.content || b.body || "");
        return b.type === "html" ? (
          // OS 칼럼: allow-listed nodes from the server (lib/public-platform-data.ts), drawn as React elements.
          <div key={i} className="os-column">{columnNodes(Array.isArray(b.nodes) ? b.nodes : [])}</div>
        ) : b.type === "heading" ? (
          <h2 key={i}>{content}</h2>
        ) : b.type === "image" && safeUrl(b.url || b.src) ? (
          <img
            key={i}
            src={safeUrl(b.url || b.src)}
            alt={String(b.alt || "")}
          />
        ) : b.type === "video" ? (
          <Video key={i} url={String(b.url || "")} />
        ) : (
          <p key={i}>{content}</p>
        );
      })}
    </div>
  );
}
export function ResourceRow({ content }: { content: Row }) {
  return (
    <div className="resource-row">
      <div className="file-icon">
        <FileText />
      </div>
      <div className="resource-text">
        <b>{t(content, "resource_name") || "학습 자료"}</b>
        <small>수강 권한 확인 후 다운로드</small>
      </div>
      <a
        className="btn small"
        aria-label={`${t(content, "resource_name") || "학습 자료"} 다운로드`}
        href={
          "/api/platform/resource?lesson=" +
          encodeURIComponent(t(content, "lesson_id"))
        }
      >
        <Download />
        다운로드
      </a>
    </div>
  );
}
const resourceScopeLabels = { public: "누구나 다운로드", authenticated: "로그인 후 다운로드", enrolled: "신청 완료 회원 전용", purchaser: "구매자 전용" };
export function ProductResourceRow({ resource, courseId }: { resource: ProductResource; courseId: string }) {
  return <div className="resource-row">
    <div className="file-icon"><FileText /></div>
    <div className="resource-text"><b>{resource.name}</b><small>{resourceScopeLabels[resource.scope]}</small></div>
    <a className="btn small" aria-label={`${resource.name} 다운로드`} href={"/api/platform/resource?course=" + encodeURIComponent(courseId) + "&resource=" + encodeURIComponent(resource.id)}><Download />다운로드</a>
  </div>;
}
export function DigitalContentOutline({ sections, courseId, accessible = false }: { sections: DigitalContentSection[]; courseId: string; accessible?: boolean }) {
  const total = sections.reduce((sum, section) => sum + section.items.length, 0);
  if (!sections.length) return null;
  return <div className="digital-content-outline"><div className="digital-content-summary"><b>콘텐츠 구성</b><span><Play /> 동영상 {sections.flatMap(section => section.items).filter(item => item.type === "video").length}개</span><span><FileText /> 디지털 상품 {sections.flatMap(section => section.items).filter(item => item.type === "file").length}개</span><small>총 {total}개</small></div>{sections.map(section => <details className="accordion" key={section.id} open><summary>{section.title}</summary>{section.items.map(item => <div className="lesson-line digital-content-line" key={item.id}>{item.type === "video" ? <Play aria-hidden="true" /> : <FileText aria-hidden="true" />}<div><b>{item.title}</b>{item.body && <small>{item.body}</small>}</div><span className="spacer" />{item.durationLabel && <small>{item.durationLabel}</small>}{accessible && (item.type === "file" ? <a className="btn small" aria-label={`${item.title} 다운로드`} href={`/api/platform/resource?course=${encodeURIComponent(courseId)}&resource=${encodeURIComponent(item.resourceId)}`}><Download />다운로드</a> : <a className="btn small" href={`/api/platform/resource?course=${encodeURIComponent(courseId)}&content=${encodeURIComponent(item.id)}`} target="_blank" rel="noreferrer"><Play />재생</a>)}</div>)}</details>)}</div>;
}
