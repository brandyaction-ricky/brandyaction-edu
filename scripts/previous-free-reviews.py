"""Create import or targeted rollback SQL from the verified public 240417 snapshot."""
import argparse
import hashlib
import json
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("snapshot", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("--rollback", action="store_true")
args = parser.parse_args()
raw = args.snapshot.read_bytes()
if hashlib.sha256(raw).hexdigest() != "9185a61862a1fc9c818d881c290e9be3a6806961a2917f175eebc09f4eb34df8":
    raise SystemExit("Unreviewed public review snapshot")
rows = []
for position, item in enumerate(json.loads(raw), 1):
    author, relative, body = item["t"].split("\n\n", 2)
    if not author or not relative.endswith(" 전") or not body.strip() or item["imgs"]:
        raise SystemExit("Review format changed")
    # The public page exposes neither numeric IDs nor absolute dates.
    stable = json.dumps([author, body, item["s"]], ensure_ascii=False).encode()
    key = int(hashlib.sha256(stable).hexdigest()[:7], 16)
    rows.append(dict(source_id=key, author=author, rating=item["s"], body=body,
                     source_position=position, source_age=relative))
if len(rows) != 139 or len({r["source_id"] for r in rows}) != 139 or sum(r["rating"] for r in rows) != 693:
    raise SystemExit("Unexpected review set")
payload = json.dumps(rows, ensure_ascii=False).encode().hex()
query = f"""
begin;
create temporary table free_incoming on commit drop as
select r.* from jsonb_to_recordset(convert_from(decode('{payload}','hex'),'UTF8')::jsonb)
r(source_id int, author text, rating smallint, body text, source_position int, source_age text);
"""
if args.rollback:
    query += """
delete from public.previous_course_reviews p using free_incoming i
where p.source='liveklass:240417' and p.source_id=i.source_id
and (p.author,p.rating,p.body)=(i.author,i.rating,i.body);
"""
else:
    query += """
insert into public.previous_course_reviews
(source,source_title,source_id,author,rating,body,source_position,source_age)
select 'liveklass:240417','자영업자 맞춤형 AI 마케팅 실전 전략',source_id,author,rating,body,source_position,source_age
from free_incoming on conflict (source,source_id) do nothing;
do $verify$ begin
  if exists (select * from free_incoming except
    select source_id,author,rating,body,source_position,source_age
    from public.previous_course_reviews where source='liveklass:240417')
  then raise exception 'Free review verification failed'; end if;
end $verify$;
"""
query += "commit;\n"
with args.output.open("x", encoding="utf8") as out:
    args.output.chmod(0o600)
    out.write(query)
