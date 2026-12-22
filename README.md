# MONO FINANCE — Personal Budget Dashboard

Mobile-first private finance dashboard:
- Google Sheets remains the source of truth.
- Apps Script syncs spreadsheet snapshots to Supabase.
- Supabase Auth + Row Level Security protect each user's data.
- Supabase Realtime updates the dashboard when the snapshot changes.
- GitHub Pages hosts only static HTML/CSS/JS. No personal transactions or service secrets belong in the repository.

## 0. Important privacy note

GitHub Pages websites are publicly reachable, even when the source repository is private. The dashboard therefore uses a login screen and Supabase RLS to protect the actual finance data. Never publish your spreadsheet, transaction exports, passwords, `service_role` key, or webhook secret in this repository.

For a GitHub Free account, Pages generally requires a public repository. The code in this starter contains placeholders only and no personal transactions, so it can be public safely after review. A private GitHub repository does **not** make the deployed Pages website private.

## 1. Create the Supabase project

1. Create a project at https://supabase.com/dashboard.
2. In Authentication → Users, create your own user (email + strong password). Disable public sign-ups in Auth settings if the project is only for you.
3. Copy the Project URL and the publishable key (or legacy anon key) from Project Settings → API.
4. Open SQL Editor and run `supabase/schema.sql`.
5. In Database → Publications, verify `finance_snapshots` is enabled in `supabase_realtime`. The SQL also attempts to add it.
6. Copy your Auth user's UUID from Authentication → Users. This is your `FINANCE_OWNER_USER_ID`.

## 2. Configure the Supabase Edge Function

Install the Supabase CLI, log in, link the project, then set secrets and deploy:

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase secrets set GOOGLE_SYNC_SECRET="PASTE_A_LONG_RANDOM_SECRET"
supabase secrets set FINANCE_OWNER_USER_ID="YOUR_AUTH_USER_UUID"
supabase functions deploy sheets-sync --no-verify-jwt
```

Generate a unique random secret (at least 32 random characters). Use the exact same value in Apps Script Script Properties. Do not put the service role key in browser files, GitHub, or Google Sheet cells. The Edge Function receives the service role key from its server-side environment automatically as `SUPABASE_SERVICE_ROLE_KEY`.

## 3. Configure the frontend

Edit `assets/js/config.js`:

```js
export const SUPABASE_URL = "https://YOUR_PROJECT_REF.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "YOUR_PUBLISHABLE_OR_ANON_KEY";
```

The publishable/anon key is designed for browser use. RLS is the security boundary. Never paste a secret/service_role key here.

## 4. Convert the Excel workbook to Google Sheets

1. Upload `Budget-Kos-Bulanan-baru.xlsx` to your Google Drive.
2. Open it with Google Sheets and choose File → Save as Google Sheets.
3. Check all five sheets are preserved:
   - Dashboard
   - Catatan
   - Rincian
   - Pengaturan
   - Rincian Makanan
4. Confirm the input ranges still match the script:
   - `Pengaturan!C4` month, `C5` monthly budget, `C6` warning threshold
   - `Pengaturan!B11:E18` category allocations
   - `Catatan!C8:K207` transactions
   - `Rincian Makanan!B3:D20` optional food-plan detail
5. The workbook labels rows 8–18 as sample data. Decide whether to keep or clear those transactions before the first sync. Do not delete the column M helper formulas if you still use the Excel/Sheets top-10 analysis.
6. Note: the uploaded workbook has a formula in `Catatan!K10` where the Notes column normally lives. The Apps Script detects formula cells and omits them from the `notes` field rather than copying the calculated value as a note.

## 5. Install the Google Apps Script

1. In the converted Google Sheet, open Extensions → Apps Script.
2. Replace the editor content with `google-apps-script/Code.gs`.
3. Open Project Settings → Script Properties and add:
   - `SUPABASE_SYNC_URL` = `https://YOUR_PROJECT_REF.supabase.co/functions/v1/sheets-sync`
   - `GOOGLE_SYNC_SECRET` = the exact secret set on the Edge Function
4. Save the script.
5. Run `installFinanceTriggers` once from the Apps Script editor and approve Google permissions.
6. Run `syncToSupabase` once manually to send the initial snapshot.
7. Check Apps Script → Executions for a successful run.

The installable edit trigger reacts to direct user edits in relevant cells. A five-minute time-driven trigger is included as a recovery/backup sync. Google Apps Script edit triggers do not fire for edits made by another script or API, so use the menu item “MONO FINANCE → Sync sekarang” or wait for the scheduled backup after programmatic changes.

## 6. Deploy to GitHub Pages

1. Create a repository named `mono-finance-dashboard`.
2. Review the source; it should contain placeholders only, not private data or secrets.
3. Upload the contents of this folder to the repository root.
4. Open Settings → Pages.
5. Under Build and deployment, select Deploy from a branch → `main` → `/ (root)`.
6. Save and wait for the Pages deployment.
7. Open the published URL, sign in with the Supabase Auth account you created.

GitHub Pages is static hosting. The private data stays in Supabase and is returned only to the authenticated owner under RLS.

## 7. Test checklist

- [ ] Sign in works.
- [ ] Signed-out visitor sees only the login screen.
- [ ] Signed-in owner sees the initial snapshot.
- [ ] Another signed-in user cannot read the owner's snapshot.
- [ ] Edit a transaction in Catatan; Apps Script execution succeeds.
- [ ] Dashboard changes without a page reload.
- [ ] Edit Pengaturan budget or category allocation; dashboard updates.
- [ ] Delete or clear a transaction; dashboard updates after the next snapshot.
- [ ] Test budget warning at 80% and over-budget above 100%.
- [ ] Verify the data in Google Sheets remains the source of truth.

## Workbook mapping used by the sync

| Source | Meaning |
|---|---|
| Pengaturan!C4 | Budget month (first day of month) |
| Pengaturan!C5 | Monthly budget |
| Pengaturan!C6 | Warning threshold |
| Pengaturan!B11:E18 | Category name, allocation, description |
| Catatan!C:K rows 8–207 | Date, item, category, quantity, unit price, total, status, priority, notes |
| Rincian Makanan!B3:D20 | Food item, planned amount, actual amount |

The dashboard treats **both** `Sudah dibeli` and `Rencana` as committed budget. It separates actual and planned amounts, matching the workbook's note that planned purchases still reduce available budget.

## Troubleshooting

- **No snapshot:** verify the Apps Script endpoint, shared secret, owner UUID, and Edge Function deployment.
- **401 from Edge Function:** the `GOOGLE_SYNC_SECRET` values do not match.
- **403 / no rows:** check RLS and confirm you are signed in with the owner account.
- **Realtime not updating:** verify the table is enabled in `supabase_realtime`; refresh the page and check browser console.
- **Trigger not running:** verify the installable trigger exists under Apps Script → Triggers and inspect Executions.
- **Wrong date:** set the Google Sheet timezone to Asia/Jakarta and ensure Pengaturan!C4 and Catatan column C contain real date values.
