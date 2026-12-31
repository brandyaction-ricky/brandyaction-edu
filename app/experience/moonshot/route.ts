import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

export const dynamic = 'force-static';

// Serve the supplied document without the member layout, tracking or client hydration.
export async function GET() {
  const html = await readFile(join(process.cwd(), 'app/experience/moonshot/applicants.html'), 'utf8');
  return new Response(html, {headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'X-Robots-Tag': 'noindex, nofollow',
  }});
}
