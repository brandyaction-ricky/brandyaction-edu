import { createHash, timingSafeEqual } from 'node:crypto';
import { parseFragment } from 'parse5';

// BrandyAction OS SEO 칼럼 → EDU 아티클 (owner 2026-12-14: 「베이직한 마케팅 이야기」 칼럼은 브랜디에듀에): the same contract as the
// MYIN shop's /api/integrations/brandy-os/articles. The column is one html block in content_blocks; its images go to article-assets.
// The whole request stays under 4 MB because Vercel refuses bodies over 4.5 MB before this code runs.
export const OS_ARTICLE_LIMITS = { bodyBytes: 4 * 1024 * 1024, htmlBytes: 200 * 1024, jsonLdBytes: 100 * 1024, images: 8, imageBytes: 3 * 1024 * 1024 };
const SOURCE_ID = /^[a-z0-9][a-z0-9-]{7,79}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{1,79}$/;
const IMAGE_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const IMAGE_REF = /myin-image:([A-Za-z0-9][A-Za-z0-9._-]{0,63})/g;
const IMAGE_TYPES: Record<string, { ext: string; magic: (b: Buffer) => boolean }> = {
  'image/png': { ext: 'png', magic: b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/jpeg': { ext: 'jpg', magic: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/webp': { ext: 'webp', magic: b => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
};
const YOUTUBE_EMBED = /^https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/[A-Za-z0-9_-]/;

export class OsArticleError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
const fail = (status: number, message: string): never => { throw new OsArticleError(message, status); };
const digest = (value: string) => createHash('sha256').update(value).digest();
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Server-to-server only, as /api/integrations/brandy-os/links: 503 (not set up) is told apart from 401 (wrong key). */
export function checkOsArticleAuth(headers: Headers, secret = process.env.EDU_OS_ARTICLE_SECRET?.trim()) {
  if (!secret || secret.length < 32) fail(503, '에듀 쪽 칼럼 연결 설정이 아직 없어요.');
  if (headers.has('origin')) fail(403, '서버끼리만 쓸 수 있어요.');
  const token = /^Bearer (\S{1,512})$/.exec(headers.get('authorization') || '')?.[1];
  if (!token || !timingSafeEqual(digest(token), digest(secret!))) fail(401, '연결 키가 맞지 않아요.');
}

export const parseSourceId = (value: unknown) =>
  typeof value === 'string' && SOURCE_ID.test(value) ? value : fail(422, '칼럼 ID는 영문 소문자·숫자·하이픈 8~80자예요.');

export async function readOsBody(request: Request): Promise<unknown> {
  if (Number(request.headers.get('content-length') || 0) > OS_ARTICLE_LIMITS.bodyBytes) fail(413, '한 번에 보내는 칼럼은 4MB 이하여야 해요.');
  const raw = Buffer.from(await request.arrayBuffer());
  if (!raw.length) fail(422, '요청 본문이 비어 있어요.');
  if (raw.length > OS_ARTICLE_LIMITS.bodyBytes) fail(413, '한 번에 보내는 칼럼은 4MB 이하여야 해요.');
  try { return JSON.parse(raw.toString('utf8')); } catch { return fail(422, '요청 본문이 JSON 형식이 아니에요.'); }
}

export type OsImage = { key: string; mime: string; ext: string; data: Buffer };
export type OsArticleInput = { slug: string; title: string; excerpt: string; category: string; html: string; jsonLd: Record<string, unknown>[]; images: OsImage[]; coverKey: string | null };

export function parseOsArticle(value: unknown): OsArticleInput {
  const body = isObject(value) ? value : fail(422, '요청 본문은 JSON 객체여야 해요.');
  const text = (v: unknown, min: number, max: number, message: string) =>
    typeof v === 'string' && v.trim().length >= min && v.trim().length <= max ? v.trim() : fail(422, message);
  const slug = text(body.slug, 2, 80, 'slug는 영문 소문자·숫자·하이픈 2~80자예요.');
  if (!SLUG.test(slug)) fail(422, 'slug는 영문 소문자·숫자·하이픈 2~80자예요.');
  const title = text(body.title, 1, 160, '제목은 1~160자예요.');
  const excerpt = body.excerpt === undefined ? '' : text(body.excerpt, 0, 500, '요약(excerpt)은 500자 이하예요.');
  const category = text(body.category, 1, 40, '카테고리는 1~40자예요.');
  if (typeof body.html !== 'string' || !body.html.trim() || Buffer.byteLength(body.html) > OS_ARTICLE_LIMITS.htmlBytes) fail(422, '본문 html은 비어 있지 않은 200KB 이하 문자열이에요.');
  const ld = body.jsonLd === undefined || body.jsonLd === null ? [] : Array.isArray(body.jsonLd) ? body.jsonLd : [body.jsonLd];
  if (!ld.every(isObject) || Buffer.byteLength(JSON.stringify(ld)) > OS_ARTICLE_LIMITS.jsonLdBytes) fail(422, 'jsonLd는 schema.org 객체(또는 그 배열, 100KB 이하)예요.');
  const list = body.images === undefined ? [] : body.images;
  if (!Array.isArray(list) || list.length > OS_ARTICLE_LIMITS.images) fail(422, '이미지는 8개까지 보낼 수 있어요.');
  const images = (list as unknown[]).map(image => {
    const key = isObject(image) && typeof image.key === 'string' && IMAGE_KEY.test(image.key) ? image.key : fail(422, '이미지 key는 영문·숫자·._- 64자 이내예요.');
    const mime = String((image as Record<string, unknown>).mime), type = IMAGE_TYPES[mime] ?? fail(422, `이미지 ${key}의 형식은 png·jpeg·webp만 돼요.`);
    const base64 = typeof (image as Record<string, unknown>).base64 === 'string' ? String((image as Record<string, unknown>).base64).replace(/\s/g, '') : '';
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) fail(422, `이미지 ${key}의 base64가 올바르지 않아요.`);
    const data = Buffer.from(base64, 'base64');
    if (data.length > OS_ARTICLE_LIMITS.imageBytes) fail(422, `이미지 ${key}는 3MB 이하여야 해요.`);
    if (!type.magic(data)) fail(422, `이미지 ${key}의 내용이 ${mime} 파일이 아니에요.`);
    return { key, mime, ext: type.ext, data };
  });
  const keys = new Set(images.map(image => image.key));
  if (keys.size !== images.length) fail(422, '이미지 key가 겹쳐요.');
  const coverKey = body.coverKey === undefined || body.coverKey === null ? null : String(body.coverKey);
  if (coverKey !== null && !keys.has(coverKey)) fail(422, 'coverKey가 images에 없어요.');
  for (const [, key] of `${body.html}${JSON.stringify(ld)}`.matchAll(IMAGE_REF)) if (!keys.has(key)) fail(422, `본문이 가리키는 이미지 ${key}가 images에 없어요.`);
  return { slug, title, excerpt, category, html: body.html as string, jsonLd: ld as Record<string, unknown>[], images, coverKey };
}

// ── The column markup as readers may see it: an allow-list rebuilt from the parse tree (every text and attribute re-escaped).
const SVG_TAGS = ['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'defs', 'marker', 'lineargradient', 'radialgradient', 'stop'];
const SVG_ATTRS = new Set(['viewbox', 'preserveaspectratio', 'xmlns', 'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'dx', 'dy', 'd', 'points',
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'opacity', 'transform',
  'font-size', 'font-weight', 'font-family', 'text-anchor', 'dominant-baseline', 'marker-start', 'marker-end', 'markerwidth', 'markerheight', 'markerunits', 'refx', 'refy', 'orient',
  'offset', 'stop-color', 'stop-opacity', 'gradientunits', 'role', 'aria-label', 'aria-hidden']);
const TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'a', 'strong', 'b', 'em', 'i', 'u', 's', 'mark', 'small', 'sub', 'sup', 'code',
  'blockquote', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'figure', 'figcaption', 'img', 'div', 'span', 'section', 'article', 'nav', 'aside', 'header', 'footer',
  'details', 'summary', 'iframe', ...SVG_TAGS]);
const ATTRS: Record<string, Set<string>> = {
  a: new Set(['href', 'title']), img: new Set(['src', 'alt', 'width', 'height', 'loading']), th: new Set(['colspan', 'rowspan', 'scope']), td: new Set(['colspan', 'rowspan']),
  iframe: new Set(['src', 'title', 'allow', 'allowfullscreen', 'loading', 'referrerpolicy', 'width', 'height']), ...Object.fromEntries(SVG_TAGS.map(tag => [tag, SVG_ATTRS])),
};
// Whole subtrees that never show (their text included); any other unknown tag is unwrapped and keeps its children.
const DROP = new Set(['script', 'style', 'textarea', 'option', 'select', 'noscript', 'title', 'template', 'object', 'embed', 'form', 'button', 'input', 'head', 'math']);
const VOID = new Set(['br', 'hr', 'img']);
const TABLE_PARTS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr']);
const escText = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (value: string) => escText(value).replace(/"/g, '&quot;');
type Parsed = { nodeName: string; tagName?: string; value?: string; attrs?: { name: string; value: string }[]; childNodes?: Parsed[] };
/** A column as plain data: text, or [tag, attributes, children]. The page draws it with React, never as an HTML string. */
export type ColumnNode = string | [string, Record<string, string>, ColumnNode[]];

export function columnTree(html: string): ColumnNode[] {
  const visit = (node: Parsed): ColumnNode[] => {
    if (node.nodeName === '#text') return node.value ? [node.value] : [];
    if (!node.tagName) return [];
    const tag = node.tagName, lower = tag.toLowerCase(), inner = () => (node.childNodes || []).flatMap(visit)
      .filter(child => !(TABLE_PARTS.has(lower) && typeof child === 'string' && !child.trim()));
    if (DROP.has(lower)) return [];
    if (!TAGS.has(lower)) return inner();
    const attrs: Record<string, string> = {};
    for (const { name, value } of node.attrs || []) {
      const key = name.toLowerCase();
      if (key !== 'class' && key !== 'id' && !ATTRS[lower]?.has(key)) continue;
      if (key === 'href' && !/^(?:https?:\/\/|mailto:|#)/i.test(value.trim())) continue;
      attrs[name] = value;
    }
    if (lower === 'img' && !/^https:\/\//i.test(attrs.src?.trim() || '')) return [];
    if (lower === 'iframe' && !YOUTUBE_EMBED.test(attrs.src?.trim() || '')) return [];
    if (lower === 'a' && /^https?:/i.test(attrs.href?.trim() || '')) Object.assign(attrs, { target: '_blank', rel: 'noopener noreferrer' });
    return [[tag, attrs, VOID.has(lower) || lower === 'iframe' ? [] : inner()]];
  };
  return (parseFragment(html) as unknown as Parsed).childNodes!.flatMap(visit);
}

/** The stored copy of a column: the same allow-list, written back as markup (every text and attribute re-escaped). */
export function sanitizeColumnHtml(html: string): string {
  const write = (node: ColumnNode): string => {
    if (typeof node === 'string') return escText(node);
    const [tag, attrs, children] = node, open = `<${tag}${Object.entries(attrs).map(([name, value]) => ` ${name}="${escAttr(value)}"`).join('')}>`;
    return VOID.has(tag.toLowerCase()) ? open : `${open}${children.map(write).join('')}</${tag}>`;
  };
  return columnTree(html).map(write).join('');
}

/** Article rows as the OS sees them: the site's draft/hidden states are "draft" to it. */
export type ArticleRow = { id: string; slug: string; status: string; published_at: string | null; os_source_id?: string | null };
export type OsArticleRepo = {
  findBySource(source: string): Promise<ArticleRow | null>;
  findBySlug(slug: string): Promise<ArticleRow | null>;
  categoryId(name: string): Promise<string | null>;
  insert(row: Record<string, unknown>): Promise<ArticleRow>;
  update(id: string, patch: Record<string, unknown>): Promise<ArticleRow>;
  store(path: string, data: Buffer, mime: string): Promise<string>;
};
export const osArticleView = (row: ArticleRow, siteUrl: string) => {
  const status = row.status === 'published' ? 'published' as const : 'draft' as const;
  return { id: row.id, slug: row.slug, status, url: `${siteUrl}/articles/${row.slug}`, publishedAt: status === 'published' ? row.published_at : null };
};
const slugTaken = (error: unknown): never => {
  if ((error as { code?: string })?.code === '23505') fail(409, '이 slug는 다른 아티클이 쓰고 있어요. slug를 바꿔 주세요.');
  throw error;
};

/** A repeat send replaces the content and never touches status, so a published column stays published. */
export async function upsertOsArticle({ sourceId, input, repo, siteUrl }: { sourceId: string; input: OsArticleInput; repo: OsArticleRepo; siteUrl: string }) {
  const [existing, owner] = await Promise.all([repo.findBySource(sourceId), repo.findBySlug(input.slug)]);
  if (owner && owner.os_source_id !== sourceId) fail(409, '이 slug는 다른 아티클이 쓰고 있어요. slug를 바꿔 주세요.');
  // Content-addressed paths: an unchanged image overwrites itself, a changed one gets a new address (no stale CDN copy).
  // ponytail: images a later send no longer uses stay in the bucket; sweep os/<sourceId>/ if storage size matters.
  const urls: Record<string, string> = Object.fromEntries(await Promise.all(input.images.map(async image => [image.key,
    await repo.store(`os/${sourceId}/${createHash('sha256').update(image.data).digest('hex').slice(0, 32)}.${image.ext}`, image.data, image.mime)])));
  const html = sanitizeColumnHtml(input.html.replace(IMAGE_REF, (_, key: string) => urls[key]));
  const jsonLd = JSON.parse(JSON.stringify(input.jsonLd).replace(IMAGE_REF, (_, key: string) => JSON.stringify(urls[key]).slice(1, -1)));
  const fields = { slug: input.slug, title: input.title, summary: input.excerpt || null, seo_title: input.title, seo_description: input.excerpt || null,
    category_id: await repo.categoryId(input.category), content_type: 'column', cover_image_path: input.coverKey ? urls[input.coverKey] : null,
    cover_image_alt: input.coverKey ? input.title : null, content_blocks: [{ type: 'html', html, jsonLd }] };
  const row = await (existing ? repo.update(existing.id, fields) : repo.insert({ ...fields, os_source_id: sourceId, status: 'draft' })).catch(slugTaken);
  return osArticleView(row, siteUrl);
}

export async function publishOsArticle({ sourceId, published, repo, siteUrl }: { sourceId: string; published: unknown; repo: OsArticleRepo; siteUrl: string }) {
  if (typeof published !== 'boolean') fail(422, 'published는 true 또는 false예요.');
  const row = (await repo.findBySource(sourceId)) ?? fail(404, '에듀에 아직 없는 칼럼이에요. 먼저 임시 글로 보내 주세요.');
  // Publishing again keeps the first publish date (the article's date for readers and search engines).
  const next = published === (row.status === 'published') ? row
    : await repo.update(row.id, { status: published ? 'published' : 'draft', published_at: published ? new Date().toISOString() : null });
  return osArticleView(next, siteUrl);
}
