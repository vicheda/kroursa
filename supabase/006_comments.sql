-- Run once, after 005_page_editor.sql.
begin;

-- Only the person who wrote a comment may change its words.
create function edit_comment(p_comment uuid, p_body text) returns void language plpgsql security definer set search_path=public as $$
begin
  update comments set body=trim(p_body) where id=p_comment and author=auth.uid() and is_member(photo_album(photo_id));
  if not found then raise 'not allowed'; end if; end$$;

-- As before, but a comment already on a page keeps the wording it has there,
-- so editing or saving doesn't change the book behind anyone's back.
create or replace function save_pages(p_album uuid, p_layout jsonb) returns void language plpgsql security definer set search_path=public as $$
declare l jsonb := p_layout; old jsonb; c record; begin
  if not is_owner(p_album) then raise 'not allowed'; end if;
  if jsonb_typeof(l->'pages') is distinct from 'array' or octet_length(l::text)>5000000 then raise 'bad layout'; end if;
  select layout into old from books where album_id=p_album for update;
  if not found then raise 'not allowed'; end if;
  for c in select m.id, coalesce(m.book_text,m.body) t from comments m join photos p on p.id=m.photo_id
      where p.album_id=p_album and position(m.id::text in p_layout::text)>0 loop
    l := set_caption(l,c.id::text,coalesce(jsonb_path_query_first(old,
      'strict $.** ? (@.comment == $c || (@.id == $c && exists(@.name))).text',jsonb_build_object('c',c.id))#>>'{}', c.t));
  end loop;
  update books set layout=l, made_at=clock_timestamp(), pdf_status=null, pdf_problem=null where album_id=p_album; end$$;

create or replace function album_feed(p_album uuid, p_token text) returns jsonb language plpgsql security definer set search_path=public as $$
begin
  if not (is_member(p_album) or exists(select 1 from albums where id=p_album and invite=p_token and invite_on)) then raise 'not allowed'; end if;
  return (select jsonb_build_object('title',a.title,'member',is_member(a.id),'owner',coalesce(a.owner=auth.uid(),false),
    'has_book',coalesce(a.owner=auth.uid(),false) and exists(select 1 from books k where k.album_id=a.id and k.layout is not null),
    'invite',case when a.owner=auth.uid() then a.invite end,
    'name',coalesce((select name from members where album_id=a.id and user_id=auth.uid()),(select name from profiles where user_id=auth.uid())),
    'photos',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'thumb',p.thumb_key,
      'mine',coalesce(p.uploader=auth.uid(),false),
      -- Whether the photo is on a page. Only the organizer is told.
      'in_book',a.owner=auth.uid() and exists(select 1 from books k where k.album_id=a.id and position(p.id::text in k.layout::text)>0),
      'state',case when p.thumb_key is not null then 'ready' when p.uploaded_at is null then 'uploading' when p.failed then 'failed' else 'processing' end,
      'problem',p.problem,
      'waited',extract(epoch from now()-p.uploaded_at)::int,
      'likes',(select count(*) from likes l where l.photo_id=p.id),
      'liked',exists(select 1 from likes l where l.photo_id=p.id and l.user_id=auth.uid()),
      'comments',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'body',c.body,'name',m.name,'mine',coalesce(c.author=auth.uid(),false),'starred',c.starred and a.owner=auth.uid()) order by c.created_at)
        from comments c join members m on m.album_id=a.id and m.user_id=c.author where c.photo_id=p.id),'[]'))
      order by coalesce(p.taken_at,p.created_at), p.id) from photos p where p.album_id=a.id
        -- Unfinished uploads are only shown to the person uploading and the organizer.
        and (p.uploaded_at is not null or p.uploader=auth.uid() or a.owner=auth.uid())),'[]'))
    from albums a where a.id=p_album); end$$;

commit;
