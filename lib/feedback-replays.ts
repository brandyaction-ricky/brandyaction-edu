export type ReplaySummary = {
  id: string;
  live_date: string;
  title: string;
  topic: string;
  minutes: number | null;
};
export type Replay = ReplaySummary & { video_url: string };
export type ManagedReplay = Replay & { published: boolean; revision: string };
export const replayPageSize = 10;
export const replayLinkHelp = '유튜브, Vimeo 또는 줌 녹화본의 https 링크를 입력해 주세요.';

export function replayVideo(link: string) {
  if (!link || !link.startsWith('https://') || link.length > 2048 || /[\s\\]/.test(link)) return null;
  let url: URL;
  try { url = new URL(link); } catch { return null; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
  const host = url.hostname;
  const path = url.pathname.replace(/\/$/, '');
  if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com'].includes(host)) {
    const id = host === 'youtu.be' ? path.slice(1)
      : path === '/watch' ? url.searchParams.get('v') : path.match(/^\/(?:embed|live|shorts)\/([\w-]+)$/)?.[1];
    if (!id || !/^[\w-]{11}$/.test(id)) return null;
    return { provider: '유튜브', src: 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&playsinline=1' };
  }
  if (['vimeo.com','www.vimeo.com','player.vimeo.com'].includes(host)) {
    const video = path.match(/^\/(?:video\/)?(\d+)(?:\/([a-zA-Z0-9]+))?$/);
    if (!video) return null;
    const hash = video[2] ?? url.searchParams.get('h');
    if (hash && !/^[a-zA-Z0-9]+$/.test(hash)) return null;
    return { provider: 'Vimeo', src: 'https://player.vimeo.com/video/' + video[1] + '?' + (hash ? 'h=' + hash + '&' : '') + 'autoplay=1&playsinline=1' };
  }
  if (/^(?:[a-z0-9-]+\.)*zoom\.(us|com)$/.test(host) && /^\/rec\/(?:share|play)\/[\w.-]+$/.test(path)) {
    return { provider: '줌', src: url.href };
  }
  return null;
}

export function replayMeta(item: ReplaySummary) {
  const [, month, day] = item.live_date.split('-');
  const n = item.minutes ?? 0;
  const duration = [n >= 60 && Math.floor(n / 60) + '시간', n % 60 && n % 60 + '분'].filter(Boolean).join(' ');
  return [Number(month) + '월 ' + Number(day) + '일', duration].filter(Boolean).join(' · ');
}

export function replayFields(input: Record<string, unknown>) {
  const field = (name: string) => typeof input[name] === 'string' ? input[name].trim() : '';
  const live_date = field('live_date'), title = field('title'), topic = field('topic'), video_url = field('video_url');
  const { minutes, published } = input;
  const date = new Date(live_date);
  if (live_date.startsWith('0000') || !/^\d{4}-\d{2}-\d{2}$/.test(live_date) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== live_date)
    return '라이브 날짜를 확인해 주세요.';
  if (!title || title.length > 120 || topic.length > 200) return '제목은 1~120자, 주제는 200자 이내로 입력해 주세요.';
  if (!replayVideo(video_url)) return replayLinkHelp;
  if (minutes !== null && (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1 || minutes > 5999))
    return '재생 시간을 확인해 주세요.';
  if (typeof published !== 'boolean') return '공개 상태를 선택해 주세요.';
  if (published && input.reviewed !== true) return '비공개 정보가 가려졌는지 확인해 주세요.';
  return { title, topic, live_date, video_url, minutes, published };
}
