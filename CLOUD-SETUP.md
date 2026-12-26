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


## Secure Telegram dispatch

Telegram booking alerts now call the Supabase Edge Function at `supabase/functions/telegram-dispatch/index.ts`. The browser never receives the bot token.

1. **Revoke the old bot token in Telegram BotFather and generate a new one.** The old token was previously committed in public frontend code, so do not reuse it.
2. In Supabase Dashboard → Edge Functions → Secrets, add:
   - `TELEGRAM_BOT_TOKEN` = the newly generated bot token
   - `TELEGRAM_CHAT_ID` = your admin Telegram chat ID
3. Deploy the `telegram-dispatch` function from `supabase/functions/telegram-dispatch/index.ts` with JWT verification enabled. The project config in `supabase/config.toml` sets `verify_jwt = true`.
4. Sign in to PP Ride with the Supabase account, open **API & Setup**, then tap **Send Test**.

Bookings send a Telegram message, optional KHQR receipt photo, and pickup coordinates. The message includes Paid / Deny inline buttons; button callbacks still need a Telegram webhook handler before those buttons can update booking status in the website.


## Admin-assigned drivers (no applications)

After the original setup SQL has been run, run `supabase-driver-management.sql` in the Supabase SQL Editor. Admins can then open **Driver / Admin** and assign existing customer accounts as drivers or remove driver access. Drivers can edit their vehicle details, short bio, and availability. Customers can browse driver profiles and submit one rating per driver; driver profiles display the average and reviews. The migration also creates a safe `get_driver_directory()` RPC so customer views can show driver names without exposing account email addresses.

Telegram dispatch continues through the deployed `telegram-dispatch` Edge Function. Keep the bot token in Supabase Function Secrets, never in website JavaScript or GitHub.
