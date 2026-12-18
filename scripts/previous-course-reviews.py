"""Render a private, transactional SQL file for the reviewed Liveklass export. No DB connection."""
import argparse
import csv
import hashlib
import io
import json
import uuid
from datetime import datetime
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("csv", type=Path)
parser.add_argument("course_id", type=uuid.UUID)
parser.add_argument("output", type=Path)
parser.add_argument("--rollback", action="store_true")
args = parser.parse_args()
raw = args.csv.read_bytes()
if hashlib.sha256(raw).hexdigest() != "ab73ef61b586f3a3dc36661ccfba6b1e0755543f2ce21f6d8c4068a3cb29ba34":
    raise SystemExit("Unreviewed CSV. Check the public source and export first.")
rows = []
reader = csv.reader(io.StringIO(raw.decode("utf-8-sig"), newline=""), strict=True)
next(reader)
for number, author, rating, stamp, body in reader:
    if not author.strip() or not body.strip() or not datetime.fromisoformat(stamp).tzinfo or rating != "5":
        raise SystemExit("Invalid review")
    rows.append(dict(source_id=int(number), author=author, rating=int(rating), written_at=stamp, body=body))
if len(rows) != 102 or len({r["source_id"] for r in rows}) != 102:
    raise SystemExit("Invalid record count")
# Hex encoding ensures that no untrusted CSV field becomes SQL syntax.
payload = json.dumps(rows, ensure_ascii=False).encode().hex()
target = str(args.course_id)
query = f"""
begin;
create temporary table incoming_reviews on commit drop as
select '{target}'::uuid course_id, r.* from jsonb_to_recordset(
  convert_from(decode('{payload}', 'hex'), 'UTF8')::jsonb
) r(source_id int, author text, rating smallint, written_at timestamptz, body text);
"""
if args.rollback:
    query += """
delete from public.previous_course_reviews p using incoming_reviews i
where p.source='liveklass:239500' and p.course_id=i.course_id and p.source_id=i.source_id
and (p.author,p.rating,p.written_at,p.body)=(i.author,i.rating,i.written_at,i.body);
"""
else:
    query += f"""
do $guard$ begin
  if not exists (select 1 from public.courses where id='{target}' and status='published'
    and archived_at is null and category='paid_class' and title in ('문샷 챌린지','AI 문샷 챌린지'))
  then raise exception 'Incorrect Moonshot target'; end if;
end $guard$;
insert into public.previous_course_reviews (course_id,source_id,author,rating,written_at,body)
select course_id,source_id,author,rating,written_at,body from incoming_reviews
on conflict (source,source_id) do nothing;
do $verify$ begin
  if exists (select * from incoming_reviews except
    select course_id,source_id,author,rating,written_at,body from public.previous_course_reviews
    where source='liveklass:239500')
  then raise exception 'Review verification failed'; end if;
end $verify$;
"""
query += "commit;\n"
with args.output.open("x", encoding="utf8") as out:
    args.output.chmod(0o600)
    out.write(query)
