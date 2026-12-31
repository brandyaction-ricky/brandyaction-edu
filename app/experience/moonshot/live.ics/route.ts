import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

export const dynamic = 'force-static';

export async function GET() {
  const calendar = await readFile(join(process.cwd(), 'app/experience/moonshot/live-0119.ics'), 'utf8');
  return new Response(calendar.replace(/\r?\n/g, '\r\n'), {headers: {
    'Content-Type': 'text/calendar; charset=utf-8',
    'Content-Disposition': 'inline; filename="live-0119.ics"',
    'X-Robots-Tag': 'noindex',
  }});
}
