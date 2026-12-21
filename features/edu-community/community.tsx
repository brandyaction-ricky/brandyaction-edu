'use client';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, MessageCircle, PenLine, Pin, Search } from 'lucide-react';
import { QuestionHub } from '@/app/ui/final/question-hub';
import { api, grades, message, useRead, type Menu, type MenuBoard, type Post, type Payload } from './common';
import s from './forum.module.css';

function Wait({ error, retry }: { error?: string; retry: () => void }) {
  return error ? (
    <p role="alert">
      {error} <button onClick={retry}>다시 시도</button>
    </p>
  ) : (
    <p role="status">불러오는 중…</p>
  );
}
function boardUrl(board: string, post?: string) {
  return '/community?' + new URLSearchParams({ board, ...(post ? { post } : {}) });
}
export function Community() {
  const params = useSearchParams();
  const menu = useRead<Menu>('?mode=menu');
  const data = menu.data;
  const board =
    data?.boards.find((b) => b.id === params.get('board')) ??
    (!params.has('board') ? data?.boards[0] : undefined);
  const post = params.get('post') || '';
  return (
    <main className="edu-front">
      <div className={s.wrap}>
        <div className={s.bar}>
          <Link href="/my">
            <ArrowLeft size={16} />
            마이페이지
          </Link>
          {data?.grade === 'admin' && <Link href="/admin/community">게시판 관리</Link>}
        </div>
        <header className={s.bar}>
          <h1>커뮤니티</h1>
          <div className={s.row}>
            <Link href="/my/questions?view=mine">내 질문</Link>
            <Link href="/my/questions?view=general">1:1 문의</Link>
          </div>
        </header>
        {!data ? (
          <Wait {...menu} />
        ) : (
          <>
            <nav aria-label="게시판" className={s.tabs}>
              {data.boards.map((b) => (
                <Link key={b.id} aria-current={b.id === board?.id ? 'page' : undefined} href={boardUrl(b.id)}>
                  {b.name}
                </Link>
              ))}
            </nav>
            {!board ? (
              <p role="alert">이용할 수 없는 게시판입니다. 다른 게시판을 선택해 주세요.</p>
            ) : board.id === 'questions' ? (
              <section>
                {['admin', 'mentor'].includes(data.grade) ? (
                  <Link href="/admin/questions" className={s.primary}>
                    질문함에서 수강생 질문 확인하기
                  </Link>
                ) : (
                  <QuestionHub boardAccess={board.can_write ? 'write' : 'read'} />
                )}
              </section>
            ) : (
              <Board key={board.id + post} menu={data} board={board} target={post} />
            )}
          </>
        )}
      </div>
    </main>
  );
}
const date = (iso: string) => new Date(iso).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' });
function photo(post: Post, i: number) {
  return '/api/community/photos?post=' + post.id + '&slot=' + i + '&revision=' + post.revision;
}
function Labels({ post: p }: { post: Post }) {
  return (
    <span className={s.meta}>
      {p.pinned && (
        <strong>
          <Pin size={14} />
          고정
        </strong>
      )}
      {p.brand && (
        <>
          <strong>광고</strong> {p.brand}
        </>
      )}
      {p.state !== 'published' && <strong>{p.state === 'pending' ? '승인 대기' : '숨김'}</strong>}
      {p.meeting && <span>{p.meeting}</span>}
      {grades[p.grade]}
      {p.mine ? ' · 내 글' : ''} · {date(p.created_at)}
    </span>
  );
}

function Board({ menu, board, target }: { menu: Menu; board: MenuBoard; target: string }) {
  const [filter, setFilter] = useState({ q: '', page: 0 });
  const [editing, edit] = useState(false);
  const [notice, notify] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  const feed = useRead<{ posts: Post[]; more: boolean }>(
    '?' +
      new URLSearchParams({
        mode: 'feed',
        board: board.id,
        ...(target ? { post: target } : {}),
        q: filter.q,
        page: String(filter.page),
      }),
  );
  const post = target ? feed.data?.posts[0] : undefined;
  const admin = menu.grade === 'admin';
  async function send(payload: Payload, files?: File[]) {
    if (busy) return;
    setBusy(true);
    fail('');
    notify('');
    try {
      if (files?.length) {
        if (files.length > 10 || files.some((f) => f.size > 4194304))
          throw Error('사진은 최대 10장, 한 장당 4MB까지 올릴 수 있어요.');
        const photos = [];
        for (const file of files)
          photos.push((await api<{ id: string }>('/photos?board=' + board.id, file)).id);
        payload.photos = photos;
      }
      const res = await api<{ id: string; state: string }>('', {
        ...payload,
        board: board.id,
        post: post?.id,
        revision: post?.revision,
      });
      if (payload.action === 'delete' || payload.action === 'move') {
        window.location.assign(boardUrl(board.id));
        return;
      }
      edit(false);
      if (payload.action === 'create') setFilter({ q: '', page: 0 });
      notify(
        payload.action === 'report'
          ? '신고를 접수했습니다.'
          : res.state === 'pending'
            ? '관리자 확인 후 공개됩니다.'
            : '저장했습니다.',
      );
      feed.retry();
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy(false);
    }
  }
  const alert = error && (
    <p role="alert" className={s.error}>
      {error}
    </p>
  );
  const available =
    board.id === 'meetup'
      ? !menu.meetings.length && '참석한 모임이 등록되면 후기를 쓸 수 있어요.'
      : board.id === 'sponsor' &&
        admin &&
        !menu.brands.length &&
        '게시판 관리에서 협찬사를 먼저 등록해 주세요.';
  if (editing)
    return (
      <Editor
        {...{ menu, board, post, busy, send, error }}
        close={() => {
          fail('');
          edit(false);
        }}
      />
    );
  return (
    <section className={s.section} aria-label={board.name}>
      {target ? (
        <Link href={boardUrl(board.id)}>
          <ArrowLeft size={16} />
          목록으로
        </Link>
      ) : (
        <>
          <div className={s.bar}>
            <form
              className={s.search}
              onSubmit={(e) => {
                e.preventDefault();
                setFilter({ q: String(new FormData(e.currentTarget).get('q') || '').trim(), page: 0 });
              }}
            >
              <input
                key={filter.q}
                name="q"
                type="search"
                aria-label="글 검색"
                placeholder="제목 또는 내용 검색"
                maxLength={100}
                defaultValue={filter.q}
              />
              <button>
                <Search size={16} />
                검색
              </button>
            </form>
            {board.can_write && !available && (
              <button
                className={s.primary}
                onClick={() => {
                  notify('');
                  edit(true);
                }}
              >
                <PenLine size={16} />
                글쓰기
              </button>
            )}
          </div>
          {board.can_write && available && <p>{available}</p>}
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {!feed.data ? (
        <Wait {...feed} />
      ) : !feed.data.posts.length ? (
        <p className={s.empty}>
          {target
            ? '글을 볼 수 없습니다.'
            : filter.q
              ? '검색 결과가 없습니다.'
              : '아직 등록된 글이 없습니다.'}
        </p>
      ) : post ? (
        <article className={s.card}>
          <Labels post={post} />
          <h2>{post.title}</h2>
          {post.meeting && (post.mine || admin) && <p>홈페이지 소개 {post.showcase ? '동의' : '미동의'}</p>}
          <p className={s.body}>{post.body}</p>
          {Array.from({ length: post.photoCount }, (_, i) => (
            <a key={i} href={photo(post, i)} target="_blank" rel="noopener noreferrer">
              {/* Private photos use the session cookie and have no fixed aspect ratio. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={s.photo} alt={'첨부 사진 ' + (i + 1)} loading="lazy" src={photo(post, i)} />
            </a>
          ))}
          <fieldset className={s.row} disabled={busy}>
            {post.mine && (
              <>
                {board.can_write && post.state !== 'hidden' && (
                  <button onClick={() => edit(true)}>수정</button>
                )}
                <button
                  onClick={() => {
                    if (confirm('이 글을 삭제할까요?')) void send({ action: 'delete' });
                  }}
                >
                  삭제
                </button>
              </>
            )}
            {admin && (
              <>
                {post.state === 'pending' ? (
                  <button className={s.primary} onClick={() => send({ action: 'publish' })}>
                    승인 후 공개
                  </button>
                ) : (
                  <button onClick={() => send({ action: post.state === 'hidden' ? 'restore' : 'hide' })}>
                    {post.state === 'hidden' ? '숨김 해제' : '글 숨기기'}
                  </button>
                )}
                {board.id === 'notice' && post.state === 'published' && (
                  <button onClick={() => send({ action: 'pin' })}>
                    {post.pinned ? '고정 해제' : '공지 고정'}
                  </button>
                )}
                {!['sponsor', 'meetup'].includes(board.id) &&
                  post.state === 'published' &&
                  menu.boards.some((b) => !['questions', 'meetup', 'sponsor', board.id].includes(b.id)) && (
                    <form
                      className={s.row}
                      onSubmit={(e) => {
                        e.preventDefault();
                        void send({
                          action: 'move',
                          destination: new FormData(e.currentTarget).get('destination'),
                        });
                      }}
                    >
                      <select required aria-label="옮길 게시판" name="destination">
                        <option value="">게시판 선택</option>
                        {menu.boards
                          .filter((b) => !['questions', 'meetup', 'sponsor', board.id].includes(b.id))
                          .map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                      </select>
                      <button>글 이동</button>
                    </form>
                  )}
              </>
            )}
          </fieldset>
          {!post.mine && post.state === 'published' && (
            <details>
              <summary>글 신고</summary>
              <form
                className={s.row}
                onSubmit={(e) => {
                  e.preventDefault();
                  void send({ action: 'report', body: new FormData(e.currentTarget).get('body') });
                }}
              >
                <input name="body" aria-label="신고 사유" required maxLength={300} />
                <button disabled={busy}>신고하기</button>
              </form>
            </details>
          )}
          <h3>댓글 {post.commentCount}</h3>
          {post.comments.map((c) => (
            <div className={s.reply} key={c.id}>
              <b>
                {grades[c.grade]}
                {c.mine ? ' · 내 댓글' : ''}
              </b>
              <p className={s.body}>{c.body}</p>
              {admin &&
                (c.hidden ? (
                  '숨긴 댓글'
                ) : (
                  <button disabled={busy} onClick={() => send({ action: 'hideComment', comment: c.id })}>
                    댓글 숨기기
                  </button>
                ))}
            </div>
          ))}
          {post.canReply && (
            <form
              className={s.section}
              onSubmit={(e) => {
                e.preventDefault();
                void send({ action: 'comment', body: new FormData(e.currentTarget).get('body') });
              }}
            >
              <label>
                댓글 쓰기
                <textarea name="body" rows={3} required maxLength={1500} />
              </label>
              <button disabled={busy} className={s.primary}>
                댓글 등록
              </button>
            </form>
          )}
          {alert}
        </article>
      ) : (
        <div className={s.list}>
          {feed.data.posts.map((p) => (
            <Link className={s.item} key={p.id} href={boardUrl(board.id, p.id)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {p.photoCount > 0 && <img src={photo(p, 0)} alt="" loading="lazy" />}
              <div>
                <Labels post={p} />
                <h3>{p.title}</h3>
              </div>
              <span aria-label={'댓글 ' + p.commentCount}>
                <MessageCircle size={16} />
                {p.commentCount}
              </span>
            </Link>
          ))}
        </div>
      )}
      {!target && (filter.page > 0 || feed.data?.more) && (
        <div className={s.row}>
          <button disabled={!filter.page} onClick={() => setFilter({ ...filter, page: filter.page - 1 })}>
            이전
          </button>
          {filter.page + 1} 페이지
          <button disabled={!feed.data?.more} onClick={() => setFilter({ ...filter, page: filter.page + 1 })}>
            다음
          </button>
        </div>
      )}
    </section>
  );
}

type EditorProps = {
  menu: Menu;
  board: MenuBoard;
  post?: Post;
  busy: boolean;
  error: string;
  send: (data: Payload, files?: File[]) => Promise<void>;
  close: () => void;
};
function Editor({ menu, board, post, busy, error, send, close }: EditorProps) {
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const files = form.getAll('images').filter((f): f is File => f instanceof File && f.size > 0);
    void send(
      {
        action: post ? 'edit' : 'create',
        title: form.get('title'),
        body: form.get('body'),
        meeting: form.get('meeting') ?? undefined,
        partner: form.get('partner'),
        showcase: form.has('showcase'),
        ...(form.has('remove') ? { photos: [] } : {}),
      },
      files,
    );
  }
  return (
    <form onSubmit={submit}>
      <fieldset className={s.card} disabled={busy}>
        <h2>
          {board.name} {post ? '수정' : '작성'}
        </h2>
        {board.id === 'sponsor' && (
          <>
            <p>‘광고’ 표시가 붙습니다. 협찬사가 작성하거나 고친 글은 관리자 확인 후 공개됩니다.</p>
            {menu.grade === 'admin' && !post && (
              <label>
                협찬사
                <select name="partner" required>
                  <option value="">업체 선택</option>
                  {menu.brands.map((b) => (
                    <option key={b.member} value={b.member}>
                      {b.brand}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        {board.id === 'meetup' && (
          <>
            <label>
              참석한 모임
              <select name="meeting" defaultValue={post?.meeting ?? ''} required>
                <option value="">모임 선택</option>
                {menu.meetings.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <label className={s.check}>
              <input name="showcase" type="checkbox" defaultChecked={post?.showcase} />
              홈페이지에 이 후기를 소개해도 좋아요 (선택)
            </label>
          </>
        )}
        <label>
          제목
          <input name="title" required maxLength={120} defaultValue={post?.title} />
        </label>
        <label>
          내용
          <textarea name="body" required rows={9} maxLength={5000} defaultValue={post?.body} />
        </label>
        <p>전화번호와 이메일은 자동으로 가려져요. 사진에 개인정보가 없는지 확인해 주세요.</p>
        <label>
          사진 첨부 (최대 10장, 장당 4MB)
          <input name="images" type="file" accept="image/jpeg,image/png,image/webp" multiple />
        </label>
        {!!post?.photoCount && (
          <label className={s.check}>
            <input type="checkbox" name="remove" />
            기존 사진 {post.photoCount}장 지우기 (새로 첨부하면 교체됩니다)
          </label>
        )}
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        <div className={s.row}>
          <button type="button" onClick={close}>
            취소
          </button>
          <button className={s.primary}>{busy ? '저장 중…' : post ? '수정 저장' : '글 등록'}</button>
        </div>
      </fieldset>
    </form>
  );
}
