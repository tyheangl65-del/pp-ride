# PP Ride cloud setup

## 1. Create Supabase
Create a project at https://supabase.com/dashboard. In Project Settings → API copy the Project URL and the **anon/public** key.

## 2. Run the database setup
Open SQL Editor → New query. Paste all of `supabase-setup.sql` and Run.

The SQL creates email profiles, customer rides, driver applications, row-level security, a private ID-document bucket, and grants admin role to the exact address `tyheangl65@gmail.com`. Existing accounts are backfilled when the SQL runs.

## 3. Configure the website
Edit `supabase-config.js` and replace the two placeholders with the Project URL and anon/public key. Never use a service_role key in browser code.

## 4. Auth settings
In Supabase Authentication → URL Configuration, add your GitHub Pages site URL to Site URL and Redirect URLs. In Authentication → Providers → Email, enable email/password sign-in. For email confirmation, configure SMTP before enabling it.

## 5. Deploy
Merge branch `feature/driver-admin-cloud` into `main` only after configuring Supabase. Until then the existing app remains live and the cloud layer stays inactive.

## Security notes
- Driver identity files are stored in a private bucket with owner/admin policies.
- Admin permissions are checked against the database profile role, not browser-side email checks.
- Do not commit secrets, service_role keys, Telegram bot tokens, or SMTP credentials.
- The previous frontend contained a Telegram bot token. Revoke it with BotFather and move dispatch messaging to a server-side Edge Function before enabling Telegram dispatch.
