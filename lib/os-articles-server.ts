import { createAdminClient } from '@/lib/supabase/admin';
import { checkOsArticleAuth, OsArticleError, parseSourceId, type ArticleRow, type OsArticleRepo } from '@/lib/os-articles';

const COLUMNS = 'id,slug,status,published_at,os_source_id';
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' } });

function articleRepo(db: ReturnType<typeof createAdminClient>): OsArticleRepo {
  const one = async (query: PromiseLike<{ data: unknown; error: unknown }>) => {
    const { data, error } = await query;
    if (error) throw error;
    return data as ArticleRow | null;
  };
  return {
    findBySource: source => one(db.from('articles').select(COLUMNS).eq('os_source_id', source).maybeSingle()),
    findBySlug: slug => one(db.from('articles').select(COLUMNS).eq('slug', slug).maybeSingle()),
    categoryId: async name => (await db.from('article_categories').select('id').eq('name', name).limit(1).maybeSingle()).data?.id ?? null,
    insert: async row => (await one(db.from('articles').insert(row).select(COLUMNS).single()))!,
    update: async (id, patch) => (await one(db.from('articles').update(patch).eq('id', id).select(COLUMNS).single()))!,
    store: async (path, data, mime) => {
      const bucket = db.storage.from('article-assets');
      const { error } = await bucket.upload(path, data, { contentType: mime, upsert: true, cacheControl: '31536000' });
      if (error) throw error;
      return bucket.getPublicUrl(path).data.publicUrl;
    },
  };
}

/** The OS column routes: key first, then { data } or { message } (the shape the OS reads, as MYIN answers). */
export function osArticleRoute(run: (input: { request: Request; sourceId: string; repo: OsArticleRepo; siteUrl: string }) => Promise<unknown>) {
  return async (request: Request, context: { params: Promise<{ sourceId: string }> }) => {
    try {
      checkOsArticleAuth(request.headers);
      const sourceId = parseSourceId((await context.params).sourceId);
      return reply({ data: await run({ request, sourceId, repo: articleRepo(createAdminClient()), siteUrl: new URL(request.url).origin }) });
    } catch (error) {
      if (error instanceof OsArticleError) return reply({ message: error.message }, error.status);
      // Neither the key nor database errors enter responses.
      console.error('[brandy-os articles]', (error as { code?: string })?.code || (error as Error)?.name);
      return reply({ message: '칼럼을 저장하지 못했어요. 잠시 뒤 다시 해 주세요.' }, 503);
    }
  };
}
