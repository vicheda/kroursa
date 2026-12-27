\set ON_ERROR_STOP 1
create function public.denied(q text) returns void language plpgsql as $$
begin begin execute q; exception when others then return; end; raise 'SHOULD HAVE FAILED: %',q; end$$;
create function public.check_that(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise 'CHECK FAILED: %', what; end if; end$$;

-- 1 owner, 2 friend, 3 late stranger, 4 unconfirmed email on the approved list
insert into auth.users values
  ('00000000-0000-0000-0000-000000000001','Owner@Example.com',now()),
  ('00000000-0000-0000-0000-000000000002','friend@example.com',now()),
  ('00000000-0000-0000-0000-000000000003','late@example.com',now()),
  ('00000000-0000-0000-0000-000000000004','faker@example.com',null);
insert into approved_creators values('owner@example.com'),('faker@example.com');

set role authenticated;
-- Only approved, confirmed people create albums
set test.uid='00000000-0000-0000-0000-000000000002';
select denied($$select create_album('No','Friend')$$);
set test.uid='00000000-0000-0000-0000-000000000004';
select denied($$select create_album('No','Faker')$$);
set test.uid='';
select denied($$select create_album('No','Anon')$$);
select denied($$insert into approved_creators values('x@example.com')$$);
set test.uid='00000000-0000-0000-0000-000000000001';
select denied('select * from approved_creators');
select create_album('Trip','Owner') as a \gset
select new_invite(:'a',true) as t \gset
select (add_photo(:'a',100,'own')).id as p \gset
select finish_upload(:'p');
select denied(format('select add_photo(%L,%s,%L)',:'a',52428801,'big'));
select denied(format('select add_photo(%L)',:'a'));

set test.uid='00000000-0000-0000-0000-000000000002';
select denied(format('select album_feed(%L,%L)',:'a','wrong'));
select denied(format('select add_photo(%L,100,%L)',:'a','x'));
select denied(format('insert into comments(photo_id,body) values(%L,%L)',:'p','x'));
select denied('select * from albums');
select denied('select * from deleted_files');
select join_album(:'a',:'t','Friend');
insert into comments(photo_id,body) values(:'p','ha 😂 ¡qué día!');
insert into likes(photo_id) values(:'p');
delete from photos;
select check_that(count(*)=1,'member cannot remove photos') from photos;
select denied(format('select discard_upload(%L)',:'p'));
select denied(format('select my_upload(%L)',:'p'));
select denied(format('select finish_upload(%L)',:'p'));
select denied(format('select set_upload_id(%L,%L)',:'p','x'));
select denied(format('update photos set failed=true where id=%L',:'p'));

-- Resume: same file returns the same row
select (add_photo(:'a',200,'f')).id as q \gset
select check_that((add_photo(:'a',200,'f')).id=:'q'::uuid,'same file resumes');
select set_upload_id(:'q','up-1');

-- Unfinished uploads are hidden from others
set test.uid='';
select check_that(jsonb_array_length(album_feed(:'a',:'t')->'photos')=1,'link viewer sees finished photos only');
select denied(format('select retry_photo(%L)',:'p'));
select denied(format('select discard_upload(%L)',:'q'));
set test.uid='00000000-0000-0000-0000-000000000001';
select check_that(jsonb_array_length(album_feed(:'a',:'t')->'photos')=2,'organizer sees unfinished');
select denied(format('select finish_upload(%L)',:'q'));

-- Retry: uploader or organizer only
reset role;
update photos set uploaded_at=now(), failed=true, attempts=5, problem='other' where id=:'q';
set role authenticated;
set test.uid='00000000-0000-0000-0000-000000000003';
select denied(format('select retry_photo(%L)',:'q'));
set test.uid='00000000-0000-0000-0000-000000000002';
select retry_photo(:'q');
reset role;
select check_that(not failed and attempts=0 and problem is null,'retry resets') from photos where id=:'q';
update photos set failed=true where id=:'q';
set role authenticated;

-- Display name changes everywhere
select set_name('  Renamed ');
select check_that(album_feed(:'a',:'t')->>'name'='Renamed','own name');
select check_that(album_feed(:'a',:'t')::text like '%"name": "Renamed"%','name on comments');
select denied($$select set_name('   ')$$);

-- Removal queues the files for deletion
select discard_upload(:'q');
set test.uid='00000000-0000-0000-0000-000000000001';
delete from photos where id=:'p';
reset role;
select check_that(count(*)=2,'both removals queued') from deleted_files;
select check_that(bool_and(thumb_key like '%/thumb/%.jpg' and original_key like '%/original/%'),'keys') from deleted_files;
select check_that(count(*)=1,'upload id kept for abort') from deleted_files where upload_id='up-1';
set role authenticated;

select new_invite(:'a',false);
set test.uid='00000000-0000-0000-0000-000000000003';
select denied(format('select join_album(%L,%L,%L)',:'a',:'t','Late'));
select check_that(count(*)=0,'outsider sees no comments') from comments;

-- Milestone 2: stars and the book belong to the organizer
set test.uid='00000000-0000-0000-0000-000000000001';
select create_album('Book','Owner') as b \gset
select new_invite(:'b',true) as bt \gset
select (add_photo(:'b',100,'bk')).id as bp \gset
select finish_upload(:'bp');
reset role; update photos set thumb_key='t', width=10, height=10 where id=:'bp'; set role authenticated;
set test.uid='00000000-0000-0000-0000-000000000002';
select join_album(:'b',:'bt','Friend');
insert into comments(photo_id,body) values(:'bp','keep me');
reset role; select id as c from comments where body='keep me' \gset
set role authenticated;
select denied(format('select star_comment(%L,true)',:'c'));
select denied(format('update comments set starred=true where id=%L',:'c'));
select denied(format('insert into comments(photo_id,body,starred) values(%L,%L,true)',:'bp','self'));
select check_that(book_data(:'b')->>'owner'='false' and book_data(:'b')->>'pdf_key' is null,'friend reads the book, no pdf');
select denied(format('select save_layout(%L,%L)',:'b','{"pages":[]}'));
select denied(format('select request_pdf(%L)',:'b'));
select denied('select * from books');
set test.uid='';
select denied(format('select book_data(%L)',:'b'));
select denied(format('select star_comment(%L,true)',:'c'));
set test.uid='00000000-0000-0000-0000-000000000001';
select check_that(book_data(:'b')->'photos'->0->'captions'->0->>'text'='keep me','every comment is a caption');
select star_comment(:'c',true);
select check_that(book_data(:'b')->'photos'->0->'captions'->0->>'text'='keep me','starred comment in book');
select check_that(album_feed(:'b','')::text like '%"starred": true%','organizer sees star');
set test.uid='00000000-0000-0000-0000-000000000002';
select check_that(album_feed(:'b','')::text not like '%"starred": true%','friend does not');
set test.uid='00000000-0000-0000-0000-000000000001';
select denied(format('select request_pdf(%L)',:'b'));
select denied(format('select save_layout(%L,%L)',:'b','{"pages":1}'));
select save_layout(:'b','{"pages":[{"items":[],"text":[{"name":"Friend","text":"keep me"}]}]}');
set test.uid='00000000-0000-0000-0000-000000000002';
delete from comments where id=:'c';
set test.uid='00000000-0000-0000-0000-000000000001';
select check_that(book_data(:'b')->'layout'->'pages'->0->'text'->0->>'text'='keep me','layout keeps its copy');
select request_pdf(:'b');
select check_that(book_data(:'b')->>'pdf_status'='queued','queued');
select save_layout(:'b','{"pages":[]}');
select check_that(book_data(:'b')->>'pdf_status' is null,'new layout cancels the old export');
reset role;
update books set pdf_key='old.pdf' where album_id=:'b';
delete from books where album_id=:'b';
select check_that(count(*)=1,'pdf queued for deletion') from deleted_files where original_key='old.pdf';

-- Caption edits: only the author. Page order: only the organizer.
set role authenticated;
set test.uid='00000000-0000-0000-0000-000000000002';
insert into comments(photo_id,body) values(:'bp','friend words');
reset role; select id as fc from comments where body='friend words' \gset
set role authenticated;
set test.uid='00000000-0000-0000-0000-000000000001';
select star_comment(:'fc',true);
select save_layout(:'b',jsonb_build_object('pages',jsonb_build_array(
  '{"title":"Book","items":[]}'::jsonb,
  jsonb_build_object('items',jsonb_build_array(jsonb_build_object('photo',:'bp','captions',jsonb_build_array(jsonb_build_object('id',:'fc','name','Friend','text','friend words'))))),
  jsonb_build_object('items','[]'::jsonb,'text',jsonb_build_array(jsonb_build_object('id',:'fc','name','Friend','text','friend words'))))));
select denied(format('select edit_caption(%L,%L,%L)',:'b',:'fc','organizer rewrite'));
select denied(format('update comments set book_text=%L where id=%L','x',:'fc'));
set test.uid='00000000-0000-0000-0000-000000000003';
select denied(format('select edit_caption(%L,%L,%L)',:'b',:'fc','stranger'));
select denied(format('select book_data(%L)',:'b'));
set test.uid='';
select denied(format('select edit_caption(%L,%L,%L)',:'b',:'fc','anon'));
set test.uid='00000000-0000-0000-0000-000000000002';
select denied(format('select edit_caption(%L,%L,%L)',:'a',:'fc','wrong album'));
select denied(format('select edit_caption(%L,%L,%L)',:'b',:'fc',repeat('x',1001)));
select edit_caption(:'b',:'fc','  friend rewritten ');
select check_that(book_data(:'b')->'layout'->'pages'->1->'items'->0->'captions'->0->>'text'='friend rewritten','page caption updated');
select check_that(book_data(:'b')->'layout'->'pages'->2->'text'->0->>'text'='friend rewritten','text page updated');
select check_that(book_data(:'b')->'photos'->0->'captions'->0->>'text'='friend rewritten','a remade layout keeps the edit');
select check_that(album_feed(:'b','')::text like '%friend words%','album comment unchanged');
select edit_caption(:'b',:'fc','');
select check_that(book_data(:'b')->'layout'->'pages'->2->'text'->0->>'text'='friend words','empty restores the original');
select book_data(:'b')->>'made_at' as at \gset
select denied(format('select reorder_pages(%L,%L,%L)',:'b',:'at','{0,2,1}'));
set test.uid='00000000-0000-0000-0000-000000000001';
select denied(format('select reorder_pages(%L,%L,%L)',:'b',:'at','{1,0,2}'));
select denied(format('select reorder_pages(%L,%L,%L)',:'b',:'at','{0,1,1}'));
select denied(format('select reorder_pages(%L,%L,%L)',:'b',:'at','{0,1}'));
select reorder_pages(:'b',:'at','{0,2,1}');
select check_that(book_data(:'b')->'layout'->'pages'->1 ? 'text','pages moved');
select denied(format('select reorder_pages(%L,%L,%L)',:'b',:'at','{0,2,1}'));

-- Page editor: only the organizer arranges, and saving can't rewrite anyone's words
set test.uid='00000000-0000-0000-0000-000000000002';
select denied(format('select save_pages(%L,%L)',:'b','{"pages":[]}'));
set test.uid='';
select denied(format('select save_pages(%L,%L)',:'b','{"pages":[]}'));
set test.uid='00000000-0000-0000-0000-000000000001';
select save_pages(:'b',jsonb_build_object('pages',jsonb_build_array(jsonb_build_object('elements',jsonb_build_array(
  jsonb_build_object('id','e1','type','comment','comment',:'fc','name','Friend','text','organizer rewrite','x',1),
  jsonb_build_object('id','e2','type','text','text','my own note'))))));
select check_that(book_data(:'b')->'layout'->'pages'->0->'elements'->0->>'text'='friend words','friend words kept');
select check_that(book_data(:'b')->'layout'->'pages'->0->'elements'->0->>'x'='1','position saved');
select check_that(book_data(:'b')->'layout'->'pages'->0->'elements'->1->>'text'='my own note','own text box saved');
set test.uid='00000000-0000-0000-0000-000000000002';
select edit_caption(:'b',:'fc','new friend words');
select check_that(book_data(:'b')->'layout'->'pages'->0->'elements'->0->>'text'='new friend words','edit reaches the editor layout');
set test.uid='00000000-0000-0000-0000-000000000001';
select denied(format('select save_pages(%L,%L)',:'a','{"pages":1}'));

-- Comments: only the author rewords them, and pages already laid out keep their wording
set test.uid='00000000-0000-0000-0000-000000000001';
select denied(format('select edit_comment(%L,%L)',:'fc','organizer rewrite'));
select check_that(not (album_feed(:'b','')->'photos')::text like '%"mine": true, "name": "Friend"%','organizer does not own it');
set test.uid='';
select denied(format('select edit_comment(%L,%L)',:'fc','stranger'));
set test.uid='00000000-0000-0000-0000-000000000002';
select denied(format('select edit_comment(%L,%L)',:'fc','   '));
select edit_comment(:'fc','edited on the album');
select check_that(album_feed(:'b','')::text like '%edited on the album%','author can edit');
select check_that(album_feed(:'b','')->>'has_book'='false','friend is not told about the book');
set test.uid='00000000-0000-0000-0000-000000000001';
select check_that(album_feed(:'b','')->>'has_book'='true','organizer is');
select save_pages(:'b',book_data(:'b')->'layout');
select check_that(book_data(:'b')->'layout'->'pages'->0->'elements'->0->>'text'='new friend words','page keeps its wording');
set test.uid='00000000-0000-0000-0000-000000000002';
delete from comments where id=:'fc';
select check_that(not album_feed(:'b','')::text like '%edited on the album%','author can delete');

-- Who is in the album: members only
set test.uid='00000000-0000-0000-0000-000000000002';
select check_that(album_members(:'b')::text like '%"you": true%','member sees who is in the album');
set test.uid='00000000-0000-0000-0000-000000000009';
select denied(format('select album_members(%L)',:'b'));
set test.uid='';
select denied(format('select album_members(%L)',:'b'));

-- Sharing: the organizer removes people, anyone else may leave
\set friend '00000000-0000-0000-0000-000000000002'
\set me '00000000-0000-0000-0000-000000000001'
set test.uid=:'friend';
select denied(format('select remove_member(%L,%L)',:'b',:'me'));
set role authenticated;
select denied(format('select drop_member(%L,%L)',:'b',:'me'));
reset role;
set test.uid=:'me';
select denied(format('select leave_album(%L)',:'b'));
select denied(format('select remove_member(%L,%L)',:'b',:'me'));
select album_feed(:'b','')->>'invite' as before \gset
set test.uid=:'friend';
select leave_album(:'b');
select denied(format('select album_members(%L)',:'b'));
select join_album(:'b',:'before','Friend');
set test.uid=:'me';
select remove_member(:'b',:'friend');
set test.uid=:'friend';
select denied(format('select join_album(%L,%L,%L)',:'b',:'before','Friend'));

-- Renaming and deleting: organizer only
set test.uid='00000000-0000-0000-0000-000000000002';
select denied(format('select rename_album(%L,%L)',:'b','taken over'));
select denied(format('select delete_album(%L)',:'b'));
set test.uid='';
select denied(format('select delete_album(%L)',:'b'));
set test.uid='00000000-0000-0000-0000-000000000001';
select denied(format('select rename_album(%L,%L)',:'b','   '));
select save_pages(:'b',jsonb_build_object('pages',jsonb_build_array(
  jsonb_build_object('title',book_data(:'b')->>'title'),
  jsonb_build_object('elements',jsonb_build_array(jsonb_build_object('type','title','text','my own heading'))))));
select rename_album(:'b',' Renamed ');
select check_that(book_data(:'b')->>'title'='Renamed','album renamed');
select check_that(book_data(:'b')->'layout'->'pages'->0->>'title'='Renamed','cover renamed');
select check_that(book_data(:'b')->'layout'->'pages'->1->'elements'->0->>'text'='my own heading','own heading kept');
select delete_album(:'b');
select denied(format('select book_data(%L)',:'b'));
