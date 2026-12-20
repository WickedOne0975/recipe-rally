-- Recipe Rally — align groups schema with the app (0009). RUN THIS, James.
-- Dec 19, 2026 check: the live groups tables exist but with simplified
-- columns (groups: name/description/owner_id; group_shares: note;
-- group_list_items: title/detail/done) instead of migration 0006's full
-- design. The app now works with both, but privacy modes, covers,
-- invite/edit modes and shared-menu scopes need these columns.
-- Safe to run more than once.

alter table public.groups
  add column if not exists description text,
  add column if not exists owner_id uuid references public.profiles (id) on delete cascade,
  add column if not exists bio text not null default '',
  add column if not exists avatar_path text,
  add column if not exists cover_path text,
  add column if not exists created_by uuid references public.profiles (id) on delete cascade,
  add column if not exists privacy text not null default 'private',
  add column if not exists invite_mode text not null default 'admins',
  add column if not exists edit_mode text not null default 'all';
update public.groups set bio = coalesce(description, '') where bio = '' and description is not null;
update public.groups set created_by = owner_id where created_by is null and owner_id is not null;
do $$ begin
  alter table public.groups add constraint groups_privacy_check check (privacy in ('private', 'public'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.groups add constraint groups_invite_mode_check check (invite_mode in ('all', 'admins'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.groups add constraint groups_edit_mode_check check (edit_mode in ('all', 'admins'));
exception when duplicate_object then null; end $$;

alter table public.group_shares
  add column if not exists note text,
  add column if not exists scope text not null default 'all',
  add column if not exists scope_start date,
  add column if not exists scope_end date,
  add column if not exists plan_id bigint references public.meal_plans (id) on delete set null,
  add column if not exists include_shopping boolean not null default true;
do $$ begin
  alter table public.group_shares add constraint group_shares_scope_check
    check (scope in ('meal', 'day', 'week', 'month', 'all'));
exception when duplicate_object then null; end $$;

alter table public.group_list_items
  add column if not exists title text,
  add column if not exists done boolean not null default false,
  add column if not exists share_id bigint references public.group_shares (id) on delete cascade,
  add column if not exists name text,
  add column if not exists section text not null default 'Pantry',
  add column if not exists est_price numeric not null default 0,
  add column if not exists recipe_title text,
  add column if not exists meal_label text,
  add column if not exists plan_date date,
  add column if not exists checked_by uuid references public.profiles (id) on delete set null,
  add column if not exists checked_at timestamptz;
update public.group_list_items set name = title where name is null and title is not null;
update public.group_list_items set checked_at = now() where done is true and checked_at is null;

-- RLS helpers + policies from 0006 (recreated so privacy actually holds).
create or replace function public.is_group_member(gid bigint)
returns boolean language sql security definer stable as $$
  select exists (select 1 from public.group_members where group_id = gid and user_id = auth.uid());
$$;
create or replace function public.is_group_admin(gid bigint)
returns boolean language sql security definer stable as $$
  select exists (select 1 from public.group_members where group_id = gid and user_id = auth.uid() and role = 'admin')
      or exists (select 1 from public.groups where id = gid and created_by = auth.uid());
$$;

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_shares enable row level security;
alter table public.group_list_items enable row level security;

drop policy if exists "groups are visible" on public.groups;
create policy "groups are visible" on public.groups
  for select using (privacy = 'public' or public.is_group_member(id) or created_by = auth.uid());
drop policy if exists "signed-in cooks can create groups" on public.groups;
create policy "signed-in cooks can create groups" on public.groups
  for insert with check (auth.uid() = created_by or auth.uid() = owner_id);
drop policy if exists "creator and admins edit groups" on public.groups;
create policy "creator and admins edit groups" on public.groups
  for update using (public.is_group_admin(id)) with check (public.is_group_admin(id));
drop policy if exists "creator deletes groups" on public.groups;
create policy "creator deletes groups" on public.groups
  for delete using (auth.uid() = created_by);

drop policy if exists "group members are visible" on public.group_members;
create policy "group members are visible" on public.group_members
  for select using (public.is_group_member(group_id)
    or exists (select 1 from public.groups g where g.id = group_members.group_id and g.privacy = 'public'));
drop policy if exists "members can join groups" on public.group_members;
create policy "members can join groups" on public.group_members
  for insert with check (auth.uid() = user_id or public.is_group_admin(group_id)
    or (public.is_group_member(group_id)
        and exists (select 1 from public.groups g where g.id = group_members.group_id and g.invite_mode = 'all')));
drop policy if exists "admins manage membership" on public.group_members;
create policy "admins manage membership" on public.group_members
  for update using (public.is_group_admin(group_id)) with check (public.is_group_admin(group_id));
drop policy if exists "members can leave, admins can remove" on public.group_members;
create policy "members can leave, admins can remove" on public.group_members
  for delete using (auth.uid() = user_id or public.is_group_admin(group_id));

drop policy if exists "group shares are visible to members" on public.group_shares;
create policy "group shares are visible to members" on public.group_shares
  for select using (public.is_group_member(group_id));
drop policy if exists "members share menus" on public.group_shares;
create policy "members share menus" on public.group_shares
  for insert with check (auth.uid() = shared_by and public.is_group_member(group_id));
drop policy if exists "sharer and admins manage shares" on public.group_shares;
create policy "sharer and admins manage shares" on public.group_shares
  for all using (auth.uid() = shared_by or public.is_group_admin(group_id))
  with check (auth.uid() = shared_by or public.is_group_admin(group_id));

drop policy if exists "group list items are visible to members" on public.group_list_items;
create policy "group list items are visible to members" on public.group_list_items
  for select using (public.is_group_member(group_id));
drop policy if exists "members manage group list items" on public.group_list_items;
create policy "members manage group list items" on public.group_list_items
  for insert with check (auth.uid() = added_by and public.is_group_member(group_id));
drop policy if exists "members check off group list items" on public.group_list_items;
create policy "members check off group list items" on public.group_list_items
  for update using (public.is_group_member(group_id)) with check (public.is_group_member(group_id));
drop policy if exists "adder and admins remove group list items" on public.group_list_items;
create policy "adder and admins remove group list items" on public.group_list_items
  for delete using (auth.uid() = added_by or public.is_group_admin(group_id));
