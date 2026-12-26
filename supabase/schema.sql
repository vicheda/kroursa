create table albums(id uuid primary key default gen_random_uuid(), owner uuid not null, title text not null,
  invite text not null default replace(gen_random_uuid()::text,'-',''), invite_on boolean not null default true);
create table members(album_id uuid references albums on delete cascade, user_id uuid, name text not null check(length(trim(name)) between 1 and 40), primary key(album_id,user_id));
create table photos(id uuid primary key default gen_random_uuid(), album_id uuid not null references albums on delete cascade,
  uploader uuid not null, original_key text not null, view_key text, thumb_key text, width int, height int, taken_at timestamptz, created_at timestamptz default now());
create table comments(id uuid primary key default gen_random_uuid(), photo_id uuid not null references photos on delete cascade,
  author uuid not null default auth.uid(), body text not null check(length(body) between 1 and 1000), created_at timestamptz default now());
create table likes(photo_id uuid references photos on delete cascade, user_id uuid default auth.uid(), primary key(photo_id,user_id));

create function is_member(a uuid) returns boolean language sql security definer set search_path=public as
  $$select exists(select 1 from members where album_id=a and user_id=auth.uid())$$;
create function is_owner(a uuid) returns boolean language sql security definer set search_path=public as
  $$select exists(select 1 from albums where id=a and owner=auth.uid())$$;
create function photo_album(p uuid) returns uuid language sql security definer set search_path=public as
  $$select album_id from photos where id=p$$;

create function create_album(p_title text, p_name text) returns uuid language plpgsql security definer set search_path=public as $$
declare a uuid; begin
  if auth.uid() is null then raise 'sign in'; end if;
  insert into albums(owner,title) values(auth.uid(),p_title) returning id into a;
  insert into members values(a,auth.uid(),p_name); return a; end$$;
create function join_album(p_album uuid, p_token text, p_name text) returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or not (is_member(p_album) or exists(select 1 from albums where id=p_album and invite=p_token and invite_on))
    then raise 'not allowed'; end if;
  insert into members values(p_album,auth.uid(),p_name) on conflict(album_id,user_id) do update set name=excluded.name; end$$;
create function add_photo(p_album uuid) returns photos language plpgsql security definer set search_path=public as $$
declare i uuid := gen_random_uuid(); r photos; begin
  if not is_member(p_album) then raise 'not allowed'; end if;
  if (select count(*) from photos where album_id=p_album)>=500 then raise 'album is full'; end if;
  insert into photos(id,album_id,uploader,original_key) values(i,p_album,auth.uid(),p_album||'/original/'||i) returning * into r; return r; end$$;
create function new_invite(p_album uuid, p_on boolean) returns text language plpgsql security definer set search_path=public as $$
declare t text; begin
  if not is_owner(p_album) then raise 'not allowed'; end if;
  update albums set invite=replace(gen_random_uuid()::text,'-',''), invite_on=p_on where id=p_album returning invite into t; return t; end$$;
create function album_feed(p_album uuid, p_token text) returns jsonb language plpgsql security definer set search_path=public as $$
begin
  if not (is_member(p_album) or exists(select 1 from albums where id=p_album and invite=p_token and invite_on)) then raise 'not allowed'; end if;
  return (select jsonb_build_object('title',a.title,'member',is_member(a.id),'owner',coalesce(a.owner=auth.uid(),false),
    'invite',case when a.owner=auth.uid() then a.invite end,
    'photos',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'thumb',p.thumb_key,
      'likes',(select count(*) from likes l where l.photo_id=p.id),
      'liked',exists(select 1 from likes l where l.photo_id=p.id and l.user_id=auth.uid()),
      'comments',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'body',c.body,'name',m.name) order by c.created_at)
        from comments c join members m on m.album_id=a.id and m.user_id=c.author where c.photo_id=p.id),'[]'))
      order by coalesce(p.taken_at,p.created_at)) from photos p where p.album_id=a.id),'[]'))
    from albums a where a.id=p_album); end$$;

alter table albums enable row level security; alter table members enable row level security;
alter table photos enable row level security; alter table comments enable row level security; alter table likes enable row level security;
revoke all on albums,members,photos,comments,likes from anon,authenticated;
grant select on photos,comments,likes to authenticated;
grant insert(photo_id,body), delete on comments to authenticated;
grant insert(photo_id), delete on likes to authenticated;
grant delete on photos to authenticated;
create policy p_read on photos for select using(is_member(album_id));
create policy p_del on photos for delete using(is_owner(album_id));
create policy c_read on comments for select using(is_member(photo_album(photo_id)));
create policy c_add on comments for insert with check(author=auth.uid() and is_member(photo_album(photo_id)));
create policy c_del on comments for delete using(author=auth.uid() or is_owner(photo_album(photo_id)));
create policy l_read on likes for select using(is_member(photo_album(photo_id)));
create policy l_add on likes for insert with check(user_id=auth.uid() and is_member(photo_album(photo_id)));
create policy l_del on likes for delete using(user_id=auth.uid());
alter publication supabase_realtime add table photos,comments,likes;
