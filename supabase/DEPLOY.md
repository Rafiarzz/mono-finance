# Supabase deploy quick reference

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase secrets set GOOGLE_SYNC_SECRET="YOUR_LONG_RANDOM_SECRET"
supabase secrets set FINANCE_OWNER_USER_ID="YOUR_AUTH_USER_UUID"
supabase functions deploy sheets-sync --no-verify-jwt
```

Then run `supabase/schema.sql` in the Dashboard SQL Editor.

Required Edge Function secrets:
- `GOOGLE_SYNC_SECRET`
- `FINANCE_OWNER_USER_ID`

Supabase automatically provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to deployed Edge Functions. Never copy the service role key into frontend code or GitHub.
