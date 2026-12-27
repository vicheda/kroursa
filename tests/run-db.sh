#!/bin/sh
# Loads the schema and migration into a temporary database and runs the access tests.
set -e
cd "$(dirname "$0")/.."
db="photobook_test_$$"
createdb "$db"
trap 'dropdb "$db"' EXIT
psql -X -q -v ON_ERROR_STOP=1 "$db" -f tests/stub.sql -f supabase/schema.sql -f supabase/002.sql -f supabase/003.sql -f supabase/004_book_editing.sql -f supabase/005_page_editor.sql -f supabase/006_comments.sql -f supabase/007_all_captions.sql -f supabase/008_manage_albums.sql -f supabase/009_member_names.sql -f supabase/010_sharing.sql >/dev/null
psql -X -q "$db" -f tests/access.sql >/dev/null && echo "ALL ACCESS TESTS PASSED"
