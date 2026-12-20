-- Public browsing is a projection of bookable profiles. The time-based
-- matching flow still uses the existing v2/v3 and availability RPCs.
revoke all on public.student_teacher_catalog from public, anon, authenticated;
alter view public.student_teacher_catalog set (security_invoker = true);

create schema nado_site;
revoke all on schema nado_site from public, anon, authenticated;
grant usage on schema nado_site to anon, authenticated, service_role;

-- Keep editorial data out of the static site. Store only the translation
-- and exact versions of the original introduction and optional local crop.
create table nado_site.teacher_cards (
  teacher_id uuid primary key references public.profiles(id) on delete cascade,
  matching_only boolean not null default false,
  featured boolean not null default false,
  source_version text,
  translated_bio text,
  translation_lang text check (translation_lang in ('en', 'ko')),
  local_photo text check (local_photo ~ '^img/[a-z0-9_-]+[.](jpg|png)$'),
  photo_version text,
  check (num_nonnulls(source_version, translated_bio, translation_lang) in (0, 3)),
  check (num_nonnulls(photo_version, local_photo) in (0, 2))
);
alter table nado_site.teacher_cards enable row level security;
revoke all on nado_site.teacher_cards from public, anon, authenticated;

-- Only the owner may read editorial rows. The returned projection is scoped
-- to current v3 results with at least one bookable one-hour class.
create function nado_site.directory(p_region text)
returns table (
  teacher_id text, display_name text, plan_groups jsonb, business_english boolean,
  school text, major text, bio text, profile_photo_path text, available_languages jsonb,
  introduction_video_en_url text, introduction_video_ko_url text, service_areas jsonb,
  availability jsonb, bio_en text, bio_ko text, featured boolean, local_photo text
)
language sql stable security definer set search_path = ''
as $$
  select d.*,
    case when c.translation_lang = 'en' then c.translated_bio
         when c.translation_lang = 'ko' then d.bio end,
    case when c.translation_lang = 'ko' then c.translated_bio
         when c.translation_lang = 'en' then d.bio end,
    coalesce(meta.featured, false),
    case when meta.photo_version = md5(d.profile_photo_path) then meta.local_photo end
  from public.get_public_teacher_directory_v3(p_region) as d
  left join nado_site.teacher_cards as meta on meta.teacher_id = d.teacher_id::uuid
  left join lateral (
    select meta.translation_lang, meta.translated_bio
    where meta.source_version = md5(d.bio)
  ) as c on true
  where p_region in ('Songdo', 'Seoul')
    and not coalesce(meta.matching_only, false)
    and exists (
      select 1 from jsonb_array_elements(d.availability) as slot
      where nullif(btrim(slot->>'area_label'), '') is not null
        and (slot->>'day_of_week')::int between 0 and 6
        and greatest(540, 30 * ceil(extract(epoch from (slot->>'start_time')::time) / 1800))
          + 60 <= extract(epoch from (slot->>'end_time')::time) / 60
    );
$$;

create function public.get_public_teacher_directory_v4(p_region text)
returns table (
  teacher_id text, display_name text, plan_groups jsonb, business_english boolean,
  school text, major text, bio text, profile_photo_path text, available_languages jsonb,
  introduction_video_en_url text, introduction_video_ko_url text, service_areas jsonb,
  availability jsonb, bio_en text, bio_ko text, featured boolean, local_photo text
)
language sql stable security invoker set search_path = ''
as $$
  select * from nado_site.directory(p_region);
$$;

-- The homepage needs neither the timetable nor introductions. Prefer Songdo
-- when both regions are available. Never make ambiguous name-based links.
create function public.get_public_teacher_cards()
returns table (
  region text, display_name text, school text, major text,
  profile_photo_path text, local_photo text, featured boolean
)
language sql stable security invoker set search_path = ''
as $$
  with candidates as (
    select distinct on (d.teacher_id) r.region, d.display_name, d.school, d.major,
      d.profile_photo_path, d.local_photo, d.featured
    from (values ('Songdo'), ('Seoul')) as r(region)
    cross join lateral nado_site.directory(r.region) as d
    where nullif(btrim(d.display_name), '') is not null
      and nullif(btrim(d.profile_photo_path), '') is not null
    order by d.teacher_id, r.region desc
  ), named as (
    select c.*, count(*) over (partition by lower(btrim(c.display_name))) as namesakes
    from candidates as c
  )
  select n.region, n.display_name, n.school, n.major, n.profile_photo_path, n.local_photo, n.featured
  from named as n where n.namesakes = 1
  order by n.featured desc, n.display_name;
$$;

revoke all on function nado_site.directory(text),
  public.get_public_teacher_directory_v4(text), public.get_public_teacher_cards()
  from public, anon, authenticated;
grant execute on function nado_site.directory(text),
  public.get_public_teacher_directory_v4(text), public.get_public_teacher_cards()
  to anon, authenticated, service_role;
