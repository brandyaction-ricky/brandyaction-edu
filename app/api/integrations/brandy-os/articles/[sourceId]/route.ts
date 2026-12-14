import { parseOsArticle, readOsBody, upsertOsArticle } from '@/lib/os-articles';
import { osArticleRoute } from '@/lib/os-articles-server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// BrandyAction OS → EDU 칼럼 임시 글: create or replace the column keyed by the OS source id; its status stays as it was.
export const PUT = osArticleRoute(async ({ request, sourceId, repo, siteUrl }) =>
  upsertOsArticle({ sourceId, input: parseOsArticle(await readOsBody(request)), repo, siteUrl }));
