-- Run once, after 008_manage_albums.sql.
begin;

-- Who is in an album, so members can see who added each photo.
create function album_members(p_album uuid) returns jsonb language plpgsql security definer set search_path=public as $$
begin
  if not is_member(p_album) then raise 'not allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',user_id,'name',name,'you',user_id=auth.uid()) order by lower(name),user_id),'[]')
    from members where album_id=p_album); end$$;

commit;
