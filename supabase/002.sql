-- Run once, after schema.sql.
begin;

alter table photos
  add column uploaded_at timestamptz, add column upload_id text, add column fingerprint text, add column size bigint,
  add column attempts int not null default 0, add column next_try_at timestamptz,
  add column failed boolean not null default false, add column problem text;
-- Give existing unprocessed photos a fresh try, including ones the old worker gave up on.
update photos set uploaded_at=created_at, width=case when thumb_key is null then null else width end;
create index on photos(album_id);
create index on comments(photo_id);

create table profiles(user_id uuid primary key, name text not null check(length(trim(name)) between 1 and 40));
insert into profiles select distinct on (user_id) user_id, name from members;
create table approved_creators(email text primary key check(email=lower(email)));
insert into approved_creators select distinct lower(u.email) from albums a join auth.users u on u.id=a.owner where u.email is not null;
create table deleted_files(id uuid primary key default gen_random_uuid(), original_key text not null, thumb_key text not null, upload_id text);
alter table profiles enable row level security; alter table approved_creators enable row level security; alter table deleted_files enable row level security;
revoke all on profiles,approved_creators,deleted_files from anon,authenticated;
grant all on profiles,approved_creators,deleted_files to service_role;

create function queue_file_delete() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into deleted_files(original_key,thumb_key,upload_id)
    values(old.original_key, old.album_id||'/thumb/'||old.id||'.jpg', old.upload_id);
  return old; end$$;
create trigger photos_queue_delete after delete on photos for each row execute function queue_file_delete();

create function can_create() returns boolean language sql security definer set search_path=public as
  $$select exists(select 1 from auth.users u join approved_creators a on a.email=lower(u.email)
    where u.id=auth.uid() and u.email_confirmed_at is not null)$$;
create function my_profile() returns jsonb language sql security definer set search_path=public as
  $$select jsonb_build_object('name',(select name from profiles where user_id=auth.uid()),'can_create',can_create())$$;
create function set_name(p_name text) returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise 'sign in'; end if;
  insert into profiles values(auth.uid(),trim(p_name)) on conflict(user_id) do update set name=excluded.name;
  update members set name=trim(p_name) where user_id=auth.uid(); end$$;

create or replace function create_album(p_title text, p_name text) returns uuid language plpgsql security definer set search_path=public as $$
declare a uuid; begin
  if not can_create() then raise 'not approved'; end if;
  insert into albums(owner,title) values(auth.uid(),p_title) returning id into a;
  insert into members values(a,auth.uid(),trim(p_name));
  insert into profiles values(auth.uid(),trim(p_name)) on conflict do nothing;
  return a; end$$;
create or replace function join_album(p_album uuid, p_token text, p_name text) returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or not (is_member(p_album) or exists(select 1 from albums where id=p_album and invite=p_token and invite_on))
    then raise 'not allowed'; end if;
  insert into members values(p_album,auth.uid(),trim(p_name)) on conflict(album_id,user_id) do update set name=excluded.name;
  insert into profiles values(auth.uid(),trim(p_name)) on conflict do nothing; end$$;

drop function add_photo(uuid);
-- Returns the unfinished upload of the same file if there is one, so it can resume.
create function add_photo(p_album uuid, p_size bigint, p_fingerprint text) returns photos language plpgsql security definer set search_path=public as $$
declare i uuid := gen_random_uuid(); r photos; begin
  if not is_member(p_album) then raise 'not allowed'; end if;
  if p_size is null or p_size<1 or p_size>52428800 then raise 'file too large'; end if;
  perform 1 from albums where id=p_album for update;
  select * into r from photos where album_id=p_album and uploader=auth.uid() and fingerprint=p_fingerprint and size=p_size and uploaded_at is null limit 1;
  if found then return r; end if;
  if (select count(*) from photos where album_id=p_album)>=500 then raise 'album is full'; end if;
  insert into photos(id,album_id,uploader,original_key,size,fingerprint)
    values(i,p_album,auth.uid(),p_album||'/original/'||i,p_size,p_fingerprint) returning * into r;
  return r; end$$;
create function my_upload(p_photo uuid) returns photos language plpgsql security definer set search_path=public as $$
declare r photos; begin
  select * into r from photos where id=p_photo and uploader=auth.uid() and is_member(album_id);
  if not found then raise 'not allowed'; end if;
  return r; end$$;
create function set_upload_id(p_photo uuid, p_upload_id text) returns void language plpgsql security definer set search_path=public as $$
begin
  update photos set upload_id=p_upload_id where id=p_photo and uploader=auth.uid() and is_member(album_id) and uploaded_at is null;
  if not found then raise 'not allowed'; end if; end$$;
create function finish_upload(p_photo uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  update photos set uploaded_at=coalesce(uploaded_at,now()), upload_id=null where id=p_photo and uploader=auth.uid() and is_member(album_id);
  if not found then raise 'not allowed'; end if; end$$;
-- Uploaders may drop their own unfinished or failed uploads; finished photos are the organizer's call.
create function discard_upload(p_photo uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  delete from photos where id=p_photo and uploader=auth.uid() and is_member(album_id) and (uploaded_at is null or failed);
  if not found then raise 'not allowed'; end if; end$$;
create function retry_photo(p_photo uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  update photos set attempts=0, failed=false, problem=null, next_try_at=null
    where id=p_photo and thumb_key is null and uploaded_at is not null
      and (is_owner(album_id) or (uploader=auth.uid() and is_member(album_id)));
  if not found then raise 'not allowed'; end if; end$$;

create or replace function album_feed(p_album uuid, p_token text) returns jsonb language plpgsql security definer set search_path=public as $$
begin
  if not (is_member(p_album) or exists(select 1 from albums where id=p_album and invite=p_token and invite_on)) then raise 'not allowed'; end if;
  return (select jsonb_build_object('title',a.title,'member',is_member(a.id),'owner',coalesce(a.owner=auth.uid(),false),
    'invite',case when a.owner=auth.uid() then a.invite end,
    'name',coalesce((select name from members where album_id=a.id and user_id=auth.uid()),(select name from profiles where user_id=auth.uid())),
    'photos',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'thumb',p.thumb_key,
      'mine',coalesce(p.uploader=auth.uid(),false),
      'state',case when p.thumb_key is not null then 'ready' when p.uploaded_at is null then 'uploading' when p.failed then 'failed' else 'processing' end,
      'problem',p.problem,
      'waited',extract(epoch from now()-p.uploaded_at)::int,
      'likes',(select count(*) from likes l where l.photo_id=p.id),
      'liked',exists(select 1 from likes l where l.photo_id=p.id and l.user_id=auth.uid()),
      'comments',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'body',c.body,'name',m.name) order by c.created_at)
        from comments c join members m on m.album_id=a.id and m.user_id=c.author where c.photo_id=p.id),'[]'))
      order by coalesce(p.taken_at,p.created_at), p.id) from photos p where p.album_id=a.id
        -- Unfinished uploads are only shown to the person uploading and the organizer.
        and (p.uploaded_at is not null or p.uploader=auth.uid() or a.owner=auth.uid())),'[]'))
    from albums a where a.id=p_album); end$$;

commit;
