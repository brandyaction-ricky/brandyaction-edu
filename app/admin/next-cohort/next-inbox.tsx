import { AdminLinkButton, AdminPageHeader } from '@/features/admin-ui';
import { hyphenate, localSignupDate, type Signup } from '@/lib/next-cohort';
import './next-inbox.css';

type Course = { id:string; title:string; code?:string; count:number };

export function NextInbox({courses,selected,page,rows}:{
  courses:Course[]; selected?:string; page:number; rows:Signup[]|null;
}) {
  const current = courses.find(c=>c.id===selected);
  const url = '/admin/next-cohort?course='+selected+'&page=';
  return <main className="edu-admin"><div className="nc-inbox">
    <AdminPageHeader title="다음 기수 알림 신청" compactActions
      actions={<AdminLinkButton href="/admin/customers">회원 관리</AdminLinkButton>}/>
    {courses.length > 0 && <form method="get" action="/admin/next-cohort">
      <label>클래스 선택<select name="course" key={selected} defaultValue={selected}>
        {courses.map(c=><option key={c.id} value={c.id}>{c.title} {c.code && '('+c.code+')'} · {c.count}명</option>)}
      </select></label>
      <button type="submit">조회</button>
    </form>}
    {rows === null ? <p role="alert">신청 내역을 불러오지 못했어요. 새로고침해 주세요.</p> :
      !current ? <p>등록된 유료 클래스가 없습니다.</p> : <>
        <div className="nc-tools"><h2>{current.title} <strong>{current.count.toLocaleString('ko-KR')}명</strong></h2>
          {current.count > 0 && <a href={'/api/next-cohort/export?course='+selected} download>전체 CSV 다운로드</a>}
        </div>
        <p>이 클래스의 다음 모집 안내 1회에만 동의한 명단입니다. 자동 발송되지 않습니다.</p>
        {!rows.length ? <p>이 페이지에 신청 내역이 없습니다.</p> :
          <table><thead><tr><th>이름</th><th>휴대폰 번호</th><th>신청 일시 (한국 시간)</th></tr></thead>
            <tbody>{rows.map(r=><tr key={r.phone}>
              <td>{r.full_name}</td><td>{hyphenate(r.phone)}</td><td>{localSignupDate(r.created_at)}</td>
            </tr>)}</tbody></table>}
        {page > 1 || current.count > 20 ? <nav aria-label="신청 목록">
          {page > 1 && <AdminLinkButton href={url+(page-1)}>이전</AdminLinkButton>}
          <span>{page} / {Math.max(1,Math.ceil(current.count/20))}</span>
          {page*20 < current.count && <AdminLinkButton href={url+(page+1)}>다음</AdminLinkButton>}
        </nav> : null}
      </>}
  </div></main>;
}
