-- New registrations are auto-confirmed. The timestamp does not prove ownership.
-- Step 1. Run this SELECT in Supabase SQL Editor. Request details are self-reported.
select u.id, u.email, u.raw_user_meta_data->>'full_name' as name,
       u.raw_user_meta_data->>'department' as department, u.email_confirmed_at
from auth.users u
where u.raw_user_meta_data->>'requested_role' = 'authority'
  and u.email_confirmed_at is not null
  and not exists (select 1 from public.authorities a where a.user_id = u.id);

-- Step 2. Verify the person's identity and organization independently.
-- Replace the empty string below with ONLY the verified applicant's UUID.
-- Run this INSERT once per approved account. An empty string grants nobody access.
insert into public.authorities (user_id)
select u.id from auth.users u
where u.id::text = ''
  and u.email_confirmed_at is not null
  and u.raw_user_meta_data->>'requested_role' = 'authority'
on conflict do nothing returning user_id;
