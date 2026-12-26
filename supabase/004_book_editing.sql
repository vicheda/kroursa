-- Run once, after 003_milestone2.sql.
begin;

-- The wording used in the book, when its author has changed it. The album comment stays as posted.
alter table comments add column book_text text check(book_text is null or length(book_text) between 1 and 1000);

create or replace function book_data(p_album uuid) returns jsonb language plpgsql security definer set search_path=public as $$
begin
  if not is_member(p_album) then raise 'not allowed'; end if;
  return (select jsonb_build_object('title',a.title,'layout',b.layout,'made_at',b.made_at,'owner',a.owner=auth.uid(),
    'pdf_status',case when a.owner=auth.uid() then b.pdf_status end,'pdf_key',case when a.owner=auth.uid() then b.pdf_key end,
    'pdf_problem',case when a.owner=auth.uid() then b.pdf_problem end,
    -- The caller's own comments: the only captions they may edit.
    'mine',coalesce((select jsonb_agg(c.id) from comments c join photos p on p.id=c.photo_id where p.album_id=a.id and c.author=auth.uid()),'[]'),
    'processing',(select count(*) from photos p where p.album_id=a.id and p.thumb_key is null and p.uploaded_at is not null and not p.failed),
    'photos',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'thumb',p.thumb_key,'width',p.width,'height',p.height,
      'taken_at',p.taken_at,'created_at',p.created_at,
      'captions',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',m.name,'text',coalesce(c.book_text,c.body)) order by c.created_at, c.id)
        from comments c join members m on m.album_id=a.id and m.user_id=c.author where c.photo_id=p.id and c.starred),'[]')))
      from photos p where p.album_id=a.id and p.thumb_key is not null),'[]'))
    from albums a left join books b on b.album_id=a.id where a.id=p_album); end$$;

create function replace_caption(p_list jsonb, p_id uuid, p_text text) returns jsonb language sql immutable as
  $$select coalesce(jsonb_agg(case when c->>'id'=p_id::text then c||jsonb_build_object('text',p_text) else c end order by n),'[]')
    from jsonb_array_elements(p_list) with ordinality x(c,n)$$;

-- Only the person who wrote a comment may reword it. Empty text goes back to the original.
create function edit_caption(p_album uuid, p_comment uuid, p_text text) returns void language plpgsql security definer set search_path=public as $$
declare t text; l jsonb; n jsonb; begin
  update comments set book_text=nullif(trim(p_text),'')
    where id=p_comment and author=auth.uid() and photo_album(photo_id)=p_album and is_member(p_album)
    returning coalesce(book_text,body) into t;
  if not found then raise 'not allowed'; end if;
  select layout into l from books where album_id=p_album for update;
  if l is null then return; end if;
  select jsonb_set(l,'{pages}',coalesce(jsonb_agg(
      case when pg ? 'text' then pg||jsonb_build_object('text',replace_caption(pg->'text',p_comment,t))
      else pg||jsonb_build_object('items',coalesce((select jsonb_agg(
          case when it ? 'captions' then it||jsonb_build_object('captions',replace_caption(it->'captions',p_comment,t)) else it end order by k)
        from jsonb_array_elements(pg->'items') with ordinality y(it,k)),'[]')) end order by i),'[]'))
    into n from jsonb_array_elements(l->'pages') with ordinality x(pg,i);
  -- A change makes any PDF out of date.
  if n<>l then update books set layout=n, made_at=clock_timestamp(), pdf_status=null, pdf_problem=null where album_id=p_album; end if; end$$;

create function reorder_pages(p_album uuid, p_made_at timestamptz, p_order int[]) returns void language plpgsql security definer set search_path=public as $$
declare b books; n int; begin
  if not is_owner(p_album) then raise 'not allowed'; end if;
  select * into b from books where album_id=p_album for update;
  if not found or b.made_at is distinct from p_made_at then raise 'book changed'; end if;
  n := jsonb_array_length(b.layout->'pages');
  if p_order[1] is distinct from 0 or array(select unnest(p_order) order by 1) is distinct from array(select generate_series(0,n-1))
    then raise 'bad order'; end if;
  update books set layout=b.layout||jsonb_build_object('reordered',true,'pages',(select jsonb_agg(b.layout->'pages'->o order by i)
      from unnest(p_order) with ordinality u(o,i))), made_at=clock_timestamp(), pdf_status=null, pdf_problem=null
    where album_id=p_album; end$$;

commit;
