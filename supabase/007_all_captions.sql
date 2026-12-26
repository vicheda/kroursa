-- Run once, after 006_comments.sql.
begin;

-- Every comment on a photo is a caption; starring is no longer needed.
create or replace function book_data(p_album uuid) returns jsonb language plpgsql security definer set search_path=public as $$
begin
  if not is_member(p_album) then raise 'not allowed'; end if;
  return (select jsonb_build_object('title',a.title,'all_captions',true,'layout',b.layout,'made_at',b.made_at,'owner',a.owner=auth.uid(),
    'pdf_status',case when a.owner=auth.uid() then b.pdf_status end,'pdf_key',case when a.owner=auth.uid() then b.pdf_key end,
    'pdf_problem',case when a.owner=auth.uid() then b.pdf_problem end,
    -- The caller's own comments: the only captions they may edit.
    'mine',coalesce((select jsonb_agg(c.id) from comments c join photos p on p.id=c.photo_id where p.album_id=a.id and c.author=auth.uid()),'[]'),
    'processing',(select count(*) from photos p where p.album_id=a.id and p.thumb_key is null and p.uploaded_at is not null and not p.failed),
    'photos',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'thumb',p.thumb_key,'width',p.width,'height',p.height,
      'taken_at',p.taken_at,'created_at',p.created_at,
      'captions',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',m.name,'text',coalesce(c.book_text,c.body)) order by c.created_at, c.id)
        from comments c join members m on m.album_id=a.id and m.user_id=c.author where c.photo_id=p.id),'[]')))
      from photos p where p.album_id=a.id and p.thumb_key is not null),'[]'))
    from albums a left join books b on b.album_id=a.id where a.id=p_album); end$$;

-- A PDF made before a comment changed is out of date.
create function stale_pdf() returns trigger language plpgsql security definer set search_path=public as $$
begin
  update books set pdf_status=null, pdf_problem=null
    where album_id=photo_album(case when tg_op='DELETE' then old.photo_id else new.photo_id end) and pdf_status in ('ready','failed');
  return null; end$$;
create trigger comments_stale_pdf after insert or delete or update of body, book_text on comments for each row execute function stale_pdf();

commit;
