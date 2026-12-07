-- Run separately from schema deployment, only after checking both distribution links.
begin;
set local lock_timeout='4s';
do $guide$
declare
  course uuid := 'c73c9629-7e5e-478c-b337-8f044cfdf55f';
  source_track uuid := '629b65f0-ab7e-4dd3-9608-5a060695333a';
  doc jsonb;
  win text;
  mac text;
  body_doc jsonb;
  dest record;
  anchor uuid;
  notice_id uuid;
  matched integer := 0;
begin
  select v.document into strict doc
  from public.curriculum_weeks w
  join public.curriculum_lessons l on l.week_id=w.id
  join public.edu_lesson_block_heads h on h.lesson_id=l.id
  join public.edu_lesson_block_versions v on v.id=h.revision
  where w.course_id=course and w.curriculum_track_id=source_track
    and w.archived_at is null and l.archived_at is null
    and l.title='기본 AI 툴 세팅하고 나의 AI 사무실 열기';
  select b->>'url' into strict win from jsonb_array_elements(doc->'blocks') b
    where b->>'type'='link' and b->>'content'='윈도우 사용자 다운 링크';
  select b->>'url' into strict mac from jsonb_array_elements(doc->'blocks') b
    where b->>'type'='link' and b->>'content'='맥 사용자 다운 링크';
  if win is null or mac is null or win=mac or win !~ '^https://www[.]dropbox[.]com/' or mac !~ '^https://www[.]dropbox[.]com/' then
    raise exception '설치 링크 두 개를 다시 확인해 주세요.';
  end if;
  select jsonb_build_object('type','doc','content',jsonb_agg(jsonb_build_object(
    'type','paragraph','content',jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
    'type','text','text',label,'marks',case when url is not null then
      jsonb_build_array(jsonb_build_object('type','link','attrs',jsonb_build_object('href',url))) end)))) order by seq)) into body_doc
  from (values
    (1,'앞으로 내 AI 사무실은 내 컴퓨터에서 엽니다. 기존 수업은 마이페이지의 ‘이어서 학습하기’에서 계속하세요.',null::text),
    (2,'먼저 Claude 데스크톱 앱에 로그인하고, 바탕화면의 ‘제2의 뇌’ 폴더를 확인하세요.',null),
    (3,'Windows 설치 파일 받기',win),
    (4,'Windows에서는 받은 ZIP 파일의 압축을 모두 풀고 ‘내 AI 사무실.exe’를 여세요.',null),
    (5,'Mac 설치 파일 받기',mac),
    (6,'Mac에서는 ZIP 파일을 열고 ‘내 AI 사무실’을 응용 프로그램 폴더로 옮긴 뒤 여세요.',null),
    (7,'실행하면 브라우저에 내 사무실이 열립니다. 파일을 받을 수 없거나 실행이 차단되면 수업의 ‘질문하기’로 운영체제와 화면에 나온 문구를 알려주세요.',null)
  ) as steps(seq,label,url);

  for dest in select id,name,curriculum_track_id from public.cohorts where course_id=course
    and archived_at is null and name in ('4기','5기') order by name for share loop
    if dest.curriculum_track_id is not null then raise exception '기본 커리큘럼 변경 감지'; end if;
    select l.id into strict anchor from public.curriculum_weeks w
    join public.curriculum_lessons l on l.week_id=w.id
    join public.edu_cohort_week_visibility vw on vw.week_id=w.id and vw.cohort_id=dest.id and vw.is_published
    join public.edu_cohort_lesson_visibility vl on vl.lesson_id=l.id and vl.cohort_id=dest.id and vl.is_published
    where w.course_id=course and w.curriculum_track_id is null and w.is_published and l.is_published
      and w.archived_at is null and l.archived_at is null
    order by w.week_number,l.day_number,l.id limit 1;
    notice_id:=md5('moonshot-local-office-guide:'||dest.id::text)::uuid;
    insert into public.edu_curriculum_outline_notices(id,cohort_id,lesson_id,placement,kind,title,body,published,independent)
    values(notice_id,dest.id,anchor,'before','required','내 컴퓨터에 AI 사무실 설치하기',
      E'edu-lesson:v1\n'||body_doc::text,true,true) on conflict (id) do nothing;
    if not exists(select 1 from public.edu_curriculum_outline_notices where id=notice_id and cohort_id=dest.id and published) then
      raise exception '기존 설치 안내 상태를 확인해 주세요.';
    end if;
    matched:=matched+1;
  end loop;
  if matched<>2 or (select count(distinct name) from public.cohorts where course_id=course and archived_at is null and name in ('4기','5기'))<>2 then
    raise exception '4기와 5기를 각각 한 건씩 확인할 수 없습니다.';
  end if;
end;
$guide$;
commit;
