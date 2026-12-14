import { publishOsArticle, readOsBody } from '@/lib/os-articles';
import { osArticleRoute } from '@/lib/os-articles-server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// The OS 공개하기 / 비공개 button for a column it sent.
export const POST = osArticleRoute(async ({ request, sourceId, repo, siteUrl }) =>
  publishOsArticle({ sourceId, published: ((await readOsBody(request)) as { published?: unknown } | null)?.published, repo, siteUrl }));
