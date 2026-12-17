create table if not exists public.authorities (user_id uuid primary key references auth.users on delete cascade);
create table if not exists public.reviews (
 zone text primary key, suggestion text not null, decision text not null check(decision in ('Reviewed','Escalated')),
 reviewer uuid references auth.users on delete set null, updated_at timestamptz default now()
);
alter table public.authorities enable row level security;
alter table public.reviews enable row level security;
revoke all on public.authorities,public.reviews from anon, authenticated;
grant all on public.authorities,public.reviews to service_role;
