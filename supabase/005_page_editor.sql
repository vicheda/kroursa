-- Run once, after 004_book_editing.sql.
begin;

-- Sets the wording of one comment wherever it appears in a layout.
create function set_caption(j jsonb, p_id text, p_text text) returns jsonb language sql immutable as $$
  select case jsonb_typeof(j)
    when 'array' then (select coalesce(jsonb_agg(set_caption(v,p_id,p_text) order by n),'[]') from jsonb_array_elements(j) with ordinality x(v,n))
    when 'object' then case when j->>'comment'=p_id or (j ? 'name' and j->>'id'=p_id) then j||jsonb_build_object('text',p_text)
      else (select coalesce(jsonb_object_agg(k,set_caption(v,p_id,p_text)),'{}') from jsonb_each(j) e(k,v)) end
    else j end$$;

create or replace function edit_caption(p_album uuid, p_comment uuid, p_text text) returns void language plpgsql security definer set search_path=public as $$
declare t text; l jsonb; n jsonb; begin
  update comments set book_text=nullif(trim(p_text),'')
    where id=p_comment and author=auth.uid() and photo_album(photo_id)=p_album and is_member(p_album)
    returning coalesce(book_text,body) into t;
  if not found then raise 'not allowed'; end if;
  select layout into l from books where album_id=p_album for update;
  if l is null then return; end if;
  n := set_caption(l,p_comment::text,t);
  if n<>l then update books set layout=n, made_at=clock_timestamp(), pdf_status=null, pdf_problem=null where album_id=p_album; end if; end$$;

-- The organizer's arrangement. Comment wording always comes from the comment itself,
-- so nobody else's words can be rewritten here, and an edit made meanwhile isn't lost.
create function save_pages(p_album uuid, p_layout jsonb) returns void language plpgsql security definer set search_path=public as $$
declare l jsonb := p_layout; c record; begin
  if not is_owner(p_album) then raise 'not allowed'; end if;
  if jsonb_typeof(l->'pages') is distinct from 'array' or octet_length(l::text)>5000000 then raise 'bad layout'; end if;
  perform 1 from books where album_id=p_album for update;
  if not found then raise 'not allowed'; end if;
  for c in select m.id, coalesce(m.book_text,m.body) t from comments m join photos p on p.id=m.photo_id
      where p.album_id=p_album and position(m.id::text in p_layout::text)>0 loop
    l := set_caption(l,c.id::text,c.t);
  end loop;
  update books set layout=l, made_at=clock_timestamp(), pdf_status=null, pdf_problem=null where album_id=p_album; end$$;

commit;
