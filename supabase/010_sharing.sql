-- Run once, after 009_member_names.sql.
begin;

-- As before, and says who the organizer is.
create or replace function album_members(p_album uuid) returns jsonb language plpgsql security definer set search_path=public as $$
begin
  if not is_member(p_album) then raise 'not allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'name',m.name,'you',m.user_id=auth.uid(),'owner',m.user_id=a.owner)
      order by m.user_id<>a.owner, lower(m.name), m.user_id),'[]')
    from members m join albums a on a.id=m.album_id where m.album_id=p_album); end$$;

-- Their photos stay. Their comments are kept but not shown unless they join again.
create function drop_member(p_album uuid, p_user uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  delete from members where album_id=p_album and user_id=p_user
    and user_id<>(select owner from albums where id=p_album); -- the organizer always stays
  if not found then raise 'not allowed'; end if;
  -- Their captions come out of the book, so a PDF made before is out of date.
  update books set pdf_status=null, pdf_problem=null where album_id=p_album and pdf_status in ('ready','failed'); end$$;
revoke execute on function drop_member(uuid,uuid) from public, anon, authenticated;

-- Organizer only. The invite link changes too, so the old one can't be used to come back.
create function remove_member(p_album uuid, p_user uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  if not is_owner(p_album) then raise 'not allowed'; end if;
  perform drop_member(p_album,p_user);
  update albums set invite=replace(gen_random_uuid()::text,'-','') where id=p_album; end$$;

create function leave_album(p_album uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise 'not allowed'; end if;
  perform drop_member(p_album,auth.uid()); end$$;

commit;
