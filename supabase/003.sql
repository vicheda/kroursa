-- Run once, after 002_milestone1.sql.
begin;

alter table comments add column starred boolean not null default false;
create table books(album_id uuid primary key references albums on delete cascade, layout jsonb not null, made_at timestamptz not null default now(),
  pdf_status text check(pdf_status in ('queued','working','ready','failed')), pdf_key text, pdf_problem text);
alter table books enable row level security;
revoke all on books from anon,authenticated;
grant all on books to service_role;

create function queue_book_delete() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if old.pdf_key is not null then insert into deleted_files(original_key,thumb_key) values(old.pdf_key,old.pdf_key); end if;
  return old; end$$;
create trigger books_queue_delete after delete on books for each row execute function queue_book_delete();

create function star_comment(p_comment uuid, p_on boolean) returns void language plpgsql security definer set search_path=public as $$
begin
  update comments set starred=p_on where id=p_comment and is_owner(photo_album(photo_id));
  if not found then raise 'not allowed'; end if; end$$;

create function book_data(p_album uuid) returns jsonb language plpgsql security definer set search_path=public as $$
begin
  if not is_owner(p_album) then raise 'not allowed'; end if;
  return (select jsonb_build_object('title',a.title,'layout',b.layout,'made_at',b.made_at,
    'pdf_status',b.pdf_status,'pdf_key',b.pdf_key,'pdf_problem',b.pdf_problem,
    'processing',(select count(*) from photos p where p.album_id=a.id and p.thumb_key is null and p.uploaded_at is not null and not p.failed),
    'photos',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'thumb',p.thumb_key,'width',p.width,'height',p.height,
      'taken_at',p.taken_at,'created_at',p.created_at,
      'captions',coalesce((select jsonb_agg(jsonb_build_object('name',m.name,'text',c.body) order by c.created_at, c.id)
        from comments c join members m on m.album_id=a.id and m.user_id=c.author where c.photo_id=p.id and c.starred),'[]')))
      from photos p where p.album_id=a.id and p.thumb_key is not null),'[]'))
    from albums a left join books b on b.album_id=a.id where a.id=p_album); end$$;

create function save_layout(p_album uuid, p_layout jsonb) returns void language plpgsql security definer set search_path=public as $$
begin
  if not is_owner(p_album) then raise 'not allowed'; end if;
  if jsonb_typeof(p_layout->'pages') is distinct from 'array' or octet_length(p_layout::text)>5000000 then raise 'bad layout'; end if;
  insert into books(album_id,layout) values(p_album,p_layout)
    on conflict(album_id) do update set layout=excluded.layout, made_at=clock_timestamp(), pdf_status=null, pdf_problem=null; end$$;

create function request_pdf(p_album uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  if not is_owner(p_album) or not exists(select 1 from books where album_id=p_album) then raise 'not allowed'; end if;
  update books set pdf_status='queued', pdf_problem=null where album_id=p_album and pdf_status is distinct from 'working'; end$$;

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
      'comments',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'body',c.body,'name',m.name,'starred',c.starred and a.owner=auth.uid()) order by c.created_at)
        from comments c join members m on m.album_id=a.id and m.user_id=c.author where c.photo_id=p.id),'[]'))
      order by coalesce(p.taken_at,p.created_at), p.id) from photos p where p.album_id=a.id
        -- Unfinished uploads are only shown to the person uploading and the organizer.
        and (p.uploaded_at is not null or p.uploader=auth.uid() or a.owner=auth.uid())),'[]'))
    from albums a where a.id=p_album); end$$;

commit;
