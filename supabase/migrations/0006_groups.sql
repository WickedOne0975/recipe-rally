-- Recipe Rally — groups, shared menus & shared shopping lists (migration 0006).
-- Decided with James section by section, 2026-12-09 evening.
-- See files/recipe-rally-groups-and-follows-plan.md for the full picture.
--
-- Groups: anyone can create a named group. The creator picks, per group:
--   * privacy: 'private' (only members see the group at all) or 'public'
--     (listed on members' profiles, findable in the groups list, member list
--     visible to anyone who opens the group page).
--   * invite_mode: 'all' (any member can add people) or 'admins' (only admins
--     can add people). Creator picks admins from the member list.
--   * edit_mode: 'all' or 'admins' — who can add items / make changes to the
--     group's shared menus and shopping lists.
-- Group page: cover + profile photo + bio + members list + wall. Group posts
-- also show on every member's main feed (Facebook-Groups style).
-- Shared menus: a menu shared with a group at meal / day / week / month / whole
-- granularity. Its shopping list travels with it automatically unless the
-- creator says otherwise (include_shopping).
-- Shared list items are a snapshot of the sharer's computed list at share time,
-- so each item carries the recipe + meal it is for. Check-offs are shared
-- state: one person checking an item marks it bought for the whole group.
-- Follows themselves live in migration 0003 (follows table). Group posts reuse
-- the posts table with a group_id: null = community post, set = group post.

-- ---------- helper functions (security definer so RLS policies can call
-- them without tripping over self-referencing table checks) ----------
create or replace function public.is_group_member(gid bigint)
returns boolean language sql security definer stable as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = auth.uid()
  );
$$;

create or replace function public.is_group_admin(gid bigint)
returns boolean language sql security definer stable as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = auth.uid() and role = 'admin'
  ) or exists (
    select 1 from public.groups
    where id = gid and created_by = auth.uid()
  );
$$;

-- ---------- groups ----------
create table public.groups (
  id bigint generated always as identity primary key,
  name text not null,
  bio text not null default '',
  avatar_path text,
  cover_path text,
  created_by uuid not null references public.profiles (id) on delete cascade,
  privacy text not null default 'private'
    check (privacy in ('private', 'public')),
  invite_mode text not null default 'admins'
    check (invite_mode in ('all', 'admins')),
  edit_mode text not null default 'all'
    check (edit_mode in ('all', 'admins')),
  created_at timestamptz not null default now()
);
create index groups_created_idx on public.groups (created_at desc);

-- ---------- group_members ----------
create table public.group_members (
  group_id bigint not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index group_members_user_idx on public.group_members (user_id);

-- ---------- posts gain a group (null = community post) ----------
alter table public.posts
  add column if not exists group_id bigint
  references public.groups (id) on delete cascade;
create index if not exists posts_group_idx on public.posts (group_id);

-- A post in a private group must NOT be publicly readable, so the old
-- "posts are publicly readable" policy is replaced: community posts are
-- public, public-group posts are public, private-group posts are for
-- members only.
drop policy if exists "posts are publicly readable" on public.posts;
create policy "posts are readable" on public.posts
  for select using (
    group_id is null
    or exists (
      select 1 from public.groups g
      where g.id = posts.group_id and g.privacy = 'public'
    )
    or public.is_group_member(posts.group_id)
  );

-- Posting to a group requires membership; community posts stay open.
drop policy if exists "users add their own posts" on public.posts;
create policy "users add their own posts" on public.posts
  for insert with check (
    auth.uid() = author_id
    and (group_id is null or public.is_group_member(group_id))
  );

-- ---------- group_shares: a menu shared with a group ----------
create table public.group_shares (
  id bigint generated always as identity primary key,
  group_id bigint not null references public.groups (id) on delete cascade,
  shared_by uuid not null references public.profiles (id) on delete cascade,
  scope text not null check (scope in ('meal', 'day', 'week', 'month', 'all')),
  scope_start date,
  scope_end date,
  plan_id bigint references public.meal_plans (id) on delete set null,
  include_shopping boolean not null default true,
  created_at timestamptz not null default now()
);
create index group_shares_group_idx on public.group_shares (group_id);

-- ---------- group_list_items: snapshot of a shared shopping list ----------
create table public.group_list_items (
  id bigint generated always as identity primary key,
  group_id bigint not null references public.groups (id) on delete cascade,
  share_id bigint references public.group_shares (id) on delete cascade,
  name text not null,
  detail text not null default '',
  section text not null default 'Pantry',
  est_price numeric not null default 0,
  recipe_title text,
  meal_label text,
  plan_date date,
  checked_by uuid references public.profiles (id) on delete set null,
  checked_at timestamptz,
  added_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index group_list_items_group_idx on public.group_list_items (group_id);

-- ---------- row level security ----------
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_shares enable row level security;
alter table public.group_list_items enable row level security;

-- groups: public groups are visible to everyone; private groups only to
-- members. Anyone signed in can create one; only the creator/admins edit;
-- only the creator deletes.
create policy "groups are visible" on public.groups
  for select using (
    privacy = 'public' or public.is_group_member(id)
  );
create policy "signed-in cooks can create groups" on public.groups
  for insert with check (auth.uid() = created_by);
create policy "creator and admins edit groups" on public.groups
  for update using (public.is_group_admin(id))
  with check (public.is_group_admin(id));
create policy "creator deletes groups" on public.groups
  for delete using (auth.uid() = created_by);

-- group_members: the member list is visible to members, and to everyone for
-- public groups. Joining is done by the user themselves or by someone the
-- group's invite_mode allows (enforced in the app; RLS requires the adder
-- to be a member, or an admin when invite_mode is 'admins' — checked via
-- the app because RLS cannot see the request's intent).
create policy "group members are visible" on public.group_members
  for select using (
    public.is_group_member(group_id)
    or exists (
      select 1 from public.groups g
      where g.id = group_members.group_id and g.privacy = 'public'
    )
  );
create policy "members can join groups" on public.group_members
  for insert with check (
    auth.uid() = user_id
    or public.is_group_admin(group_id)
    or (
      public.is_group_member(group_id)
      and exists (
        select 1 from public.groups g
        where g.id = group_members.group_id and g.invite_mode = 'all'
      )
    )
  );
create policy "admins manage membership" on public.group_members
  for update using (public.is_group_admin(group_id))
  with check (public.is_group_admin(group_id));
create policy "members can leave, admins can remove" on public.group_members
  for delete using (
    auth.uid() = user_id or public.is_group_admin(group_id)
  );

-- group_shares: visible to group members; only members can share a menu.
create policy "group shares are visible to members" on public.group_shares
  for select using (public.is_group_member(group_id));
create policy "members share menus" on public.group_shares
  for insert with check (
    auth.uid() = shared_by and public.is_group_member(group_id)
  );
create policy "sharer and admins manage shares" on public.group_shares
  for all using (
    auth.uid() = shared_by or public.is_group_admin(group_id)
  ) with check (
    auth.uid() = shared_by or public.is_group_admin(group_id)
  );

-- group_list_items: visible to group members; members can add/check items
-- (the edit_mode all/admins rule is enforced in the app).
create policy "group list items are visible to members" on public.group_list_items
  for select using (public.is_group_member(group_id));
create policy "members manage group list items" on public.group_list_items
  for insert with check (
    auth.uid() = added_by and public.is_group_member(group_id)
  );
create policy "members check off group list items" on public.group_list_items
  for update using (public.is_group_member(group_id))
  with check (public.is_group_member(group_id));
create policy "adder and admins remove group list items" on public.group_list_items
  for delete using (
    auth.uid() = added_by or public.is_group_admin(group_id)
  );
