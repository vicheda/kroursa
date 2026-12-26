# Photo book, milestones 1 and 2
## Setup
1. Supabase: in the SQL editor run `supabase/schema.sql`, then `supabase/002.sql`, then `supabase/003.sql`, then `supabase/004_book_editing.sql`, then `supabase/005_page_editor.sql`, then `supabase/006_comments.sql`, then `supabase/007_all_captions.sql`. Enable Email and Google sign-in; add `http://localhost:3000/**` to redirect URLs.
2. Approve who may create albums (SQL editor, lowercase email):
   `insert into approved_creators values ('you@example.com') on conflict do nothing;`
   People who already own an album are approved by the migration. Delete the row to revoke.
3. R2: create a private bucket. CORS policy (use your app's exact address):
   ```json
   [{"AllowedOrigins":["http://localhost:3000"],"AllowedMethods":["GET","PUT"],"AllowedHeaders":["content-type"]}]
   ```
4. Copy `.env.example` to `.env.local` and fill in every line.
5. `npm install`, then `npm run dev` and, in a second terminal, `npm run worker`. Restart both after changing `.env.local`.

## The book
The organizer stars comments on the album page, then opens **Make the book**: choose bleed and margin, make the layout, export. The worker makes the PDF with its own headless Chromium (installed by `npm install`), from the originals at up to 300 DPI.

- Template: 8 × 8 in, photos in date order, never cropped. Two landscapes stack and two portraits sit side by side when taken the same day. Long comments continue on extra pages. Photos with no capture date are ordered by upload date and get no date heading.
- The saved layout holds copies of the title, names and starred comments. Make it again to pick up changes.
- Page editor (organizer): move, resize, crop, lock and remove each photo, date, title and comment; put several photos on a page with preset layouts; add text, add and reorder pages; undo. Changes save automatically. Remaking the layout replaces the arrangement.
- Album members can open the book and reword their own captions (the album comment stays as posted). Nobody can reword another person's comment.
- Photos print inside the margin, so nothing runs into the bleed. Colours are sRGB.
- Not handled: a separate cover file, or rounding to an even page count.

## Look and flow
`/` is the welcome page (artwork in `app/assets`); your books are at `/books`. Create album → add photos → edit → preview → export. The app uses Space Mono for headings. Printed book pages use Fraunces (also embedded in the PDF).

## Uploads
JPG, PNG, WebP and HEIC up to 50 MB, sent in 5 MB parts. An interrupted upload resumes when the same file is chosen again (within a week).

## Stuck photos
The photo card says what went wrong and offers Retry; the worker's terminal has the underlying error. The worker retries a photo 5 times; setup problems (keys, network) don't count against it.

## Tests
- `npm test`: upload, image, signing and worker logic.
- `npm run test:db`: access rules on a throwaway local Postgres database (needs `psql` and `createdb`).
# kroursa
# kroursa
