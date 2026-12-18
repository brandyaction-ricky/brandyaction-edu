-- Profile consent must not be inferred from past channel or real-name consent.
alter table public.edu_live_feedback_applications
  add column show_profile boolean not null default false,
  add constraint live_feedback_content_consent_check check (
    consent_version <> '2026-12-18' or (
      not show_face and allow_clips and
      product_package ~ '[^[:space:]]' and question ~ '[^[:space:]]'
    )
  );
