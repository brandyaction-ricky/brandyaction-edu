'use client';

import { ArrowRight, ChevronDown, X } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';
import { feedbackConsentVersion, feedbackPermissions, maxCreativeLinks, validFeedbackLink } from '@/lib/live-feedback';
import styles from './live.module.css';

const driveSteps = [
  ['① 구글 드라이브(drive.google.com) 왼쪽 위 "신규" 클릭', 1280, 600],
  ['② "파일 업로드" 클릭 → 내 컴퓨터에서 소재 파일 선택', 1280, 600],
  ['③~⑤ 올린 파일의 ⋮ → 공유 → 공유', 1880, 900],
  ['⑥ 일반 액세스의 "제한됨" 클릭', 1040, 860],
  ['⑦ "링크가 있는 모든 사용자" 선택', 1040, 860],
  ['⑧ 바뀐 것 확인 → ⑨ "링크 복사" → 신청서 칸에 붙여넣기', 1040, 1000],
] as const;

function DriveGuide() {
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  return <>
    <button type="button" ref={trigger} className={styles.guideButton} aria-haspopup="dialog"
      onClick={() => { dialog.current?.showModal(); dialog.current?.scrollTo(0, 0); }}>방법 보기</button>
    <dialog className={styles.guide} ref={dialog} onClose={() => trigger.current?.focus({ preventScroll: true })} aria-labelledby="drive-title">
      <header>
        <h2 id="drive-title">광고 소재 링크 만들기</h2>
        <button type="button" aria-label="안내 닫기" onClick={() => dialog.current?.close()}><X size={22} /></button>
      </header>
      <div>
        <p>구글 드라이브에 소재를 올리고 링크를 복사하는 방법이에요. 이미지를 누르면 크게 볼 수 있어요.</p>
        {driveSteps.map(([caption, width, height], i) => {
          const src = '/live-feedback/drive-' + (i + 1) + '.jpeg';
          return <figure key={src}>
            <figcaption>{caption}</figcaption>
            <a href={src} target="_blank" rel="noopener noreferrer" aria-label={caption + ' 화면 크게 보기 (새 창)'}>
              <Image src={src} width={width} height={height} alt={caption} unoptimized />
            </a>
          </figure>;
        })}
        <p className={styles.warning}>&quot;제한됨&quot; 그대로 복사하면 운영진이 열 수 없어요. 꼭 &quot;링크가 있는 모든 사용자&quot;로 바꿔 주세요.</p>
        <button className={styles.primary} type="button" onClick={() => dialog.current?.close()}>신청서로 돌아가기</button>
      </div>
    </dialog>
  </>;
}

function creativeLinks(text: string) {
  return text.split('\n').map(line => line.trim()).filter(Boolean);
}

function validateLinks(input: HTMLTextAreaElement) {
  const links = creativeLinks(input.value);
  if (links.length === 1 && links[0] === '없음') {
    input.setCustomValidity('');
    return;
  }
  const invalid = links.findIndex(link => !validFeedbackLink(link, true));
  input.setCustomValidity(!links.length ? '광고 소재 링크를 입력하거나 ‘없음’이라고 적어 주세요.' :
    links.length > maxCreativeLinks ? '광고 소재 링크는 최대 ' + maxCreativeLinks + '개까지 입력해 주세요.' :
    invalid >= 0 ? (invalid + 1) + '번째 링크를 확인해 주세요. 구글 드라이브 파일 또는 폴더 공유 링크를 한 줄에 하나씩 넣어 주세요.' : '');
}

export function FeedbackForm({ preview = false }: { preview?: boolean }) {
  const last = useRef<{ payload: string; id: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [filled, setFilled] = useState(0);
  const [received, setReceived] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preview || pending) return;
    const data = new FormData(event.currentTarget);
    const values = {
      funnel_status: data.get('funnel_status'), funnel_metrics: data.get('funnel_metrics'),
      creative_urls: creativeLinks(String(data.get('creative_urls'))), landing_url: data.get('landing_url'),
      product_package: data.get('product_package'), question: data.get('question'),
      ...Object.fromEntries(feedbackPermissions.map(([field]) => [field, data.has(field)])),
      edit_consent: data.has('edit_consent'), privacy_consent: data.has('privacy_consent'),
      consent_version: feedbackConsentVersion,
    };
    const payload = JSON.stringify(values);
    if (last.current?.payload !== payload) last.current = { payload, id: crypto.randomUUID() };
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/live-feedback', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...values, request_id: last.current.id }),
      });
      const result = await response.json();
      if (!response.ok || !result.received) {
        setError(result.error || '신청 내용을 확인해 주세요.');
        return;
      }
      setReceived(true);
      window.scrollTo(0, 0);
    } catch {
      setError('접수 여부를 확인하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.');
    } finally { setPending(false); }
  }

  if (received) return <section className={styles.card} role="status">
    <h2>피드백 신청을 받았어요</h2>
    <p>라이브에서 피드백해 드릴게요. 공개 범위를 바꾸거나 신청을 취소하려면 <Link href="/my/questions">질문·답변</Link>에 남겨 주세요.</p>
    <Link className={styles.primary} href="/my">마이페이지로 돌아가기</Link>
  </section>;

  return <form onSubmit={submit} className={styles.form} onInput={event => {
    const fields = event.currentTarget.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea[required], input[type=text][required]');
    setFilled(Array.from(fields).filter(field => field.value.trim()).length);
  }}>
    {preview && <div className={styles.preview} role="note">
      <strong>신청서 미리보기</strong> 입력한 내용은 저장되거나 접수되지 않아요.
    </div>}
    <div className={styles.intro}>
      <h2>AARRR 구조 내 비즈니스에 대입하기 (전체 커리큘럼 이해하기) + 개별 피드백</h2>
      <p>내 비즈니스를 AARRR 구조에 대입해 보고, 퍼널·소재·랜딩페이지를 개별 피드백해 드려요. 라이브는 수강생만 참여할 수 있어요.</p>
      <p>신청서는 PC에서 작성해 주세요. 광고 소재를 구글 드라이브에 올리고 링크를 붙이기 편해요.</p>
    </div>
    <div className={styles.card}>
      <fieldset disabled={pending}>
        <legend>고객이 구매하기까지의 과정</legend>
        <div className={styles.progress}>
          <progress max={6} value={filled} aria-label="답변을 입력한 항목" />
          <span>{filled} / 6 작성</span>
        </div>
        <p>여섯 칸을 모두 채워 주세요. 광고 소재, 랜딩페이지, 상품 패키지가 아직 없다면 해당 칸에 ‘없음’이라고 적어 주세요.</p>
        <label>현재 퍼널 상태
          <textarea name="funnel_status" rows={2} required maxLength={1500}
            onChange={({ target }) => target.setCustomValidity(target.value.trim() ? '' : '현재 퍼널 상태를 입력해 주세요.')}
            placeholder="예) 광고 클릭 → 상담 신청 → 매장 방문 → 구매" />
        </label>
        <label>퍼널별 숫자
          <textarea aria-describedby="metrics-help" name="funnel_metrics" rows={2} required maxLength={1500}
            onChange={({ target }) => target.setCustomValidity(target.value.trim() ? '' : '숫자를 모르는 단계는 모름으로 적어 주세요.')}
            placeholder='예) 클릭 1,000명 → 상담 신청 50명 → 방문 20명 → 구매 3명' />
        </label>
        <p id="metrics-help">숫자를 모르는 단계는 ‘모름’이라고 적어 주세요.</p>
        <div className={styles.linkRow}>
          <label htmlFor="creative-urls">광고 소재 (구글 드라이브 링크)</label>
          <DriveGuide />
        </div>
        <textarea id="creative-urls" name="creative_urls" rows={2} required placeholder="구글 드라이브 링크 또는 없음"
          aria-describedby="creative-help link-help" onChange={({ target }) => validateLinks(target)} />
        <p id="creative-help">한 줄에 링크 하나씩, 최대 {maxCreativeLinks}개까지 입력할 수 있어요.</p>
        <label>랜딩페이지 링크
          <input name="landing_url" type="text" autoCapitalize="none" autoCorrect="off" required maxLength={1000} placeholder="https://로 시작하는 주소 또는 없음" aria-describedby="link-help"
            onChange={({ target }) => target.setCustomValidity(target.value.trim() === '없음' || validFeedbackLink(target.value.trim()) ? '' : 'https://로 시작하는 주소를 입력하거나 ‘없음’이라고 적어 주세요.')} />
        </label>
        <label>상품 패키지 (메뉴판)
          <textarea name="product_package" rows={2} required maxLength={1500}
            onChange={({ target }) => target.setCustomValidity(target.value.trim() ? '' : '상품 패키지를 입력하거나 ‘없음’이라고 적어 주세요.')} aria-describedby="link-help"
            placeholder="예) 기본 3만원 / 프리미엄 9만원 / 1:1 컨설팅 30만원 (이미지면 드라이브 링크)" />
        </label>
        <label>피드백 받고 싶은 내용
          <textarea name="question" rows={3} required maxLength={1500}
            onChange={({ target }) => target.setCustomValidity(target.value.trim() ? '' : '피드백 받고 싶은 내용을 입력해 주세요.')} aria-describedby="link-help"
            placeholder="예) 영상 조회수는 늘었는데 상담 신청이 적어요. 무엇을 바꾸면 좋을까요?" />
        </label>
        <p id="link-help" className={styles.warning}>고객 정보나 비밀번호는 적지 마세요. 운영진이 로그인 없이 볼 수 있는 링크를 보내주세요. 구글 드라이브 링크는 공유를 &quot;링크가 있는 모든 사용자&quot;로 바꾼 뒤 복사해 주세요.</p>
      </fieldset>
    </div>
    <div className={styles.card}>
      <fieldset disabled={pending}>
        <legend>콘텐츠 활용 시 공개해도 되는 항목</legend>
        <p>공개할 항목만 선택해 주세요. 선택하지 않은 항목은 가려 드려요.</p>
        <div className={styles.options}>
          {feedbackPermissions.map(([field, label]) => <label className={styles.check} key={field}>
            <input type="checkbox" name={field} />{label}
          </label>)}
        </div>
      </fieldset>
      <fieldset disabled={pending}>
        <legend>신청 동의</legend>
        <p>신청하려면 아래 두 항목에 모두 동의해 주세요.</p>
        <label className={styles.check}>
          <input name="privacy_consent" type="checkbox" required />
          <span>개인정보 수집·이용 동의</span>
        </label>
        <details className={styles.privacy}>
          <summary>수집 항목과 보관 기간 <ChevronDown size={16} aria-hidden /></summary>
          <p>라이브 피드백을 위해 계정 정보, 퍼널과 상품 정보, 링크, 질문과 공개 선택을 수집하며 목적 달성 또는 회원 탈퇴 시까지 보관합니다. 동의를 거부할 수 있으나 신청이 제한됩니다.</p>
          <Link href="/policies/privacy" target="_blank" rel="noopener noreferrer">개인정보 처리방침</Link>
        </details>
        <label className={styles.check}>
          <input name="edit_consent" type="checkbox" required />
          <span>선택한 공개 범위로 라이브 내용을 편집해 콘텐츠(유튜브·인스타그램)로 활용하는 데 동의합니다.</span>
        </label>
      </fieldset>
      <p>신청해 주신 내용은 라이브에서 피드백해 드려요. 참여가 어려우시면 녹화본으로 확인하실 수 있어요.</p>
      <p>녹화본은 유료 수강생과 졸업생에게 공개됩니다.</p>
      {error && <p role="alert">{error}</p>}
      {preview ? <button className={styles.primary} type="button" disabled>미리보기에서는 신청할 수 없어요</button> :
        <button className={styles.primary} type="submit" disabled={pending}>
          {pending ? '접수 중…' : '피드백 신청하기'} <ArrowRight size={19} aria-hidden />
        </button>}
    </div>
  </form>;
}
