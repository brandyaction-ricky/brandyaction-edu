import sharp from 'sharp';
import { createAdminClient } from '@/lib/supabase/admin';
import { forumActor, forumCall } from '@/features/edu-community/access';
import { hubError, hubFail, hubId, hubReply } from '@/lib/question-hub-server';

const bucket = 'edu-board-photos';
export async function GET(request: Request) {
  try {
    const actor = await forumActor(),
      params = new URL(request.url).searchParams;
    const db = createAdminClient();
    const key = await db.rpc('edu_forum_photo', {
      p_actor: actor.id,
      p_post: hubId(params.get('post')),
      p_slot: Number(params.get('slot')),
      p_revision: Number(params.get('revision')),
    });
    if (key.error) throw key.error;
    if (!key.data) hubFail('사진을 찾을 수 없습니다.', 404);
    const file = await db.storage.from(bucket).download(key.data);
    if (file.error) throw file.error;
    return new Response(file.data, {
      headers: {
        'Content-Type': 'image/webp',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
        Vary: 'Cookie',
      },
    });
  } catch (error) {
    return hubError(error);
  }
}
export async function POST(request: Request) {
  try {
    const actor = await forumActor(),
      url = new URL(request.url);
    if (request.headers.get('origin') !== url.origin) hubFail('허용되지 않은 요청입니다.', 403);
    await forumCall(actor.id, 'read', { mode: 'upload', board: url.searchParams.get('board') });
    const max = 4 * 1024 * 1024;
    if (Number(request.headers.get('content-length')) > max) hubFail('사진 한 장당 4MB까지 올릴 수 있어요.');
    const reader = request.body?.getReader();
    if (!reader) hubFail('사진을 선택해 주세요.');
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) {
        await reader.cancel();
        hubFail('사진 한 장당 4MB까지 올릴 수 있어요.');
      }
      parts.push(value);
    }
    let image: Buffer;
    try {
      const source = sharp(Buffer.concat(parts), { limitInputPixels: 24000000 });
      if (!['jpeg', 'png', 'webp'].includes((await source.metadata()).format)) throw Error();
      image = await source
        .rotate()
        .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
    } catch {
      hubFail('JPG, PNG, WebP 사진 파일을 확인해 주세요.');
    }
    if (image.length > 2097152) hubFail('더 작은 사진을 선택해 주세요.');
    const id = crypto.randomUUID();
    const { error } = await createAdminClient()
      .storage.from(bucket)
      .upload(actor.id + '/' + id + '.webp', image, { contentType: 'image/webp', upsert: false });
    if (error) throw error;
    return hubReply({ id });
  } catch (error) {
    return hubError(error);
  }
}
