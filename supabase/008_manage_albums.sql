-- Run once, after 007_all_captions.sql.
begin;

-- Changes the title wherever the layout still shows the old one; a reworded cover is left alone.
create function set_title(j jsonb, p_old text, p_new text) returns jsonb language sql immutable as $$
  select case jsonb_typeof(j)
    when 'array' then (select coalesce(jsonb_agg(set_title(v,p_old,p_new) order by n),'[]') from jsonb_array_elements(j) with ordinality x(v,n))
    when 'object' then case when j->>'type'='title' and j->>'text'=p_old then j||jsonb_build_object('text',p_new)
      else (select coalesce(jsonb_object_agg(k,case when k='title' and v=to_jsonb(p_old) then to_jsonb(p_new) else set_title(v,p_old,p_new) end),'{}')
        from jsonb_each(j) e(k,v)) end
    else j end$$;

create function rename_album(p_album uuid, p_title text) returns void language plpgsql security definer set search_path=public as $$
declare old text; t text := trim(p_title); begin
  if not is_owner(p_album) then raise 'not allowed'; end if;
  if t is null or length(t) not between 1 and 80 then raise 'bad title'; end if;
  select title into old from albums where id=p_album for update;
  if old=t then return; end if;
  update albums set title=t where id=p_album;
  -- A change makes any PDF out of date.
  update books set layout=set_title(layout,old,t), made_at=clock_timestamp(), pdf_status=null, pdf_problem=null where album_id=p_album; end$$;

-- Everything in the album goes with it; the triggers queue the stored files for the worker to delete.
create function delete_album(p_album uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  if not is_owner(p_album) then raise 'not allowed'; end if;
  delete from albums where id=p_album; end$$;

commit;
