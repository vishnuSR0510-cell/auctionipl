# Supabase schema proposal: IPL 2027 Auction Hub (revision 3.3)

**Status: design only.** No SQL has been run, no migration files exist, and nothing connects to Supabase. The React app still runs entirely from its bundled data. SQL below is a *design sketch* to review. It becomes real only when written as migrations (§9).

> **⚠ NOT READY FOR MIGRATION.** Do not write or apply any migration from this document until every remaining audit item below has been reviewed and closed.

**Fixed so far** (findings from the revision 3 audit):
- **Revision 3.1, critical:**
  - **C1:** Email OTP profile creation (§4.2).
  - **C2:** migration order (§9, §10).
  - **C3:** `private` schema and helper privileges (§7.1).
- **Revision 3.2 (4 Dec 2026), high:**
  - **H1:** a room delete can cascade (§4.6).
  - **H2:** full validation of the shuffle array (§4.3, §4.5).
  - **H3:** deadlines use `clock_timestamp()` after the room lock (§2, §6, §6.1, §6.2).
  - **H4:** no host cancel after allocation (§4.3, §4.6, §6, §12 #16).
  - **H5:** safe rollback of migrations 1 and 4; `pgcrypto` is never dropped (§9, §10).
  - **H6:** `secure_random_int` validates `n` before using it (§6.3).
- **Revision 3.3 (5 Dec 2026), medium, plus N1:**
  - **M1:** membership is checked before the room lock and again after it (§2, §6.0).
  - **M2:** the dedicated `private.shares_room_with` helper for the `profiles` policy (§7.2).
  - **M3:** internal functions: an explicit revoke list, `security invoker` by default, and a definer allowlist (§7.1).
  - **M4 + N1:** account deletion keeps a profile *tombstone*. Every foreign key to `profiles` is `restrict`. No `set null` remains, and append-only rules are unchanged (§4.2).
  - **M5:** `room_settings` defaults of 30 s timer, 10 s extension and 120 s selection (§4.3).
  - **M6:** Realtime publishes only `auction_events`; what a `DELETE` event reveals is documented (§8).
  - **M7:** `selection_deadline_at`, server-enforced auto-assignment, and the `number_auto_assigned` event (§4.3, §6.3).
  - **M8:** a test suite for RLS, permissions, room isolation, concurrency, deletion and Realtime (§9).

**Still open (the audit is not complete):**
- **Low:**
  - **L1:** the `last_event_seq` cross-reference.
  - **L2:** the stale `assign_franchises` line in the revision 1 → 2 change log.
- **Supabase behaviour that must be verified** before any migration is written (§11.1). This includes the `auth.users` delete trigger, the Realtime `DELETE` payload, the API statement timeout and `pg_cron` availability.
- **A full re-review of revision 3.3:** the M-fixes added new functions and triggers, and they need the same audit as the rest.

Revision 3 (4 Dec 2026) added the **Lucky Number Selection + Franchise Shuffle** workflow (§6.3). Revision 2 added the confirmed room rules and bid increments and closed the seven gaps found in the review of revision 1. Change logs are in §13.

---

## 1. Confirmed decisions

| Area | Decision |
|---|---|
| Stack | React 19 + Vite + TypeScript on **Netlify**. **Supabase** PostgreSQL, Auth and Realtime. Project in **Mumbai (`ap-south-1`)**, Free plan. |
| Login | **Email OTP** (6-digit code). On first sign-in the user chooses a display name before they can create or join a room (§4.2). |
| Room size | **Exactly 10 participants.** **No spectators.** |
| Host | **Exactly one host**, who is one of the 10, owns a franchise and bids like everyone else |
| Franchises | **Every participant gets exactly one franchise**, through **Lucky Number Selection + Franchise Shuffle** (§6.3). Each of the 10 participants locks in a unique number from 1 to 10. When the 10th number is taken, the database shuffles the 10 franchises with secure randomness and saves the mapping permanently. Nobody, including the host, can influence it. The auction can start only after this. |
| Isolation | Rooms are completely isolated, enforced by RLS **and** by foreign keys that carry `room_id` |
| Money | **Integer lakh everywhere** |
| Official data | The 282-player auction list is seeded **unchanged** (same IDs). The 184 retained players are a **separate** table. Active purses are the verified figures, including **MI = 3,025 lakh**. |
| Results | `room_lots` records every player's status and final result |
| Bid increments | **Automatic, calculated and enforced by the database** (§5) |
| Security | RLS on every table, database constraints, and **server-side transactional functions** for every change to room state |

---

## 2. Ground rules

1. **The browser never writes room data directly.** Every change to rooms, members, franchises, lots and bids goes through a Postgres function (RPC) that checks permissions and rules inside one transaction. RLS allows members to *read* their room; it allows no direct `insert`/`update`/`delete` on room tables.
2. **One lock per room.** Every function that changes a room first runs `select … from auction_rooms where id = $room for update`. All changes inside a room are therefore processed one at a time, in a single order, so two bids can't interleave. Different rooms never wait for each other. Because every function takes the **same single lock first**, deadlocks within a room can't happen. **Only members (or, for `join_room`, someone holding the join code of a `lobby` room) ever reach the lock.** Membership is checked *before* the lock, so a non-member never queues on another room's row, and checked *again* after it, because membership may have changed while the caller waited (revision 3.3, M1; §6.0).
3. **The database enforces what it can declaratively.** Constraints and foreign keys back up the functions, so a bug in a function still can't create two hosts, an 11th member, a cross-room bid or a double sale.
4. **Server time is the only clock, read after the lock** (revision 3.2, H3). In PostgreSQL, `now()` is the time the *transaction started*. A call that waited in the queue for the room lock would therefore judge a deadline by an earlier time, and could accept a bid after the lot had already closed. So every room function reads `v_now := clock_timestamp()` (the actual current time) **once, immediately after acquiring the room lock**. It then uses that single value for every deadline comparison and every timestamp it writes: `ends_at`, `opened_at`, `closed_at`, bid times, and the pause remainder. `now()` is used only for column defaults on rows that are just a record (`created_at`, `joined_at`), never for a deadline. Browsers only display a countdown.
5. **Official reference data is read-only through the API.** Only admin-only functions can change it, and every change is written to `audit_log`.

**Words used below:**
- **PK:** primary key.
- **FK:** foreign key, a link the database guarantees.
- **RLS:** Row Level Security, the rules for who can read or write which rows.
- **RPC:** a database function the app calls.
- **Composite FK:** a link made of two or more columns, such as (`room_id`, `franchise_code`). It means "this franchise **in this room**".

---

## 3. Entity overview

```
auth.users 1─1 profiles        (no FK: the profile outlives the account as a tombstone, §4.2)
profiles 1─* room_members *─1 auction_rooms                (≤ 10 seats per room)
auction_rooms ─ host_user_id ─► room_members(room_id,user_id)  (host is a member)
auction_rooms 1─1 room_settings
auction_rooms 1─10 room_number_picks ─► room_members     (one number 1–10 per participant)
auction_rooms 1─1 room_allocations                         (the saved shuffle result)
auction_rooms 1─10 room_franchises ─► franchises         (one per participant;
                    (room_id, selection_number, controlled_by) ─► room_number_picks)
room_franchises (room_id, controlled_by) ─► room_members
auction_rooms 1─282 room_lots ─► auction_players         (one per player, ever)
room_lots 1─* bids ─► room_franchises (same room)
auction_rooms 1─* auction_events                          (ordered log, Realtime)

Reference: data_sources, franchises, auction_players, retained_players,
           franchise_purse_snapshots, data_discrepancies, admin_users, audit_log
```

---

## 4. Tables

### 4.1 Reference data (official, read-only through the API)

**`data_sources`**
| Column | Type / constraint |
|---|---|
| `key` | `text` **PK** (`retentionPdf`, `retentionArticle`, `auctionOverview`, `auctionListArticle`, `auctionListPdf`) |
| `label`, `url` | `text not null`; `check (url like 'https://www.iplt20.com/%')` |
| `published_on` | `date null` |
| `retrieved_on` | `date not null` |
| `note` | `text null` |

**`franchises`**
| Column | Type / constraint |
|---|---|
| `code` | `text` **PK**, `check (code in ('CSK','DC','GT','KKR','LSG','MI','PBKS','RR','RCB','SRH'))` |
| `name` | `text not null unique` |
| `primary_color`, `text_color` | `text not null` |

**`auction_players`**: the 282-player list, same IDs as `src/data/players.ts`
| Column | Type / constraint |
|---|---|
| `id` | `text` **PK** (e.g. `001-bevon-jacobs`) |
| `season` | `smallint not null` |
| `sr` | `smallint not null`; **unique (`season`, `sr`)** |
| `set_no`, `set_code` | `smallint not null`, `text not null` |
| `first_name`, `surname`, `full_name`, `country`, `state_association`, `dob`, `age`, `specialism`, `batting_style`, `bowling_style`, `test_caps`, `odi_caps`, `t20i_caps`, `ipl_appearances`, `ipl_2026_team`, `ipl_2026_matches`, `status`, `pdf_page` | As in `src/types.ts`. Blank PDF cells stay `null`. |
| `base_price_lakh` | `integer not null check (base_price_lakh > 0)` |
| `is_overseas` | `boolean not null`; `check (is_overseas = (country <> 'India'))`. Stored so the overseas-slot rule is one lookup. Not a new fact: it follows from `country`. |
| `source_key` | `text not null` FK → `data_sources.key` |

**`retained_players`**: the 184 retentions, **separate**, no link to `auction_players`
| Column | Type / constraint |
|---|---|
| `id` | `text` **PK** (e.g. `ret27-lsg-kuldeep-yadav`) |
| `season` | `smallint not null` |
| `franchise_code` | `text not null` FK → `franchises.code` |
| `name` | `text not null` (exactly as printed) |
| `is_overseas`, `is_traded` | `boolean not null` |
| `salary_lakh` | `integer not null check (salary_lakh > 0)` |
| `pdf_order` | `smallint not null`; **unique (`season`, `franchise_code`, `pdf_order`)** |
| `source_key` | FK → `data_sources.key` |

**`franchise_purse_snapshots`**: every official purse/slot figure, dated and sourced
| Column | Type / constraint |
|---|---|
| `id` | `bigint generated always as identity` **PK** |
| `franchise_code` | FK → `franchises.code` |
| `season` | `smallint not null` |
| `source_key` | FK → `data_sources.key` |
| `purse_lakh` | `integer not null check (purse_lakh >= 0)` |
| `player_salary_lakh`, `retention_deduction_lakh` | `integer null check (>= 0)`. Kept separate, never added together implicitly. |
| `available_slots`, `available_overseas_slots` | `smallint null check (>= 0)` |
| `is_active` | `boolean not null default false` |
| | **unique (`franchise_code`, `season`, `source_key`)**; **partial unique index on (`franchise_code`, `season`) where `is_active`**, so exactly one active purse per team per season |

Seed: MI gets an **active** row (3,025 lakh, `auctionOverview`) and an **inactive** row (3,260 lakh, `retentionPdf`). The other nine teams get one active row each, identical to the retention announcement. Slots come from the announcement (66 total, 25 overseas).

**`data_discrepancies`**: the documented MI conflict, with the same fields as `data-source/franchises-2027.json`.

### 4.2 People

**`profiles`**
| Column | Type / constraint |
|---|---|
| `id` | `uuid` **PK**. **No foreign key to `auth.users`** (revision 3.3, M4). Until 3.2 it was `on delete cascade`; see "Account deletion" below for why that FK had to go and what replaces it. |
| `display_name` | `text null`. `check (display_name is null or (display_name = btrim(display_name) and char_length(display_name) between 2 and 40 and display_name !~ '[[:cntrl:]]'))`. **Null until the user finishes onboarding** (below), and null again after account deletion. |
| `deleted_at` | `timestamptz null` (3.3, M4). Set once, when the Auth account is deleted. `check (deleted_at is null or display_name is null)`: a deleted profile keeps no name. |
| `created_at` | `timestamptz not null default now()` |

**No `role` column** (gap 6, below).

#### Profile creation and display-name onboarding for Email OTP (revision 3.1, audit C1)

**The problem in revision 3:** `display_name` was `not null`, but an Email OTP sign-up gives Supabase only an email address. The sign-up trigger had no valid name to insert. The insert would fail, and because the trigger runs inside Supabase Auth's own transaction, **every sign-up would fail**.

**The design now has two separate steps.** Creating the account never depends on anything the user types, and choosing a name happens afterwards.

1. **The account and profile are created automatically.**
   - Supabase Auth inserts the `auth.users` row when a new email first asks for a code (`signInWithOtp`), before the code is verified.
   - The trigger `on_auth_user_created` runs `after insert on auth.users for each row` and calls `private.handle_new_user()`.
   - That function body is only `insert into public.profiles (id) values (new.id) on conflict (id) do nothing; return new;`.
   - The function is `security definer`, owned by `postgres`, with `set search_path = ''`. It runs as the table owner, so Supabase's Auth role (`supabase_auth_admin`) needs no grant on `profiles` or on `private`. See §7.1 for privileges.
   - It inserts **only the id**. No user-supplied value can break a sign-up through a constraint.
2. **What the trigger deliberately does not do.**
   - It doesn't copy the email or any part of it into `display_name`. Other participants see display names, and §7 promises that emails are never exposed.
   - It doesn't read `raw_user_meta_data`. The browser can put anything there, so it isn't trusted.
3. **Onboarding.**
   - After `verifyOtp` succeeds, the app reads its own profile.
   - If `display_name` is null, the app shows a "Choose your display name" screen before anything else, and calls `set_display_name(p_display_name)` (§6).
   - The same function renames the user later.
4. **Every room member has a name.**
   - `create_room` and `join_room` raise `PROFILE_INCOMPLETE` if the caller's `display_name` is null.
   - These are the only two ways into `room_members`, and `set_display_name` never stores null.
   - So nobody in a room ever sees a blank name.
5. **The profile repairs itself.** `set_display_name` writes with `insert … on conflict (id) do update`. If a profile row were ever missing (for example, if the trigger had been disabled), the first onboarding call creates it.
6. **Users who existed earlier get a profile.** Migration 4 runs `insert into public.profiles (id) select id from auth.users on conflict (id) do nothing`, for anyone who signed in before the trigger existed, such as test logins.
7. **Unverified sign-ups are harmless.**
   - Someone who requests a code but never enters it leaves a profile with a null name.
   - It has no session, belongs to no room, and RLS hides it from everyone else (§7).

#### Account deletion and anonymisation (revision 3.3, M4 + N1)

**The problem in revision 3.2:**
- **M4.** `profiles.id → auth.users` was `on delete cascade`, and `room_members.user_id → profiles` was `on delete restrict`. Deleting the Auth account of anyone who had *ever* joined a room cascaded to their profile, hit the `restrict`, and failed. In practice no player's account could be deleted.
- **The obvious fixes are all wrong:**
  - Changing `restrict` to `cascade` would delete the member row. Through the composite FKs, it would then delete the picks, the franchise and every bid, destroying the room's history. `room_members_guard` (`MEMBERSHIP_FROZEN`) and the `no action` FKs would reject it anyway.
  - `set null` is impossible: `user_id` is part of primary keys and composite FKs.
- **N1.** `room_allocations.triggered_by`, `auction_events.actor_id` and `audit_log.actor_id` were `on delete set null`. PostgreSQL performs `set null` as an **UPDATE** of the child row, and `room_allocations_immutable` and `auction_events_append_only` reject every update. So even without M4, deleting such a profile would fail. Weakening those triggers to allow it would open a hole in the append-only guarantee.

**The design: the profile is never deleted. It becomes a tombstone.**
- The personal data lives in `auth.users`: the email address, Auth identities and sessions. That row is deleted.
- The profile keeps only the random `id` (a UUID with no meaning of its own), `display_name = null` and `deleted_at`.
- All game history keeps pointing at that `id`, so nothing in a room is ever updated or deleted.

1. **No FK from `profiles` to `auth.users`.**
   - A FK there could only `cascade` (deleting the profile and, through it, the history) or `restrict` (blocking account deletion). Neither is acceptable.
   - The link is kept by two triggers instead: `on_auth_user_created` (§4.2 C1) and `on_auth_user_deleted` (below).
   - A test checks the invariant in both directions (§9): every Auth user has a profile, and every profile with `deleted_at is null` has an Auth user.
2. **Every FK that points to `profiles` is `on delete restrict`:**
   - `room_members.user_id`
   - `admin_users.user_id` (was `cascade`)
   - `room_allocations.triggered_by` (was `set null`)
   - `auction_events.actor_id` (was `set null`)
   - `audit_log.actor_id` (was `set null`)

   Since a profile row is never deleted, **no referential action ever runs**, so nothing writes to an append-only table. That resolves N1 **without changing** `room_allocations_immutable`, `bids_append_only` or `auction_events_append_only`. `audit_log` can now be append-only as well (§4.6).
3. **`profiles_guard`** (§4.6):
   - `delete` is always rejected, including for the table owner.
   - On update, `id` can't change, `deleted_at` can't be cleared or changed once set, and a deleted profile can't get a name back.
4. **Trigger `on_auth_user_deleted`**, `after delete on auth.users for each row`, calls `private.handle_user_deleted()`. That function is `security definer`, owned by `postgres`, with `set search_path = ''`. It runs inside Auth's own delete transaction, in this order:
   1. **Room handling** (full body from migration 7). For every room where the user is a member and the status isn't `completed`/`cancelled`, it locks the rooms **in ascending `room_id` order**, then:
      - **`lobby`, not the host:**
        - delete the member row (`room_members_guard` allows it in `lobby`);
        - log `member_left` `{reason: 'account_deleted'}`.
      - **`lobby`, the host, with other members:**
        - transfer the host role to the lowest-seat active member, and log `host_transferred` `{reason: 'account_deleted'}`;
        - then remove the deleted user's member row as above.
      - **`lobby`, the host, as the only member:**
        - the room becomes `cancelled`, with `ended_at`;
        - log `room_cancelled` `{reason: 'host account deleted'}`;
        - the member row is kept, because the host FK needs it.
      - **`selecting`, `assigned`, `live`, `paused`:**
        - membership is frozen, so the member row, pick and franchise **stay**;
        - if the user is the host, the host role transfers as above;
        - in `selecting`, a missing pick is filled by the server at the deadline (§6.3, M7);
        - their franchise simply stops bidding, like a disconnected participant (#9).
   2. Delete the user's `admin_users` row, if any, so a tombstone is never an admin.
   3. `update public.profiles set display_name = null, deleted_at = clock_timestamp() where id = old.id`.
   4. If any step fails, **the whole account deletion fails** and the Auth user still exists. An account is never half-deleted.
5. **Why the handler can't deadlock:**
   - Every RPC holds **one** room lock.
   - The handler takes several, always in ascending `room_id` order.
   - A transaction that holds only one lock can't be part of a wait cycle with a transaction that takes its locks in a fixed order.
   - The handler updates the `profiles` row *after* its room locks. `set_display_name` locks only that profile row and no room. So there's no cycle there either.
6. **What other participants see:**
   - "Deleted participant · seat N". The app shows this whenever a member's profile has `deleted_at` set.
   - The member's picks, franchise, bids and events are unchanged.
7. **Sessions that outlive the account.** Deleting the user removes their sessions and refresh tokens, but an access token (JWT) already issued stays valid until it expires (§11.1). So:
   - `private.is_room_member` and `private.shares_room_with` return false for a tombstone, and RLS then hides every room row from that token;
   - every RPC raises `ACCOUNT_DELETED`;
   - `set_display_name` refuses with `ACCOUNT_DELETED`.
8. **How an account is deleted:**
   - For now, an admin deletes the user in the Supabase dashboard (Authentication → Users), which must be a **hard** delete (§11.1).
   - Self-service deletion needs the Auth admin API with the `service_role` key, which this app never holds in the browser (§11), so it isn't offered yet.
9. **What remains after deletion:** a random UUID with no name, attached to the game records.
   - This is the anonymisation chosen for decision #12.
   - Whether that's enough for a particular legal request is a policy question, not something the database can decide.
10. **The handler is created in two steps,** so no migration references a later one (C2):
    - Migration 4 creates `private.handle_user_deleted()` with only steps 2–3, plus the trigger.
    - Migration 7 replaces the body with `create or replace` (same signature, trigger unchanged) to add the room handling of step 1.
    - Down 7 restores the migration-4 body (§10).

**`admin_users`** (gap 6)
| Column | Type / constraint |
|---|---|
| `user_id` | `uuid` **PK**, FK → `profiles.id` `on delete restrict` (3.3, M4: profiles are never deleted; the account-deletion handler removes this row explicitly) |
| `granted_at` | `timestamptz not null default now()` |

No API policy allows any write. Admins are added only from the Supabase SQL editor. The `private.is_admin()` helper reads this table.

### 4.3 Rooms

**`auction_rooms`**
| Column | Type / constraint |
|---|---|
| `id` | `uuid` **PK** `default gen_random_uuid()` |
| `join_code` | `text not null unique`, `check (join_code ~ '^[A-HJ-NP-Z2-9]{8}$')`. 8 characters, with look-alikes (I, O, 0, 1) excluded; generated by the database. |
| `name` | `text not null check (char_length(btrim(name)) between 3 and 60)` |
| `season` | `smallint not null` |
| `host_user_id` | `uuid not null` (gap 1, below) |
| `status` | `text not null default 'lobby'`; `check (status in ('lobby','selecting','assigned','live','paused','completed','cancelled'))` |
| `last_event_seq` | `integer not null default 0` (event counter, §4.5) |
| `paused_remaining_ms` | `integer null`: time left on the live lot while paused |
| `created_at`, `selection_started_at`, `allocated_at`, `started_at`, `ended_at` | `timestamptz` |
| `selection_deadline_at` | `timestamptz null` (3.3, M7). Set by `start_franchise_selection` to `v_now + room_settings.selection_seconds`, and never changed after that. `check (status <> 'selecting' or selection_deadline_at is not null)`. |

Status flow:

```
lobby ──(10 seats filled; host starts selection)──► selecting
selecting ──(10th number picked → shuffle + allocation, same transaction)──► assigned
assigned ──(host starts the auction)──► live ⇄ paused ──(last lot closed)──► completed
lobby | selecting ──(host cancels, reason required)──► cancelled
assigned | live | paused ──(admin only, reason required)──► cancelled     (revision 3.2, H4)
```

**No host cancel after allocation (revision 3.2, H4).** Once franchises are allocated, the host **can't cancel the room**. Before, a host who disliked their franchise could cancel and start a new room to "re-roll".
- **Enforced twice:** `cancel_room` rejects the call with `CANCEL_NOT_ALLOWED`, and `auction_rooms_status_guard` (§4.6) independently rejects `assigned|live|paused → cancelled` unless the caller is an admin (`private.is_admin()`).
- **Cancelling during `selecting` doesn't help a re-roll.** The shuffle doesn't exist until the 10th pick, and the 10th pick creates it in the same transaction. Before that moment there's no result to dislike.
- **History is kept.** A cancelled room keeps its picks, `room_allocations`, `room_franchises`, lots, bids and events. Members can still read them (§7). No client can delete any room row (§7.1). Rooms are deleted only by an admin in the SQL editor or by a future retention job (#13); see §4.6 for how that delete cascades.
- **What the database can't prevent:** ten people *agreeing* to play a fresh room. But the host can't void a result on their own. The original room, with its allocation, stays visible to all ten participants. Whether a user may be in more than one allocated room at a time is decision #11.

* `lobby`: people join and leave (at most 10).
* `selecting`: membership is **frozen**. Each participant picks one number; nobody can join or leave.
* `assigned`: the shuffle result is saved and every participant owns one franchise. Nothing about the allocation can change from here on.
* There is **no** path from `lobby` directly to `assigned`, and no path back from `selecting` or `assigned` to `lobby`.

**`room_members`**: the 10 participants
| Column | Type / constraint |
|---|---|
| `room_id` | `uuid not null` FK → `auction_rooms.id` `on delete cascade` |
| `user_id` | `uuid not null` FK → `profiles.id` `on delete restrict`. Profiles are never deleted (§4.2, M4), so this never fires; it documents that a member row must not lose its person. |
| `seat_no` | `smallint not null check (seat_no between 1 and 10)` |
| `joined_at` | `timestamptz not null default now()` |
| | **PK (`room_id`, `user_id`)**: a person sits in a room once |
| | **unique (`room_id`, `seat_no`)**: with the 1–10 check, **a room can never hold more than 10 members** (gap 2, below) |
| | **index (`user_id`, `room_id`)** (3.3, M2): the PK starts with `room_id`, so lookups *by user* need it. These are `shares_room_with` and the account-deletion handler. |

No `role` column: the host is identified by `auction_rooms.host_user_id`, and there are no spectators.

**`room_settings`** (one row per room)
| Column | Type / constraint |
|---|---|
| `room_id` | `uuid` **PK**, FK → `auction_rooms.id` `on delete cascade` |
| `bid_timer_seconds` | `smallint not null default 30`; `check (bid_timer_seconds between 5 and 120)` (3.3, M5: the chosen 30-second timer, §12 #2) |
| `bid_extension_seconds` | `smallint not null default 10`; `check (bid_extension_seconds between 0 and 60)` (3.3, M5: the chosen 10-second extension) |
| `selection_seconds` | `smallint not null default 120`; `check (selection_seconds between 30 and 600)` (3.3, M7: time allowed for Lucky Number Selection, §12 #15) |
| | `check (bid_extension_seconds <= bid_timer_seconds)`: an extension can never be longer than a full timer |

**Defaults have one source (revision 3.3, M5).**
- `create_room` inserts **only** `room_id` (`insert into public.room_settings (room_id) values (v_room_id)`), so every new room gets the column defaults: 30 s, 10 s and 120 s.
- No function repeats those numbers, so they can't drift apart.
- The host may change them with `update_room_settings`, in `lobby` only and within the checks.
- The status guard refuses `lobby → selecting` if the room has no `room_settings` row (§4.6), so a room can never start without settings.

Bid increments are **not** a setting. They're fixed rules in the database (§5). A trigger rejects changes to settings once the room leaves `lobby`.

**`room_franchises`**: one per participant, created only by the allocation step of the shuffle (§6.3)
| Column | Type / constraint |
|---|---|
| `room_id` | `uuid not null` FK → `auction_rooms.id` `on delete cascade` |
| `franchise_code` | `text not null` FK → `franchises.code` |
| `controlled_by` | `uuid not null` |
| `selection_number` | `smallint not null check (selection_number between 1 and 10)`: the lucky number that won this franchise |
| `purse_start_lakh` | `integer not null check (purse_start_lakh >= 0)` |
| `purse_remaining_lakh` | `integer not null`; `check (purse_remaining_lakh between 0 and purse_start_lakh)` |
| `slots_start`, `slots_remaining` | `smallint not null`; `check (slots_remaining between 0 and slots_start)` |
| `overseas_slots_start`, `overseas_slots_remaining` | `smallint not null`; `check (overseas_slots_remaining between 0 and overseas_slots_start)` |
| `snapshot_id` | `bigint not null` FK → `franchise_purse_snapshots.id` (which official figure the room started from) |
| | **PK (`room_id`, `franchise_code`)**: each franchise appears once per room |
| | **unique (`room_id`, `controlled_by`)**: one franchise per participant |
| | **FK (`room_id`, `controlled_by`) → `room_members (room_id, user_id)` `on delete no action`**: the controller is a member *of this room* (gap 3, below). `no action` rather than `restrict`, so that deleting a whole room can still cascade; `room_members_guard` separately blocks leaving after `lobby`. |
| | **unique (`room_id`, `franchise_code`, `controlled_by`)**, so `bids` can prove the bidder controls the franchise (§4.4) |
| | **unique (`room_id`, `selection_number`)**: each number wins exactly one franchise |
| | **FK (`room_id`, `selection_number`, `controlled_by`) → `room_number_picks (room_id, selection_number, user_id)`**: the franchise goes to **the person who picked that number** |
| | **FK (`room_id`) → `room_allocations (room_id)`**: franchise rows can exist only after the shuffle is saved |

The purse and slots are **copied** from the active snapshot when franchises are allocated. A later official correction therefore never changes a game in progress. For MI, `purse_start_lakh = 3025`.

With the PK (one row per franchise), the unique number and controller constraints, and exactly 10 picks, a room in `assigned` has **exactly 10 distinct franchises, one for each of the 10 numbers and the 10 participants**. The status guard (§4.6) checks the counts.

**`room_number_picks`**: Lucky Number Selection (new in revision 3)
| Column | Type / constraint |
|---|---|
| `room_id` | `uuid not null` FK → `auction_rooms.id` `on delete cascade` |
| `user_id` | `uuid not null` |
| `selection_number` | `smallint not null check (selection_number between 1 and 10)` |
| `selected_at` | `timestamptz not null default now()`. The functions always write `v_now` explicitly (H3); the default exists only for completeness. |
| `is_auto_assigned` | `boolean not null default false` (3.3, M7). `true` when the server assigned the number after the selection deadline (§6.3). |
| | **PK (`room_id`, `user_id`)**: **one number per participant** (the required unique (`room_id`, `user_id`)) |
| | **unique (`room_id`, `selection_number`)**: **a number can be taken only once** |
| | **FK (`room_id`, `user_id`) → `room_members (room_id, user_id)`**: only participants of this room can pick |
| | **unique (`room_id`, `selection_number`, `user_id`)**, the target for the FK from `room_franchises` |

Rows can be inserted only while the room is `selecting` (trigger, §4.6), and **never updated**, so nobody can change a selection. There's no API write access; picks are made only through `select_number()`.

**`room_allocations`**: the saved shuffle result, one per room, forever (new in revision 3)
| Column | Type / constraint |
|---|---|
| `room_id` | `uuid` **PK**, FK → `auction_rooms.id` `on delete cascade`. **One allocation per room**, which also makes allocation idempotent. |
| `franchise_order` | `text[] not null`. `franchise_order[n]` is the franchise won by number *n*. Check `room_allocations_is_permutation` (§4.5, revised in 3.2 for H2): **one-dimensional**, **first index 1**, **exactly 10 elements**, containing **all 10 franchise codes**. Ten slots holding ten different codes leaves no room for a duplicate or a NULL, so this is **a true permutation**. |
| `rng_method` | `text not null`, e.g. `'pgcrypto gen_random_bytes; Fisher-Yates with rejection sampling'` |
| `animation_seed` | `text not null check (animation_seed ~ '^[0-9a-f]{32}$')`: random seed so every screen plays **the same** shuffle animation (§8). It **doesn't** decide the result; the stored `franchise_order` does. |
| `allocated_at` | `timestamptz not null default now()` |
| `triggered_by` | `uuid null` FK → `profiles.id` **`on delete restrict`** (3.3, N1; was `set null`, which would have been an UPDATE of an immutable row): the participant whose pick, or whose `complete_selection` call after the deadline, completed the selection |

Never updated (trigger) and never deleted through the API. It disappears only if the whole room is deleted.

### 4.4 Auction

**`room_lots`**: one row per auction player per room; **the auction results** (gap 5, below)
| Column | Type / constraint |
|---|---|
| `id` | `bigint generated always as identity` **PK** |
| `room_id` | `uuid not null` FK → `auction_rooms.id` `on delete cascade` |
| `auction_player_id` | `text not null` FK → `auction_players.id` |
| `lot_no` | `smallint not null`; **unique (`room_id`, `lot_no`)**; auction order (default: the official serial number, §12) |
| `base_price_lakh` | `integer not null check (> 0)`, copied from `auction_players` |
| `is_overseas` | `boolean not null`, copied from `auction_players` |
| `status` | `text not null default 'pending'`; `check (status in ('pending','live','sold','unsold'))` |
| `opened_at`, `ends_at`, `closed_at` | `timestamptz null` |
| `sold_to_franchise` | `text null` |
| `sold_price_lakh` | `integer null` |
| | **unique (`room_id`, `auction_player_id`)**: **a player can't be sold twice in a room** |
| | **unique (`id`, `room_id`)**, the target for room-carrying FKs |
| | **partial unique index on (`room_id`) where `status = 'live'`**: at most one live lot per room |
| | **FK (`room_id`, `sold_to_franchise`) → `room_franchises (room_id, franchise_code)`**: a buyer can only be a franchise of *this* room |
| | `check ((status = 'sold') = (sold_to_franchise is not null and sold_price_lakh is not null))` |
| | `check (sold_price_lakh is null or sold_price_lakh > base_price_lakh)`: with the increment rule, no player sells at base price (§5.3) |
| | `check (status = 'pending' or (opened_at is not null and ends_at is not null))` |
| | `check ((status in ('sold','unsold')) = (closed_at is not null))` |

**`bids`**
| Column | Type / constraint |
|---|---|
| `id` | `bigint generated always as identity` **PK** |
| `room_id` | `uuid not null` FK → `auction_rooms.id` `on delete cascade` |
| `lot_id` | `bigint not null` |
| `franchise_code` | `text not null` |
| `placed_by` | `uuid not null` |
| `previous_amount_lakh` | `integer not null`: the price the bid was made against (base price for the first bid) |
| `amount_lakh` | `integer not null` |
| `created_at` | `timestamptz not null default now()` |
| | **FK (`lot_id`, `room_id`) → `room_lots (id, room_id)`**: the lot is in this room |
| | **FK (`room_id`, `franchise_code`, `placed_by`) → `room_franchises (room_id, franchise_code, controlled_by)`**: **the bidder controls that franchise, in this room** |
| | **`check (amount_lakh = previous_amount_lakh + public.bid_increment_lakh(previous_amount_lakh))`**: the increment rule, enforced by the table itself (§5) |
| | **unique (`lot_id`, `amount_lakh`)** and **unique (`lot_id`, `previous_amount_lakh`)**: bids on a lot form one strict ladder, and two bids can never claim the same step |
| | index (`lot_id`, `amount_lakh desc`) |

**`auction_events`**: ordered, append-only log that drives Realtime
| Column | Type / constraint |
|---|---|
| `id` | `bigint generated always as identity` **PK** |
| `room_id` | `uuid not null` FK → `auction_rooms.id` `on delete cascade` |
| `seq` | `integer not null`; **unique (`room_id`, `seq`)**; from `auction_rooms.last_event_seq`, under the room lock, so the sequence has no gaps |
| `type` | `text not null`; `check (type in ('member_joined','member_left','host_transferred','selection_started','number_selected','number_auto_assigned','selection_completed','franchises_allocated','room_started','lot_opened','bid_placed','lot_sold','lot_unsold','room_paused','room_resumed','room_completed','room_cancelled'))` |
| `lot_id` | `bigint null`; FK (`lot_id`, `room_id`) → `room_lots (id, room_id)` |
| `franchise_code` | `text null`; FK (`room_id`, `franchise_code`) → `room_franchises` |
| `amount_lakh` | `integer null check (amount_lakh is null or amount_lakh > 0)` |
| `actor_id` | `uuid null` FK → `profiles.id` **`on delete restrict`** (3.3, N1; was `set null`, which would have been an UPDATE of an append-only row). Null means the **server** acted: `number_auto_assigned`, and the events written by the account-deletion handler. |
| `payload` | `jsonb not null default '{}'`. Must carry what screens need, because Realtime now delivers only this table (§8, M6). `number_auto_assigned`: `{user_id, seat_no, number}`. `selection_started`: `{selection_deadline_at}`. |
| `created_at` | `timestamptz not null default now()` |

**`audit_log`**: admin changes to reference data
`id` PK · `actor_id` FK → `profiles.id` **`on delete restrict`** (3.3, N1) · `table_name` · `row_pk` · `action` · `before jsonb` · `after jsonb` · `reason text not null` · `created_at`. Written only by triggers. **Append-only** (3.3): `audit_log_append_only` rejects `update`. This became possible once no `set null` action could ever need to update it.

### 4.5 Key constraints as SQL (design sketch, not a migration)

```sql
-- Host is exactly one column, and must be a member of the same room.
-- DEFERRABLE because create_room() inserts the room and its first member in one transaction.
alter table auction_rooms
  add constraint auction_rooms_host_is_member
  foreign key (id, host_user_id) references room_members (room_id, user_id)
  deferrable initially deferred;

-- At most 10 members: seats 1-10, one person per seat.
alter table room_members
  add constraint room_members_seat_range check (seat_no between 1 and 10),
  add constraint room_members_seat_unique unique (room_id, seat_no);

-- One franchise per participant; the controller is a member of THIS room.
alter table room_franchises
  add constraint room_franchises_one_per_member unique (room_id, controlled_by),
  add constraint room_franchises_controller_member
    foreign key (room_id, controlled_by) references room_members (room_id, user_id) on delete no action,
  add constraint room_franchises_bidder_key unique (room_id, franchise_code, controlled_by);

-- Lucky Number Selection: one number per participant, each number once, participants only.
alter table room_number_picks
  add constraint room_number_picks_pk primary key (room_id, user_id),
  add constraint room_number_picks_number_range check (selection_number between 1 and 10),
  add constraint room_number_picks_number_once unique (room_id, selection_number),
  add constraint room_number_picks_member foreign key (room_id, user_id) references room_members (room_id, user_id),
  add constraint room_number_picks_fk_target unique (room_id, selection_number, user_id);

-- The shuffle result is a permutation of exactly the 10 franchises (revised in 3.2, H2).
-- Revision 3 checked only cardinality + "contains all 10". That also accepted a 2x5 array
-- (cardinality 10) or an array starting at index 0 ('[0:9]={...}'), where franchise_order[n]
-- would return NULL or the wrong franchise for some number n.
-- coalesce(..., false): a CHECK whose result is NULL counts as PASSED, and array_ndims('{}')
-- is NULL, so without it some malformed arrays could slip through.
alter table room_allocations
  add constraint room_allocations_is_permutation check (coalesce(
        array_ndims(franchise_order) = 1                 -- one-dimensional
    and array_lower(franchise_order, 1) = 1              -- indexes start at 1, so numbers 1..10 map directly
    and array_length(franchise_order, 1) = 10            -- exactly 10 elements
    and franchise_order @> array['CSK','DC','GT','KKR','LSG','MI','PBKS','RR','RCB','SRH']::text[]
                                                         -- all 10 codes present => 10 distinct, no NULL
  , false));

-- Each franchise goes to the person who picked its number, and only after the allocation is saved.
alter table room_franchises
  add constraint room_franchises_number_once unique (room_id, selection_number),
  add constraint room_franchises_from_pick foreign key (room_id, selection_number, controlled_by)
    references room_number_picks (room_id, selection_number, user_id),
  add constraint room_franchises_after_allocation foreign key (room_id) references room_allocations (room_id);

-- A bid's lot and franchise are in the same room, and the bidder controls that franchise.
alter table bids
  add constraint bids_lot_same_room foreign key (lot_id, room_id) references room_lots (id, room_id),
  add constraint bids_bidder_controls_franchise
    foreign key (room_id, franchise_code, placed_by)
    references room_franchises (room_id, franchise_code, controlled_by),
  add constraint bids_increment check (amount_lakh = previous_amount_lakh + bid_increment_lakh(previous_amount_lakh)),
  add constraint bids_unique_amount unique (lot_id, amount_lakh),
  add constraint bids_unique_step unique (lot_id, previous_amount_lakh);

-- A player is sold at most once per room; at most one live lot per room.
alter table room_lots add constraint room_lots_player_once unique (room_id, auction_player_id);
create unique index room_lots_one_live on room_lots (room_id) where status = 'live';
```

### 4.6 Invariant triggers (backstops for the functions)

Every trigger function lives in `private` and is `security invoker`. Triggers fire as the role doing the write, which is always `postgres`: inside a security-definer RPC, in the account-deletion handler, or in the SQL editor. No client role can execute them (§7.1, M3).

| Trigger | Rule it enforces |
|---|---|
| `room_members_guard` (before insert/delete) | Members can join or leave **only while `status = 'lobby'`**. The host can't be deleted (the FK already blocks it). **Exception for whole-room deletion** (revised in 3.2, H1; see below): a delete is allowed when the parent room row no longer exists. |
| `auction_rooms_status_guard` (before update of `status`) | Allowed transitions only (§4.3). `lobby→selecting` requires exactly 10 members, a `room_settings` row (M5) and `selection_deadline_at` set (M7). `selecting→assigned` requires 10 picks, a `room_allocations` row and 10 `room_franchises`. `assigned→live` requires the same. `→completed` requires no `pending`/`live` lots. **`assigned`/`live`/`paused` → `cancelled` requires `private.is_admin()`** (3.2, H4). |
| `room_number_picks_guard` (before insert/update) | Insert only while the room is `selecting`. **Update always rejected**, so nobody can change their number. **Deadline backstop** (3.3, M7):<br>• a pick with `is_auto_assigned = false` requires `selected_at < selection_deadline_at`;<br>• an auto-assigned pick requires `selected_at >= selection_deadline_at`;<br>• `selected_at` must lie between the transaction start and `clock_timestamp()`, so it can't be backdated or postdated.<br>The functions write `selected_at = v_now`, so the guard checks the same instant the function decided on. |
| `profiles_guard` (before update/delete) (3.3, M4) | `delete` **always** rejected, even for the owner: profiles become tombstones, never disappear. On update: `id` can't change; `deleted_at` can't be cleared or changed once set; a profile with `deleted_at` set can't get a `display_name`. Nothing cascades *into* `profiles` (no FK from `auth.users`), so this can never block a room delete. |
| `audit_log_append_only` (before update) (3.3) | `update` rejected. As with the other append-only tables, `delete` is blocked by having no grant or policy, not by the trigger. |
| `room_allocations_immutable` (before update) | Always rejected |
| `room_settings_lock` (before update) | Settings can't change after `lobby`. Update only, so it never blocks a cascading delete. |
| `room_franchises_guard` | Insert only while the room is `selecting` **and** its allocation exists, and only if `franchise_code = franchise_order[selection_number]` of that allocation. `franchise_code`, `controlled_by` and `selection_number` can never be updated (only purse and slot columns change, in `finalize_lot`). |
| `bids_append_only`, `auction_events_append_only` | `update` rejected. Direct `delete` is impossible because no role is granted it and no RLS policy allows it. A trigger deliberately does **not** block delete, so deleting a whole room can still cascade (corrected in revision 3). |

#### Deleting a whole room (revision 3.2, H1)

**The problem in revision 3.1:**
- `room_members_guard` rejected every member delete unless the room was in `lobby`.
- Deleting a room that was `completed`, `cancelled` or `live` cascades to `room_members`.
- The guard fired on each of those cascaded deletes and rejected it, so **such rooms could never be deleted**.

**How the guard tells a cascade from a real "leave":**
- PostgreSQL runs `on delete cascade` *after* it has deleted the parent row, in the same statement.
- When the guard then looks for the parent, the room row is already gone.
- An ordinary leave (`leave_room`) always happens while the room still exists, and under its lock.

So the guard's rule becomes:

```sql
-- inside room_members_guard, TG_OP = 'DELETE' (design sketch)
select status into v_status from public.auction_rooms where id = old.room_id;
if not found then
  return old;              -- the parent room is gone: this is part of a whole-room delete
end if;
if v_status <> 'lobby' then
  raise exception using errcode = 'P0001', message = 'MEMBERSHIP_FROZEN';
end if;
return old;
```

**Why this doesn't weaken normal protection:**
- "Parent row not found" can only be true while that room itself is being deleted, or after it's gone.
- Every participant action happens while the room exists, so after `lobby` a participant still can't leave or be removed.
- No client can delete a room: `auction_rooms` has no `DELETE` privilege and no delete policy (§7.1).
- No new setting or session flag is involved, so there's nothing a client could set to fake a cascade.

**The rest of the cascade path (checked for 3.2):**
- **No other trigger blocks a delete:**
  - `room_number_picks_guard` covers insert/update only.
  - `room_allocations_immutable`, `room_settings_lock`, `bids_append_only` and `auction_events_append_only` cover update only.
  - `room_franchises_guard` covers insert/update only.
- **The links between room tables don't block it either.** These links all use the default `no action`:
  - `room_franchises` → `room_members`, `room_number_picks` and `room_allocations`;
  - `bids` → `room_lots` and `room_franchises`;
  - `auction_events` → `room_lots` and `room_franchises`;
  - `room_lots.sold_to_franchise` → `room_franchises`.

  `no action` is checked at the **end of the statement**, after every room-keyed table has been emptied through its own `on delete cascade` from `auction_rooms`. The deferrable host foreign key disappears with the room row.
- Nothing in the cascade path is `restrict`. The FKs into `profiles` (`room_members.user_id`, `room_allocations.triggered_by`, `auction_events.actor_id`) are `restrict`, but they point the other way: deleting a room deletes the *referencing* rows, never a profile. So they aren't involved (re-checked in 3.3 after N1 changed two of them from `set null`).

**Who deletes rooms:** only an admin, from the SQL editor, or a future retention job (decision #13). A cancelled room's history is kept until then (H4).

**Which migration creates each trigger (revision 3.1, C2):**
- `auction_rooms_status_guard` checks `room_lots` (no `pending`/`live` lots before `completed`), so it is created in migration 6 (`auction_schema`), together with `room_lots`. It also calls `private.is_admin()` from migration 4 (H4).
- The other room triggers use only room tables and are created in migration 5.
- `profiles_guard` and `audit_log_append_only` are created in migration 4, with their tables (3.3).
- No function that changes `status` exists before migration 7, so the status can never change without the guard.

---

## 5. Bid increment rules (confirmed)

All amounts are in lakh. The increment depends on the **current highest bid**. If there is no bid yet, the current price is the **base price**.

| Current highest bid (lakh) | Increment (lakh) |
|---|---|
| below 100 | **5** |
| 100 to 1,000 inclusive | **20** |
| above 1,000 | **25** |

**Next valid bid = current + increment(current).** The browser never chooses the amount; the database calculates it.

### 5.1 Functions (design sketch)

```sql
create function public.bid_increment_lakh(current_lakh integer)
returns integer language sql immutable strict parallel safe
set search_path = ''
as $$
  select case
           when current_lakh < 100   then 5
           when current_lakh <= 1000 then 20
           else 25
         end
$$;

create function public.next_bid_lakh(current_lakh integer)
returns integer language sql immutable strict parallel safe
set search_path = ''
as $$ select current_lakh + public.bid_increment_lakh(current_lakh) $$;
```

`bid_increment_lakh` is used in three places: the `bids_increment` check, inside `place_bid()`, and by the app to *display* the next amount. The display is only a hint; the database decides.

### 5.2 Worked examples (these become tests)
| Current | Increment | Next valid bid |
|---|---|---|
| 30 (base, no bids yet) | 5 | **35** ✔ matches the confirmed example |
| 95 | 5 | 100 |
| 100 | 20 | 120 |
| 200 (base, no bids yet) | 20 | 220 |
| 980 | 20 | 1,000 |
| 1,000 | 20 | 1,020 |
| 1,020 | 25 | 1,045 |

### 5.3 Consequence to confirm
Because the first valid bid is base + increment, **no player can sell at exactly their base price**. With a 30 lakh base, the lowest sale is 35 lakh. A lot with no bids is **unsold**. This follows directly from the confirmed example; listed in §12 for confirmation.

---

## 6. Server-side functions (RPC)

Rules for every **public RPC** (the functions in the table below, which the app calls with `supabase.rpc()`):
- `security definer`, `set search_path = ''`, all names fully qualified (`public.bids`).
- Privileges exactly as in §7.1: `revoke execute … from public, anon`, then `grant execute … to authenticated`.
- These rules apply **only** to public RPCs. Internal functions in `private` (`allocate_locked`, `secure_shuffle`, `secure_random_int`, `handle_new_user`, trigger functions) are granted to **no** client role (§7.1). The RLS helpers have their own grant (§7.1).
- The first line rejects calls with no user (`auth.uid() is null`). The second raises `ACCOUNT_DELETED` if the caller's profile has `deleted_at` set (3.3, M4: a JWT can outlive its account).
- **Check membership before the lock** (or the admin check, for `admin_cancel_room`; or the join code and `lobby` status, for `join_room`). A caller who fails it never reaches the lock (3.3, M1; §6.0).
- **Then lock the room row.** It's still the first and only lock the function takes.
- **Then recheck membership under the lock** (M1).
- **Then read the clock once:** `v_now := clock_timestamp()`, immediately after the lock is acquired, and use only `v_now` for deadlines and written times (§2 rule 4, H3).
- Read any row that can change (lots, bids, franchises) **after** the lock. Only immutable facts, such as a lot's `room_id`, may be read before it.
- Errors are raised with a stable code (e.g. `'BID_STALE'`) that the app can translate into a friendly message.
- **Every room RPC has `set lock_timeout = '5s'`** in its definition (3.3, M1, defence in depth). If the room lock can't be had in 5 s, the call fails with `ROOM_BUSY` (SQLSTATE `55P03` mapped by the app) instead of piling up. It must stay below Supabase's statement timeout for API roles, whose exact value must be checked (§11.1).

| Function | Who | What it does (inside one transaction) |
|---|---|---|
| `set_display_name(p_display_name)` | any signed-in user | Acts on the caller's own profile only. Trims the name. If it fails the `profiles` rules (2–40 characters, no control characters), it raises `DISPLAY_NAME_INVALID`. Otherwise it saves the name with `insert … on conflict (id) do update … where profiles.deleted_at is null`, so it also creates a missing profile. For a deleted profile it raises `ACCOUNT_DELETED` (M4). Used for onboarding and renaming (§4.2). Doesn't lock any room. |
| `create_room(p_name)` | any signed-in user | `PROFILE_INCOMPLETE` if the caller has no display name. Generates a unique `join_code`, inserts the room with `host_user_id = auth.uid()`, inserts the host into seat 1, and inserts `room_settings (room_id)` **only**, so the column defaults of 30/10/120 s apply (M5). The deferred host FK is checked at commit. Locks nothing: the room is new. |
| `join_room(p_join_code)` | any signed-in user | `PROFILE_INCOMPLETE` if the caller has no display name. **Before the lock** (M1): find the room by join code, with no lock. If there's no such code → `ROOM_NOT_FOUND`. If the status isn't `lobby` → `ROOM_NOT_JOINABLE`. Both return without locking anything. **Then** lock the room and **recheck** `lobby` (it may have moved to `selecting` while we waited) and that the caller isn't already a member. Takes the lowest free seat 1–10; if there's none, the room is full (`ROOM_FULL`). Logs `member_joined`. |
| `leave_room(p_room_id)` | member | `lobby` only. **The host can't leave**: they must transfer the host role or cancel the room. |
| `transfer_host(p_room_id, p_user_id)` | host | Target must be a member of the room whose profile isn't deleted (`TARGET_NOT_ACTIVE`). Allowed in any non-final status (§12). |
| `update_room_settings(…)` | host | `lobby` only. Values are checked by the table's constraints (§4.3). |
| `start_franchise_selection(p_room_id)` | host | Requires `lobby` and **exactly 10 members**. Sets `selection_started_at = v_now` and **`selection_deadline_at = v_now + selection_seconds`** (M7). Status becomes `selecting`; membership is frozen. Logs `selection_started` with the deadline. (§6.3) |
| `select_number(p_room_id, p_number)` | participant | Locks in the caller's own number, **only before the deadline**. When the 10th number is taken, it runs the shuffle and allocation **in the same transaction**. After the deadline it auto-assigns instead (M7). (§6.3) |
| `complete_selection(p_room_id)` | any participant | New in 3.3 (M7). **Idempotent.** After `selection_deadline_at`, the server assigns the remaining free numbers at random and runs the allocation. Before it → `SELECTION_DEADLINE_NOT_REACHED`. Already allocated → returns the saved allocation. (§6.3) |
| `allocate_franchises(p_room_id)` | any participant | **Idempotent.** Returns the saved allocation. It can't produce a new one: allocation happens automatically on the 10th pick, and this function exists so a client can safely ask again. It takes no franchise or number arguments. (§6.3) |
| `start_room(p_room_id)` | host | Requires `assigned` and 10 franchises. Creates the 282 `room_lots` (`lot_no` = official order, §12), copying base price and overseas flag. Status becomes `live`, then the first lot opens. |
| `open_next_lot(p_room_id)` | host (or automatic after a lot closes, §12) | Requires `live` and no live lot. Opens the lowest pending lot: `opened_at = v_now`, `ends_at = v_now + bid_timer_seconds` (`v_now` = `clock_timestamp()` after the lock, H3). If none is pending, the room becomes `completed`. |
| `place_bid(p_lot_id, p_expected_amount_lakh)` | participant | See §6.1 |
| `finalize_lot(p_lot_id)` | any member | See §6.2 |
| `pause_room` / `resume_room` | host | Pause stores `paused_remaining_ms = greatest(0, ends_at − v_now)` for the live lot. Resume sets `ends_at = v_now + remaining`. Both use `v_now` = `clock_timestamp()` after the lock (H3). Bids and finalization are rejected while paused. |
| `cancel_room(p_room_id, p_reason)` | host | **Only in `lobby` or `selecting`** (revised in 3.2, H4). In `assigned`, `live` or `paused` it raises `CANCEL_NOT_ALLOWED`; in `completed`/`cancelled` it raises `ROOM_FINAL`. `p_reason` is required (3–200 characters). Logs `room_cancelled` with the reason and the previous status, and sets `ended_at = v_now`. Deletes nothing: picks, events and members are kept. |
| `admin_cancel_room(p_room_id, p_reason)` | admin (`private.is_admin()`) | New in 3.2 (H4). The only way to cancel a room that is `assigned`, `live` or `paused`, for example a room abandoned for good. Reason required. Logs `room_cancelled` with `{by: 'admin', reason, previous_status}`. The allocation, franchises, lots, bids and events are all kept. Not callable by `anon`. For a non-admin it raises `NOT_ADMIN` **before taking any lock** (M1); an admin isn't a room member, so the admin check replaces the membership check. |
| `server_time()` | anyone signed in | Returns `clock_timestamp()`, so browsers can correct their clock offset for the countdown (H3) |

### 6.0 Membership before the lock, and again after it (revision 3.3, M1)

**The problem in revision 3.2:**
- Every room RPC locked the room row **first** and checked membership afterwards.
- `select … for update` waits for, and then holds, the row lock *no matter who asks*. The security-definer RPC runs as `postgres`, so RLS doesn't stop it.
- So any signed-in user who knew a room id, or a lot id (lot ids are a guessable `bigint` sequence), could make that room's members queue behind them:
  - by calling `place_bid` or `finalize_lot` with someone else's lot id, in a loop;
  - each call took the lock, then failed with `NOT_PARTICIPANT`.
- The answer was a permissions error, but the lock had already been taken. That is a cheap way to stall someone else's live auction.

**The correction: check, lock, check again.**

```sql
-- Start of every member-only room RPC (design sketch). p_room_id comes from the argument,
-- or from room_lots.room_id for place_bid / finalize_lot (a lot's room_id never changes).
v_uid := auth.uid();
if v_uid is null then raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED'; end if;
if exists (select 1 from public.profiles where id = v_uid and deleted_at is not null) then
  raise exception using errcode = 'P0001', message = 'ACCOUNT_DELETED';
end if;

-- 1. Without any lock. The SAME error whether the room or lot doesn't exist or the caller
--    isn't in it, so nobody can probe which room or lot ids exist.
if v_room_id is null or not private.is_room_member(v_room_id) then
  raise exception using errcode = 'P0001', message = 'ROOM_NOT_FOUND';   -- 'LOT_NOT_FOUND' for lot RPCs
end if;

-- 2. The single room lock (lock_timeout 5s on the function -> ROOM_BUSY).
perform 1 from public.auction_rooms where id = v_room_id for update;
v_now := clock_timestamp();                                               -- H3

-- 3. Recheck under the lock. While we waited, a lobby member may have left, or been removed
--    because their account was deleted (§4.2).
if not private.is_room_member(v_room_id) then
  raise exception using errcode = 'P0001', message = 'ROOM_NOT_FOUND';
end if;
-- ...then read the rows that can change, as before.
```

**Why both checks are needed:**
- **The first check alone** has a race. Membership read without a lock can be out of date by the time the lock is granted: a `leave_room` or an account deletion could commit while this call waits. The recheck reads membership *after* those have committed, under the same lock they used.
- **The second check alone** is revision 3.2's bug: the lock is already held by then.
- In `selecting` and later, membership is frozen by `room_members_guard`, so the recheck can only fail in `lobby`, or if the account was deleted. It costs one index lookup.

**Which functions use which pre-lock check:**

| Function | Check before the lock | Recheck after it |
|---|---|---|
| `place_bid`, `finalize_lot` | lot exists **and** caller is a member of its room (`LOT_NOT_FOUND` for both cases) | member |
| `leave_room`, `transfer_host`, `update_room_settings`, `start_franchise_selection`, `select_number`, `complete_selection`, `allocate_franchises`, `start_room`, `open_next_lot`, `pause_room`, `resume_room`, `cancel_room` | caller is a member (`ROOM_NOT_FOUND`) | member, then the host check where the function is host-only |
| `admin_cancel_room` | `private.is_admin()` (`NOT_ADMIN`) | `private.is_admin()` |
| `join_room` | room found by join code **and** status `lobby` | status still `lobby`; caller not already a member |
| `create_room`, `set_display_name`, `server_time` | no room lock at all | — |

**What a non-member can still do:**
- **`join_room`** can lock a room, but only with that room's 8-character join code, only while it's in `lobby`, and only for the moment it takes to join. The join code *is* the invitation.
- **Nothing else.** A participant who spams calls in their own room can still slow it down. That is bounded by `lock_timeout`, and rate limiting is out of scope for the database.

`private.is_room_member` is security definer, and `auth.uid()` reads the request's JWT claims whatever role the function runs as. So calling the helper from inside a security-definer RPC answers for the real caller.

### 6.1 `place_bid(p_lot_id, p_expected_amount_lakh)`
1. `uid := auth.uid()`. Read the lot's `room_id` (it never changes, so reading it before the lock is safe). If there's no such lot, or the caller isn't a member of its room → `LOT_NOT_FOUND`, **without taking any lock** (M1, §6.0). **Lock the room row** `for update`. **Then** `v_now := clock_timestamp()` (H3), recheck membership (M1), and re-read the lot row, which `finalize_lot` or an earlier bid may have changed while we waited.
2. The room must be `live` (not `paused`): otherwise `ROOM_NOT_LIVE`.
3. The lot must be `live` and `v_now < ends_at`: otherwise `LOT_CLOSED`. A call that queued for the lock past the deadline is now rejected, even though its transaction started before the deadline.
4. Find the caller's franchise: `room_franchises where room_id = … and controlled_by = uid`. If there's none, the caller isn't a participant: `NOT_PARTICIPANT`.
5. `top :=` the highest bid on the lot. `current := coalesce(top.amount_lakh, lot.base_price_lakh)`.
6. If `top.franchise_code` is the caller's franchise: `ALREADY_LEADING` (no bidding against yourself).
7. `next := current + bid_increment_lakh(current)`.
8. **If `p_expected_amount_lakh <> next`: `BID_STALE`, returning `next`.** The amount the user saw on screen is exactly the amount they pay. If someone else bid first, they are told the new price instead of being charged more than they agreed to.
9. `next > purse_remaining_lakh`: `INSUFFICIENT_PURSE`.
10. `slots_remaining < 1`: `SQUAD_FULL`. If `lot.is_overseas` and `overseas_slots_remaining < 1`: `OVERSEAS_FULL`.
11. Insert the bid with `previous_amount_lakh = current`, `amount_lakh = next` and `created_at = v_now`. The table's own checks verify the increment and the room links again.
12. Extend the timer: `ends_at := greatest(ends_at, v_now + make_interval(secs => bid_extension_seconds))` (H3: the same `v_now` as step 3).
13. Append a `bid_placed` event (`seq = last_event_seq + 1`). Return the new state.

Only **one lot is live per room**, and purse and slots change only when a lot is finalized, under the same lock. So a franchise can never be committed to two purchases at once, and the purse check in step 9 can't be invalidated before the sale.

### 6.2 `finalize_lot(p_lot_id)` (idempotent: safe to call many times)
1. Read the lot's `room_id` and check membership **before any lock** (`LOT_NOT_FOUND`, M1, §6.0). Lock the room row, **then** `v_now := clock_timestamp()` (H3), recheck membership, then read the lot. If the lot is already `sold`/`unsold`, return its result and do nothing (this makes it idempotent).
2. The lot must be `live`, the room `live`, and `v_now >= ends_at`: otherwise `LOT_NOT_EXPIRED`. `ends_at` is read after the lock, so it includes any extension from a bid that committed while this call was waiting.
3. `top :=` the highest bid.
   - **If there's a bid:** the lot becomes `sold`, recording `sold_to_franchise`, `sold_price_lakh` and `closed_at = v_now`. Subtract the price from the buyer's `purse_remaining_lakh` and 1 from `slots_remaining`, plus 1 from `overseas_slots_remaining` if the player is overseas. The `check (>= 0)` constraints are a final guard. Log `lot_sold`.
   - **If there's no bid:** the lot becomes `unsold`, with `closed_at = v_now`. Log `lot_unsold`.

**Why bid and finalize can't both win (H3):** both functions take the same room lock and then read the clock.
- If the bid gets the lock first with `v_now < ends_at`, it is accepted and extends `ends_at`. `finalize_lot` then sees the new `ends_at` and reports `LOT_NOT_EXPIRED`.
- If `finalize_lot` gets the lock first with `v_now >= ends_at`, the lot closes. The bid then sees a closed lot (`LOT_CLOSED`).

Either way, a decision is always made against the current time and the current row.
4. If no pending lots remain, the room becomes `completed`. Otherwise open the next lot or wait for the host (§12).

**Who calls it?** We don't run our own server. When a browser's countdown reaches zero it calls `finalize_lot()`; the first call does the work and later calls return the same result. A `pg_cron` safety net that finalizes expired lots is optional (§12 #7). It would cover the case where every browser is closed. **It is not assumed to exist.** Whether `pg_cron` can be enabled on this Free-plan project must be checked in the dashboard (§11.1), and **no rule depends on it**: an expired lot simply stays `live` until the next call, and no bid can be accepted after `ends_at` anyway (H3).

---

### 6.3 Lucky Number Selection + Franchise Shuffle (new in revision 3)

**The workflow, step by step, and where each step is enforced:**

| # | Step | Enforced by |
|---|---|---|
| 1 | All 10 participants join | `join_room`; seats 1–10 |
| 2 | Host starts franchise selection | `start_franchise_selection`: host only, exactly 10 members, `lobby → selecting` |
| 3 | Numbers 1–10 shown to everyone | The app reads `room_number_picks`; taken numbers are shown as locked |
| 4 | Each participant selects exactly one number | `select_number` uses **only `auth.uid()`**; PK (`room_id`, `user_id`) |
| 5 | A selected number is immediately locked for everyone | unique (`room_id`, `selection_number`); the new pick is broadcast at once (§8) |
| 6 | No second number, no changing | PK (`room_id`, `user_id`) + `update` rejected by trigger + no API write access |
| 7 | Simultaneous picks of the same number: one wins, the other gets a clear error | Room-row lock serializes the calls; the loser gets `NUMBER_TAKEN` with the list of free numbers. The unique constraint is the backstop. |
| 8 | Selection closes automatically after 10 picks | The 10th `select_number` call runs the allocation in the same transaction, and status becomes `assigned` |
| 8a | …or at the selection deadline (3.3, M7) | `selection_deadline_at` is set by the server. After it, no participant can choose a number (`select_number` checks `v_now`; `room_number_picks_guard` backstops it). The first call after the deadline (`complete_selection`, or a late `select_number`) assigns the free numbers at random and allocates. |
| 9 | Secure random permutation, server-side | `private.secure_shuffle()` using `pgcrypto`'s `gen_random_bytes` (below) |
| 10 | One unique franchise per number | `room_allocations` permutation check; `room_franchises` unique number, PK, and the FK to the pick |
| 11 | Mapping saved permanently | `room_allocations` + `room_franchises`, immutable |
| 12 | Everyone sees the same animation and result | `franchises_allocated` event with the mapping, `animation_seed` and `allocated_at` (§8) |
| 13 | Refresh or reconnect never changes the result | The result is **read** from the database, never recomputed by the client. There's one allocation per room (PK). |
| 14 | Host can't manipulate the allocation | No function accepts a franchise, a permutation or another person's number. `select_number` acts only for the caller. The allocation takes no input beyond the room ID. No API writes. Immutable after saving. |
| 15 | Auction only after allocation | `start_room` requires `assigned`; the status guard requires the allocation and 10 franchises |

**`select_number(p_room_id, p_number)`**
1. `uid := auth.uid()`. If `p_number` isn't between 1 and 10: `NUMBER_OUT_OF_RANGE`.
2. **Before the lock**, the caller must be a member: otherwise `ROOM_NOT_FOUND` (M1, §6.0; this replaces the old post-lock `NOT_PARTICIPANT` step).
3. **Lock the room row** `for update`. Concurrent calls for the same room now queue here. Then `v_now := clock_timestamp()` and recheck membership.
4. Room status must be `selecting`: otherwise `SELECTION_NOT_OPEN` (still `lobby`) or `SELECTION_CLOSED` (already `assigned` or later).
5. **Deadline (3.3, M7). If `v_now >= selection_deadline_at`, the chosen number is not accepted.**
   - Instead, run `private.auto_assign_numbers_locked(room, v_now)` and then `private.allocate_locked(room)` in this transaction.
   - **Return** (don't raise) `{outcome: 'deadline_passed', your_number, allocation}`. Raising would roll back the auto-assignment, and the next caller would just repeat it.
6. If the caller already has a pick: `ALREADY_SELECTED`, returning their number.
7. If `p_number` is taken: `NUMBER_TAKEN`, returning the numbers still free.
8. Insert the pick with `selected_at = v_now` and `is_auto_assigned = false`. A unique violation, which is only possible if the lock were bypassed, is converted to the same two error codes.
9. Log `number_selected` (number + participant) with the next `seq`.
10. **If this was the 10th pick:** run `private.allocate_locked(room)` in this same transaction (below).
11. Return the room's selection state.

If anything in step 10 fails, the whole transaction rolls back, **including the 10th pick**. The room is never left with 10 picks and no allocation; the participant simply retries.

#### Selection deadline (revision 3.3, M7)

**The problem in revision 3.2:**
- Decision #15 proposed a deadline after which the server assigns missing numbers, but the schema had nowhere to store the deadline and no event for an automatic assignment.
- Nothing stopped a late pick.
- So one inactive participant could leave a room in `selecting` forever, with membership frozen, so they couldn't even be replaced.

**The correction:**
- **Stored on the server.** `auction_rooms.selection_deadline_at` is set once by `start_franchise_selection` (`v_now + room_settings.selection_seconds`, default 120 s, M5). No function changes it. The browser only displays a countdown to it (with the `server_time()` offset, §8).
- **Enforced by the server, with the server's clock.** `select_number` compares `v_now`, read after the lock, with the deadline (step 5). `room_number_picks_guard` independently rejects a manual pick with `selected_at >= selection_deadline_at`, and an automatic one before it (§4.6). A browser whose clock is wrong can't pick late.
- **Nothing needs to run at the exact second.** The deadline is a fact in the database; it takes effect at the **first call after it**:
  - every participant's browser calls `complete_selection` when its countdown reaches zero, plus a small random delay so ten calls don't arrive at once;
  - it calls it again on page load, if the deadline has passed;
  - the first call does the work, and later calls return the same result.
  - If every browser is closed, the room waits in `selecting` with the deadline passed. The assignment happens when anyone returns. No pick can be made in the meantime, so the outcome doesn't depend on when that is.
  - `pg_cron` is **not** required, and not assumed to be available on the Free plan (§11.1).

**`complete_selection(p_room_id)`** (any participant; idempotent)
1. Membership before the lock, lock, `v_now`, membership again (§6.0).
2. Status `assigned`, `live`, `paused` or `completed` → return the saved allocation. `cancelled` → `ROOM_FINAL`. `lobby` → `SELECTION_NOT_OPEN`.
3. `selecting` and `v_now < selection_deadline_at` → `SELECTION_DEADLINE_NOT_REACHED`, returning the deadline.
4. Otherwise `private.auto_assign_numbers_locked(room, v_now)`, then `private.allocate_locked(room)`, and return the allocation.

**`private.auto_assign_numbers_locked(p_room_id, p_now)`** (internal; `security invoker`; no client grant, §7.1; the caller already holds the room lock)
1. Require status `selecting` and `p_now >= selection_deadline_at`; otherwise raise `SELECTION_DEADLINE_NOT_REACHED` (an internal guard).
2. `free :=` the numbers 1–10 not yet picked, in ascending order. `missing :=` the members with no pick, in `seat_no` order.
3. For each missing member, in seat order:
   - `k := private.secure_random_int(cardinality(free))`, then `n := free[k]`, then remove `free[k]`;
   - insert the pick `(user, n, selected_at = p_now, is_auto_assigned = true)`;
   - log `number_auto_assigned` with `actor_id = null` (the server) and payload `{user_id, seat_no, number}`.

   Drawing uniformly from the remaining numbers for each member in turn gives every possible assignment the same probability. It uses the same secure source as the shuffle, never `random()`, and the host has no input.
4. Return. The caller then runs `allocate_locked`, which now sees 10 picks and logs `selection_completed` and `franchises_allocated` as usual.

**A pick and the deadline arriving together:** both calls take the room lock and then read `v_now`.
- If the pick is first and `v_now < deadline`, it is stored as a normal pick.
- If the deadline call is first, or the pick's own `v_now` is at or after the deadline, the server assigns the number.

Either way there are exactly 10 picks and one allocation (tested, §9).

**Fairness is unchanged.** The franchise shuffle still happens only after all 10 numbers are fixed. A number assigned by the server has the same 1-in-10 chance of each franchise as one a participant chose.

**`private.allocate_locked(p_room_id)`** (internal; `security invoker`; not callable through the API; the room lock is already held)
1. If `room_allocations` already has this room: **return it unchanged** (idempotent).
2. Require status `selecting` and exactly 10 picks: otherwise `SELECTION_INCOMPLETE`.
3. `order := private.secure_shuffle(array['CSK','DC','GT','KKR','LSG','MI','PBKS','RR','RCB','SRH'])`.
4. Insert `room_allocations` (`franchise_order = order`, a 16-byte hex `animation_seed` from `gen_random_bytes`, `allocated_at = clock_timestamp()` (read while the caller holds the room lock, H3; the signature stays `allocate_locked(uuid)`), `triggered_by = auth.uid()`).
5. For each pick, insert `room_franchises` with `franchise_code = order[selection_number]` and `controlled_by` = that picker. Purse and slots are copied from the franchise's **active** snapshot (MI 3,025).
6. Status `selecting → assigned`, `allocated_at` set. The status guard re-checks 10 picks, the allocation and 10 franchises.
7. Log `selection_completed` and `franchises_allocated`. The latter's payload holds the full mapping (number → franchise → participant), `animation_seed` and `allocated_at`.

**Public `allocate_franchises(p_room_id)`:** locks the room and calls `private.allocate_locked`. After the 10th pick it just returns the saved result. Before that it raises `SELECTION_INCOMPLETE`. Calling it any number of times never changes anything.

**Secure randomness (design sketch).** Postgres's `random()` is a fast pseudo-random generator that isn't meant for security, so it isn't used. `gen_random_bytes()` from the `pgcrypto` extension (Supabase installs it in the `extensions` schema) draws from a cryptographically strong source. Bytes are turned into an unbiased shuffle with Fisher–Yates and **rejection sampling**, which discards the few byte values that would make some outcomes slightly more likely:

```sql
-- Uniform random integer in 1..n (1 <= n <= 256), no modulo bias.
-- Revised in 3.2 (H6): revision 3 computed lim in DECLARE, which runs BEFORE the range
-- check, so n = 0 failed with "division by zero" and n = NULL silently produced NULL.
-- Now n is validated first and lim is computed only for a valid n.
create function private.secure_random_int(n integer) returns integer
language plpgsql volatile set search_path = '' as $$
declare
  lim integer;      -- assigned after validation
  b   integer;
begin
  if n is null or n < 1 or n > 256 then
    raise exception using errcode = '22023',            -- invalid_parameter_value
                          message = 'secure_random_int: n must be between 1 and 256';
  end if;
  lim := 256 - (256 % n);   -- n = 10: accept bytes 0..249, redraw 250..255; n = 256: accept all
  loop
    b := get_byte(extensions.gen_random_bytes(1), 0);
    if b < lim then return (b % n) + 1; end if;
  end loop;
end $$;

-- Fisher–Yates shuffle: every one of the 10! orders is equally likely.
-- Input check added in 3.2 alongside H6: the swap loop indexes a[1..n], so the input must be
-- a non-null one-dimensional array starting at index 1 (the same shape rule as H2).
create function private.secure_shuffle(items text[]) returns text[]
language plpgsql volatile set search_path = '' as $$
declare
  a text[] := items;
  i integer; j integer; t text;
begin
  if items is null
     or cardinality(items) > 256
     or (cardinality(items) > 0 and not coalesce(array_ndims(items) = 1 and array_lower(items, 1) = 1, false)) then
    raise exception using errcode = '22023', message = 'secure_shuffle: need a 1-D array indexed from 1, at most 256 items';
  end if;
  for i in reverse cardinality(a)..2 loop
    j := private.secure_random_int(i);
    t := a[i]; a[i] := a[j]; a[j] := t;
  end loop;
  return a;
end $$;
```

**Who can call these functions:** nobody outside the database. `secure_random_int` and `secure_shuffle` live in `private`, which the API doesn't expose. `EXECUTE` is revoked from `public`, `anon`, `authenticated` and `service_role` (§7.1). Only `private.allocate_locked` and `private.auto_assign_numbers_locked` (3.3) call them, inside the security-definer `select_number`, `complete_selection` and `allocate_franchises`, which run as the owner. All four internal functions are `security invoker` (M3). Even a mistaken grant would let a client run them only with the client's own privileges, which include no write on any table.

**Why the number choice is fair:** the permutation is generated only **after** all 10 numbers are locked, and it's uniformly random. So every number has the same 1-in-10 chance of each franchise. Nobody, whether the host, a participant or an API caller, can see or influence the result before it exists. The number is a fun, transparent ritual; it can't be gamed.

## 7. Row Level Security: every table

RLS is **enabled on every table**. Policies rely on three private helpers, which live in a `private` schema that the API doesn't expose. All are `security definer` and `stable`, with `set search_path = ''`. Running them as definer avoids the recursive-policy error ("infinite recursion detected in policy for relation room_members"):
- `private.is_room_member(room_id uuid) returns boolean`: is `auth.uid()` in `room_members` for this room, **with a profile that isn't deleted** (3.3, M4)?
- `private.is_admin() returns boolean`: is `auth.uid()` in `admin_users`?
- `private.shares_room_with(user_id uuid) returns boolean` (3.3, M2): do `auth.uid()` (not deleted) and this user sit in at least one common room? See §7.2.

Policies run with the privileges of the person running the query. So these helpers must be executable by `authenticated`, while everything else in `private` must not be. §7.1 gives the exact privileges.

| Table | `select` | `insert` / `update` / `delete` through the API |
|---|---|---|
| `data_sources`, `franchises`, `auction_players`, `retained_players`, `franchise_purse_snapshots`, `data_discrepancies` | everyone (`anon` and `authenticated`) | **none**. Admin functions only; logged in `audit_log`. |
| `admin_users` | own row only (`user_id = auth.uid()`) | **none** (SQL editor only) |
| `audit_log` | `private.is_admin()` | **none** (triggers only) |
| `profiles` | own row (`id = (select auth.uid())`), **or** `private.shares_room_with(id)` (§7.2, M2). Tombstones of co-members stay visible (null name), so the app can show "Deleted participant". | **none.** The row is created by the sign-up trigger, and the name is set only through `set_display_name` (§4.2), which trims and validates it. **Never deleted:** the account-deletion trigger turns it into a tombstone (§4.2, M4). (Revision 3 had a column grant for `update`; it was removed in 3.1 so there's a single validated path.) |
| `auction_rooms` | `private.is_room_member(id)` | **none** (RPC only) |
| `room_settings` | `private.is_room_member(room_id)` | **none** (`update_room_settings` RPC) |
| `room_members` | `private.is_room_member(room_id)` | **none** (`join_room` / `leave_room`) |
| `room_franchises` | `private.is_room_member(room_id)` | **none** |
| `room_number_picks` | `private.is_room_member(room_id)`: everyone in the room sees which numbers are taken, and by whom | **none** (`select_number` only) |
| `room_allocations` | `private.is_room_member(room_id)` | **none** (written once, by the 10th `select_number`) |
| `room_lots` | `private.is_room_member(room_id)` | **none** |
| `bids` | `private.is_room_member(room_id)` | **none** |
| `auction_events` | `private.is_room_member(room_id)` | **none** |

Notes:
- **Rooms are found only by join code, through `join_room()`.** There's no policy that lets anyone list rooms, so a non-member can't see that a room exists.
- **Emails are never exposed.** They live in `auth.users`, which the API doesn't serve. Other participants see display names only.
- **Realtime `postgres_changes` applies RLS to `INSERT` and `UPDATE` events** for each subscriber, so a non-member receives none of them. **It can't apply RLS to `DELETE` events** (3.3, M6). That is why only `auction_events` is published; §8 explains what a `DELETE` event can reveal. If Broadcast or Presence channels are added later (for example "who's online"), they must be **private channels** with Realtime Authorization policies.
- Table privileges are listed in §7.1. Clients have **no** `insert`/`update`/`delete` privilege on any table, so even an accidentally permissive policy can't open writes.

### 7.1 Privileges: who may use which object (revision 3.1, audit C3)

**Two layers have to be right.** RLS decides *which rows* a role sees. Privileges decide *whether the role may use the object at all*. Revision 3 never gave `authenticated` the right to use the `private` schema or run the helpers. Every policy that calls `private.is_room_member()` would therefore have failed with a permission error, so members couldn't read their own room.

**Two defaults make explicit grants necessary:**
- PostgreSQL gives `EXECUTE` on every new function to `PUBLIC`, which means every role, including `anon`.
- Supabase adds default privileges so that functions and tables that `postgres` creates in `public` are granted to `anon`, `authenticated` and `service_role`.

So every object below starts from a revoke, and every grant is written out.

**Roles involved:**
- `anon`: no session.
- `authenticated`: signed in with OTP.
- `supabase_auth_admin`: Supabase Auth's role, which inserts into `auth.users`.
- `postgres`: owns every object and runs the migrations.
- `service_role`: bypasses RLS. It is **never** used by the app (§11).

| Object | `anon` | `authenticated` | Reason |
|---|---|---|---|
| Schema `private` | none | **`USAGE`** | Lets the policies reach the helpers. `USAGE` alone opens nothing: each function in it has its own `EXECUTE` privilege, revoked by default. `private` is **not** an exposed API schema (§11), so nothing in it can be called through the REST API or `supabase.rpc()`. |
| `private.is_room_member(uuid)`, `private.is_admin()`, `private.shares_room_with(uuid)` (3.3, M2) | none | **`EXECUTE`** | Called by the RLS policies (§7). They answer only about the caller (`auth.uid()`). `is_room_member` reveals whether the caller belongs to a room, which they already know. `shares_room_with` reveals whether the caller shares a room with a given user id; the only way to learn another user's id is to read it from a room the caller is in. |
| **Internal functions** (3.3, M3, complete list): `private.allocate_locked(uuid)`, `private.auto_assign_numbers_locked(uuid, timestamptz)`, `private.secure_shuffle(text[])`, `private.secure_random_int(integer)` | none | **none** | Called only from inside the security-definer RPCs. Those run as `postgres`, the owner, so they need no grant. A client can never start a shuffle, an allocation or an auto-assignment directly. Also revoked from `service_role`, which the app never uses (§11): even someone holding that key can't call them through the API. |
| **Auth trigger functions:** `private.handle_new_user()`, `private.handle_user_deleted()` (3.3, M4) | none | **none** | Run only by their `auth.users` triggers. PostgreSQL doesn't check `EXECUTE` when a trigger fires, so `supabase_auth_admin` needs no grant; it also needs none on `profiles`, because the functions are security definer. Revoked from `public`, `anon`, `authenticated` and `service_role`. |
| **Table trigger functions** (complete list, 3.3, M3): `private.room_members_guard()`, `private.auction_rooms_status_guard()`, `private.room_number_picks_guard()`, `private.room_allocations_immutable()`, `private.room_settings_lock()`, `private.room_franchises_guard()`, `private.reject_update()` (shared by `bids_append_only`, `auction_events_append_only` and `audit_log_append_only`), `private.profiles_guard()`, `private.audit_reference_change()` | none | **none** | Same: triggers fire without an `EXECUTE` check. The revoke stops anyone calling them as ordinary functions. All `security invoker`. |
| Public RPCs (§6, including `set_display_name` and `admin_cancel_room`) | none | **`EXECUTE`** | The only way to change data. `admin_cancel_room` is executable by `authenticated` but checks `private.is_admin()` itself and raises `NOT_ADMIN` for anyone else. |
| `public.bid_increment_lakh(integer)`, `public.next_bid_lakh(integer)` | none | **`EXECUTE`** | Plain arithmetic, **not** security definer. The app uses them to display the next bid. The `bids_increment` check runs them as the inserting role, which is `postgres` inside `place_bid`. |
| Reference tables (§4.1) | `SELECT` | `SELECT` | Read-only. Policies are `to anon, authenticated`. |
| `profiles`, `admin_users`, `audit_log` | none | `SELECT` | RLS filters the rows. No writes. |
| Room tables: `auction_rooms`, `room_settings`, `room_members`, `room_number_picks`, `room_allocations`, `room_franchises`, `room_lots`, `bids`, `auction_events` | **none** | `SELECT` | RLS filters the rows. Writes happen only through RPCs. Policies are `to authenticated`, so `anon` never evaluates a helper. |

**Rules that keep the helpers safe:**
- The helpers are `security definer` and owned by `postgres`, which also owns `room_members`, `profiles` and `admin_users`. A table's owner isn't subject to its RLS unless `force row level security` is set. The helpers' own lookups are therefore never filtered, so they never recurse. **Don't** set `force row level security` on `room_members`, `profiles` or `admin_users`.
- The helpers are `stable` and return only a boolean.

**Internal functions are locked down three ways (revision 3.3, M3).** Revision 3.2 listed only some internal functions by name, and PostgreSQL gives `EXECUTE` on every new function to `PUBLIC`. Any internal function that wasn't on the list, such as a trigger function or a helper added later, stayed executable by `anon` and `authenticated`. Now:
1. **An explicit revoke for every internal function, by name** (the lists in the table above), in the migration that creates it, `from public, anon, authenticated, service_role`. There's still no blanket "revoke from public" default, for the extension reason given in the sketch below.
2. **`security invoker` unless the function is on the definer allowlist.** Even if a grant were ever added by mistake, an invoker function runs with the *caller's* privileges, and client roles have no write privilege on any table (§7.1). So a direct call to `allocate_locked` would still fail with "permission denied". These are two independent layers.
   **Definer allowlist** (the only `security definer` functions):
   - the public RPCs of §6;
   - `private.is_room_member`, `private.is_admin` and `private.shares_room_with`;
   - `private.handle_new_user` and `private.handle_user_deleted`.

   Every one of them has `set search_path = ''`.
3. **The catalog test (§9) enforces both.** It checks:
   - that the set of functions with `prosecdef = true` equals the allowlist exactly;
   - that each of those has `search_path=""` in `proconfig`;
   - that **no** function in `private` other than the three RLS helpers is executable by `anon`, `authenticated` or `service_role`.

   A function added later without its revoke fails the test.

**Design sketch (written into the migration that creates each object, §9):**

```sql
-- Migration 1: create the schema and lock it down before any function goes into it.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
-- Undo Supabase's per-schema default grant on new public functions.
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
-- Deliberately NOT done: a global "alter default privileges ... revoke execute on functions from public".
-- PostgreSQL's built-in PUBLIC grant can only be removed globally (an "in schema" default can't remove it),
-- and a global change would also hit functions created later by "create extension", which could break
-- extensions for client roles. PUBLIC is therefore revoked on each of our functions individually,
-- and the catalog test (below) fails if any function is missed.
-- Internal functions: no client role (3.3, M3). Each migration revokes the ones it creates:
-- migration 1:
revoke execute on function private.secure_random_int(integer), private.secure_shuffle(text[])
  from public, anon, authenticated, service_role;
-- migration 4:
revoke execute on function private.handle_new_user(), private.handle_user_deleted(),
  private.profiles_guard(), private.reject_update(), private.audit_reference_change()
  from public, anon, authenticated, service_role;
-- migration 5:
revoke execute on function private.room_members_guard(), private.room_number_picks_guard(),
  private.room_allocations_immutable(), private.room_settings_lock(), private.room_franchises_guard()
  from public, anon, authenticated, service_role;
-- migration 6:
revoke execute on function private.auction_rooms_status_guard()
  from public, anon, authenticated, service_role;
-- migration 8:
revoke execute on function private.allocate_locked(uuid), private.auto_assign_numbers_locked(uuid, timestamptz)
  from public, anon, authenticated, service_role;
-- RLS helpers (migrations 4 and 5): signed-in users only.
revoke execute on function private.is_room_member(uuid), private.shares_room_with(uuid) from public, anon;
grant  execute on function private.is_room_member(uuid), private.shares_room_with(uuid) to authenticated;
-- Each public RPC (migrations 4, 7, 8 and 9), for example:
revoke execute on function public.place_bid(bigint, integer) from public, anon;
grant  execute on function public.place_bid(bigint, integer) to authenticated;
-- Room tables (migrations 5 and 6), for example:
revoke all on table public.bids from anon, authenticated;
grant  select on table public.bids to authenticated;
```

**Privilege tests** (pgTAP, §9). They run with `set local role` and `request.jwt.claims` so that RLS is really applied:
- A member, as `authenticated`, reads their room's rows from every room table.
- A non-member reads 0 rows and gets no error.
- `anon` gets "permission denied" on every room table and every public RPC.
- `authenticated` gets "permission denied" calling **every** internal, auth-trigger and table-trigger function in the lists above (3.3, M3).
- A **catalog test** compares `has_function_privilege` and `has_table_privilege` for `anon`, `authenticated` and (for `private`) `service_role`, across every function and table in `public` and `private`, with the table above. It also checks the definer allowlist and `search_path` (M3). Any extra or missing privilege fails the test, so a later migration can't quietly widen access.

### 7.2 The `profiles` "shares a room" policy (revision 3.3, M2)

**The problem in revision 3.2:** the `profiles` policy said "own row, or a profile that shares a room with you", but no helper was defined for the second half. Written inline, it would be something like `exists (select … from room_members a join room_members b …)`, and that goes wrong in two ways:
- The inline query runs as the caller, so `room_members`' own policy (`is_room_member` per row) would be evaluated inside the `profiles` policy for every profile checked. That is slow and hard to reason about.
- Any version that also reads `profiles` inside the `profiles` policy (needed for the deleted-account check, M4) would hit "infinite recursion detected in policy for relation profiles".

**The correction: one dedicated security-definer helper.**

```sql
-- Migration 5 (it needs room_members, which doesn't exist in migration 4). Design sketch.
create function private.shares_room_with(p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.room_members me
    join public.profiles     mp   on mp.id = me.user_id and mp.deleted_at is null   -- caller not deleted
    join public.room_members them on them.room_id = me.room_id
    where me.user_id   = auth.uid()
      and them.user_id = p_user_id
  )
$$;
revoke execute on function private.shares_room_with(uuid) from public, anon;
grant  execute on function private.shares_room_with(uuid) to authenticated;

-- The own-row policy is created in migration 4 with the table; this one in migration 5.
create policy profiles_select_own on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy profiles_select_room_mates on public.profiles
  for select to authenticated using (private.shares_room_with(id));
```

**Why it can't recurse:**
- The helper runs as its owner, `postgres`, which owns `room_members` and `profiles`. Neither table has `force row level security` (§7.1).
- So the helper's reads aren't filtered by any policy, and the `profiles` policy is never re-entered.
- The helper takes no table input other than a uuid and returns only a boolean.

**What it allows:**
- A member sees the profiles of everyone they share **any** room with, in any status, including `completed` and `cancelled` rooms, so history keeps its names.
- That includes tombstones (null name).
- Nobody sees a profile they share no room with.
- A deleted account's leftover token sees none, because the caller's own `deleted_at` must be null.

**Performance:**
- `me` is found by the new index on `room_members (user_id, room_id)` (§4.3).
- `them` is found by the PK `(room_id, user_id)`.
- `(select auth.uid())` in the own-row policy is evaluated once per query, not per row.

---

## 8. Realtime

- **The publication `supabase_realtime` contains only `auction_events`** (revision 3.3, M6). Revision 3.2 also published `room_number_picks`, `room_allocations`, `room_lots`, `room_franchises` and `room_members`; those are removed.
- **Selection progress:** every pick produces a `number_selected` event (or `number_auto_assigned` after the deadline, M7), so every screen locks that number at once. The screen shows "7 of 10 selected" by re-reading `room_number_picks` through RLS on each event, and counts down to `selection_deadline_at`.

### 8.1 What `DELETE` events reveal, and the chosen strategy (revision 3.3, M6)

**How Supabase Postgres Changes treats deletes:** this is taken from Supabase's Realtime documentation and **must be re-checked against the current docs and the local stack before migration 10** (§11.1).
- RLS is applied to `INSERT` and `UPDATE` events per subscriber.
- **RLS is not applied to `DELETE` events.** The row no longer exists, so there's nothing to check the policy against.
- **`DELETE` events can't be filtered** (a `room_id=eq.…` filter doesn't apply to them).
- With RLS enabled, a `DELETE` event's old record contains **only the primary-key columns**.
- So **every subscriber to a table receives every `DELETE` on that table, from every room**, carrying that row's primary key.

**What revision 3.2's publication would have leaked:**

| Table | Primary key sent with every DELETE | When rows are deleted | What an outsider learns |
|---|---|---|---|
| `room_members` | `(room_id, user_id)` | every `leave_room` in `lobby`; account deletion in `lobby`; whole-room delete | **other rooms' ids and their participants' user ids**, live, as people leave |
| `room_number_picks` | `(room_id, user_id)` | whole-room delete | room ids and the user ids in them |
| `room_franchises` | `(room_id, franchise_code)` | whole-room delete | room ids |
| `room_allocations`, `room_settings` | `room_id` | whole-room delete | room ids |
| `room_lots` | `id` | whole-room delete | that lots were deleted |

Room ids are what `place_bid` and the other RPCs take as input, and user ids are what `shares_room_with` answers about. Neither should reach outsiders.

**The strategy: publish only `auction_events`, and treat it as an insert-only feed.**
- **Why `auction_events` is safe to publish:**
  - It is never updated (append-only trigger) and never deleted by any RPC; no client has a `DELETE` grant.
  - Its rows disappear only when an admin, or a future retention job (#13), deletes a whole room.
  - Its primary key is the single column `id` (`bigint`).
- **What a subscriber can learn from an `auction_events` `DELETE` event:**
  - that event rows with those ids were deleted at that moment, which means *some* room was deleted;
  - roughly how many events that room had.
- **What it can't learn:** the room id, user ids, names, franchises, amounts, payloads, or the join code.
- **A smaller, accepted leak, also on `INSERT`:** `id` is one sequence shared by all rooms. A member watching the ids of their own room's events can estimate how busy the *whole* project is from the gaps between them. That reveals activity volume only, never content, and is accepted. If it ever matters, clients can be given `seq` (per room) only, by publishing a column list without `id`, which must be verified on Supabase first.
- **Client rules:**
  - Subscribe to `auction_events` with `room_id=eq.<id>`.
  - **Ignore every `DELETE` and `UPDATE` event.** `UPDATE` never happens; `DELETE` carries no room.
  - Apply `INSERT` events in `seq` order.
  - For anything the payload doesn't carry, re-read the affected table with a normal select, which RLS filters: members after `member_joined`/`member_left`, picks after `number_selected`/`number_auto_assigned`, lots and franchises after `lot_sold`, and so on.
- **Replica identity** stays at the default (primary key). `replica identity full` is **not** set on any table, so nothing beyond the key could ever be included.
- **Whole-room deletes** (admin or retention job) should run when no game is in progress, because every live subscriber receives one `DELETE` per deleted event row.
- **Alternative considered, not adopted yet:** Supabase *Broadcast from Database* with private channels and Realtime Authorization policies. It sends only the messages we choose, so deletes would never be broadcast. Its availability and limits on the Free plan, and its authorization model, must be verified first (§11.1). It's the upgrade path if the `postgres_changes` behaviour above turns out different from the docs.

### 8.2 Animation, ordering and countdowns
- **Same shuffle animation everywhere:** the `franchises_allocated` event carries the final mapping, `animation_seed` and `allocated_at`. Each client plays a fixed-length shuffle animation, driven by `animation_seed` so the sequence looks identical on every screen and always **ends on the stored mapping**. A client that arrives or refreshes after `allocated_at + animation length` shows the result directly, with an optional "replay" button. The animation is presentation only: the result always comes from `room_allocations` / `room_franchises`.
- Clients subscribe with the filter `room_id=eq.<id>`. They apply events in `seq` order. After reconnecting, a client re-reads `auction_events where seq > last_seen_seq` and the current room state.
- The countdown displays `ends_at - (local clock + offset from server_time())`. The selection countdown uses `selection_deadline_at` the same way (M7). A countdown is display only: the server decides with `v_now`.

---

## 9. Migration plan

Migrations are SQL files in `supabase/migrations/`, named by the Supabase CLI (`supabase migration new <name>` creates `<timestamp>_<name>.sql`). Each one is **written and tested locally first** with `supabase start` (needs Docker Desktop) and `supabase db reset`. They're applied to the Mumbai project only after review, with `supabase db push`.

**Dependency rule (revision 3.1, audit C2).** A migration may reference only objects created by **itself or an earlier migration**, and that includes references inside function bodies.

**What went wrong in revision 3:** the room functions (old migrations 6 and 6b) write `auction_events` rows, but `auction_events` was created later, in old migration 7. PostgreSQL checks `language sql` function bodies when the function is created, so that order would fail. It checks `plpgsql` bodies only when they first run, so that order would pass `supabase db reset` and then fail on the first `join_room`.

**The fix:**
- **All tables now come before all room and auction functions.**
- Every number in "Depends on" is lower than the migration's own number.
- The tests call every function at least once after a `supabase db reset` from an empty database, so a missed reference inside a `plpgsql` body is caught locally.
- Inside each migration, objects are created in this order: tables and constraints → helper functions → RLS policies → triggers → privileges (§7.1).

| # | Migration | Contents | Depends on |
|---|---|---|---|
| 1 | `extensions_and_helpers` | `private` schema and its privileges; revoke Supabase's default function grant in `public` (§7.1). **`pgcrypto` is required but not created or owned by this migration** (3.2, H5). Supabase enables it in the `extensions` schema on every project and on the local stack. The migration only checks for it (`if not exists (select 1 from pg_extension where extname = 'pgcrypto') then raise exception …`) and stops with a clear message if it's missing. `bid_increment_lakh` and `next_bid_lakh` (granted to `authenticated`). `private.secure_random_int` and `private.secure_shuffle` (no client grant). | — |
| 2 | `reference_schema` | `data_sources`, `franchises`, `auction_players`, `retained_players`, `franchise_purse_snapshots`, `data_discrepancies`. RLS on, read-only policies, `SELECT` only (§7.1). | 1 |
| 3 | `reference_seed_2027` | **Generated** by a new script from `data-source/*.json`: the 282 players unchanged, 184 retentions, 10 franchises, snapshots (MI active 3,025 and inactive 3,260), the discrepancy and the sources. Ends with an assertion block (below). | 2 |
| 4 | `profiles_admin_audit` | `profiles` (nullable `display_name`, `deleted_at`, **no FK to `auth.users`**, 3.3 M4), `profiles_guard`, own-row select policy. `private.handle_new_user()` + trigger `on_auth_user_created`. **`private.handle_user_deleted()` (minimal body: admin row + tombstone) + trigger `on_auth_user_deleted`** (M4). Backfill of existing users. `set_display_name` (§4.2). `admin_users` (FK `restrict`), `private.is_admin()` (granted to `authenticated`), `audit_log` (actor FK `restrict`, `audit_log_append_only`) + `private.reject_update()` + audit triggers on the reference tables, admin RPCs for corrections. Revokes for every internal function created here (§7.1, M3). | 1, 2 |
| 5 | `rooms_schema` | `auction_rooms` (status includes `selecting`; `selection_deadline_at`, M7; deferrable host FK), `room_members` (seats 1–10; index `(user_id, room_id)`, M2), `room_settings` (defaults 30/10/120, M5), **`room_number_picks`** (`is_auto_assigned`, deadline backstop), **`room_allocations`** (`triggered_by` FK `restrict`, N1), `room_franchises` (composite FKs, including to picks and allocation). `private.is_room_member()` (with the deleted-profile check) and **`private.shares_room_with()`** + the **`profiles_select_room_mates`** policy on `profiles` (M2; here because it needs `room_members`), both granted to `authenticated`. The §4.6 triggers that use only these tables: `room_members_guard`, `room_number_picks_guard`, `room_allocations_immutable`, `room_settings_lock`, `room_franchises_guard`. RLS and privileges. | 1, 2, 4 |
| 6 | `auction_schema` | `room_lots`, `bids` (increment check uses `bid_increment_lakh`), `auction_events` (`number_auto_assigned` type; `actor_id` FK `restrict`, N1), append-only triggers, **`auction_rooms_status_guard`** (it reads `room_lots`, and calls `private.is_admin()` for the H4 cancel rule, §4.6; checks settings and deadline for `lobby → selecting`). RLS and privileges. | 1, 2, **4**, 5 |
| 7 | `room_functions` | `create_room`, `join_room`, `leave_room`, `transfer_host`, `update_room_settings`, `cancel_room` (lobby/selecting only), **`admin_cancel_room`** (3.2, H4), `server_time` (they read `profiles`, call `private.is_admin()` and write `auction_events`). **`create or replace private.handle_user_deleted()`** with the room handling of §4.2 (M4); same signature, the trigger is unchanged. All with the §6.0 membership-before-lock pattern and `lock_timeout` (M1). | 4, 5, 6 |
| 8 | `franchise_selection_functions` | `start_franchise_selection` (sets the deadline), `select_number` (deadline check), **`complete_selection`** (M7), `private.allocate_locked` and **`private.auto_assign_numbers_locked`** (both invoker, no client grant), `allocate_franchises` (§6.3). They use `secure_shuffle` and `secure_random_int`, copy from `franchise_purse_snapshots`, write room tables and `auction_events`. | 1, 2, 5, 6 |
| 9 | `auction_functions` | `start_room` (requires `assigned`), `open_next_lot`, `place_bid`, `finalize_lot`, `pause_room`, `resume_room` (all with the §6.0 pattern, M1) | 1, 2, 5, 6 |
| 10 | `realtime` | **Only `auction_events`** added to `supabase_realtime` (M6, §8.1). Optional `pg_cron` safety net that calls `finalize_lot`, **only if** §11.1 confirms `pg_cron` is available on this project (§12 #7); nothing depends on it. | 5, 6, 9 |

Revision 3's `6b` is now migration 8, and its `auction_schema` moved from 7 to 6. No migration files exist yet, so renumbering costs nothing.

**Seed assertions (end of migration 3):** the migration fails, and nothing is applied, unless all of these hold:
- 282 auction players, with serials 1–282 and IDs unique
- 184 retained players: 55 overseas, 14 traded
- retained salaries total 98,855 lakh, and retention deductions 1,350 lakh
- ten active snapshots, with MI's active purse at 3,025 lakh
- the active purses total 29,560 lakh, and the documented discrepancy explains the 235-lakh difference from the announcement's 29,795
- no `retained_players.id` equals any `auction_players.id`

These are the same checks `npm run validate` runs today.

**Database tests** (`supabase/tests/*.sql`, pgTAP, run with `supabase test db`):
- 11th join rejected
- join after `lobby` rejected
- `start_franchise_selection` with 9 members, or by a non-host, rejected
- a second host impossible
- the host can't leave
- someone who isn't a member can't control a franchise
- cross-room bid rejected at FK level
- every increment example in §5.2
- stale expected amount rejected
- bidding against yourself rejected
- overspend rejected
- full squad / full overseas slots rejected
- double sale impossible
- `finalize_lot` idempotent and rejected before `ends_at`
- a non-member reads 0 rows from every room table
- direct `insert into bids` by a user denied
- two concurrent `place_bid` calls at the same price produce exactly one bid (tested with two connections)

**Revision 3.1 tests (C1–C3):**

| Area | Test |
|---|---|
| Sign-up (C1) | Inserting an `auth.users` row as `supabase_auth_admin` succeeds and creates exactly one `profiles` row with `display_name` null. Inserting it again (conflict) doesn't fail. |
| Onboarding (C1) | `set_display_name` stores a trimmed name. It rejects `''`, `' a '`, 41 characters and control characters with `DISPLAY_NAME_INVALID`. It creates a missing profile. A user can't change someone else's name, because the function has no user argument. |
| Room gate (C1) | `create_room` and `join_room` with a null name → `PROFILE_INCOMPLETE`, and nothing is inserted |
| Order (C2) | `supabase db reset` from empty applies migrations 1–10. Then every function is called at least once, so any missing reference in a `plpgsql` body fails here. |
| Privileges (C3) | Every test listed in §7.1, including the catalog test |

**Revision 3.2 tests (H1–H6):**

| Area | Test |
|---|---|
| Whole-room delete (H1) | For a room in **each** status (`lobby`, `selecting`, `assigned`, `live` with bids, `paused`, `completed`, `cancelled`), `delete from auction_rooms` as table owner succeeds. Afterwards, every room table has 0 rows for that room, and other rooms are untouched. |
| Protection kept (H1) | `leave_room`, and a direct `delete from room_members` as table owner, are both still rejected with `MEMBERSHIP_FROZEN` in every status after `lobby`. As `authenticated`, `delete` on `auction_rooms` and `room_members` → permission denied. |
| Permutation shape (H2) | Inserting into `room_allocations`: a valid permutation → accepted. Rejected by `room_allocations_is_permutation`: a 2×5 array of the 10 codes; `'[0:9]={…}'` (lower bound 0); 11 elements; 9 elements; a repeated code; a NULL element; `'{}'`. |
| Deadline after lock wait (H3) | Two-connection script (§9, below). Connection A holds the room lock past `ends_at`. Connection B calls `place_bid` *before* `ends_at` and waits. When A releases, B gets `LOT_CLOSED` and no bid row exists. |
| Extension and finalize (H3) | A bid accepted at `v_now` sets `ends_at = max(old, v_now + extension)`, and `bids.created_at = v_now`. `finalize_lot` called at `ends_at − 1 s` → `LOT_NOT_EXPIRED`; at or after `ends_at` → closes, with `closed_at = v_now`. A bid and a finalize racing at the deadline: exactly one wins, never both. Pause/resume keeps the remaining time to within 50 ms. |
| No `now()` deadlines (H3) | A catalog check: the source of every function in `public` and `private` (`pg_get_functiondef`) never compares or assigns a deadline (`ends_at`, `opened_at`, `closed_at`) using `now()`, `current_timestamp` or `transaction_timestamp()`. |
| Cancel rules (H4) | The host's `cancel_room` succeeds in `lobby` and `selecting`, and raises `CANCEL_NOT_ALLOWED` in `assigned`, `live` and `paused`. A direct status update to `cancelled` from those statuses (as table owner, with a non-admin JWT) → rejected by the status guard. `admin_cancel_room` → `NOT_ADMIN` for a non-admin, and succeeds for an admin. After any cancel: `room_allocations`, `room_franchises`, picks, bids and events are unchanged, members can still read them, and one `room_cancelled` event with the reason exists. A missing or 2-character reason is rejected. |
| Rollback (H5) | Local round trip (§10): up 1–10 → down 10 → 1 → `pgcrypto` is still installed in `extensions` → up again → all tests pass. Running down 4 alone (after 10–5) leaves `auth.users` with no trigger that calls a missing function: a sign-up inserted afterwards succeeds. Every down script runs inside one transaction. |
| Random-function inputs (H6) | `secure_random_int(0)`, `(-1)`, `(257)` and `(NULL)` raise SQLSTATE `22023`, not "division by zero" and not NULL. `(1)` always returns 1. `(256)` returns a value in 1..256. `secure_shuffle(NULL)`, a 2-D array, and `'[0:2]={a,b,c}'` raise `22023`. `'{}'` and a 1-element array come back unchanged. As `authenticated` and `anon`, calling either function → permission denied. |

**Revision 3.3 tests (M1–M8, N1).** These are actual test cases, each with its setup and expected result. pgTAP tests are marked *(pgTAP)* and run with `set local role` plus `request.jwt.claims`, so RLS and privileges are really applied. Cases that need real simultaneity are marked *(2-conn)* and run in the Node script described below. Realtime cases are marked *(RT)* and run against the local stack (`supabase start`), never the live project.

*Shared fixture:*
- rooms **A** and **B**, each with 10 members with display names, both taken to `live` with one live lot and some bids;
- room **L** in `lobby` with 3 members;
- room **S** in `selecting` with 6 picks;
- users: `a1` (host of A), `a2`, `b1` (host of B), `x` (in no room), one admin `adm`, and `anon`.

| ID | Area | Test | Expected |
|---|---|---|---|
| **M1-1** | Lock before membership | *(2-conn)* Conn 1 (`a1`) opens a transaction and holds A's room lock. Conn 2 (`b1`, not in A) calls `place_bid` on A's live lot, `finalize_lot` on it, and `pause_room`, `start_franchise_selection`, `complete_selection` and `cancel_room` with A's id. | Every call in conn 2 returns `LOT_NOT_FOUND`/`ROOM_NOT_FOUND` **within 100 ms**, while conn 1 still holds the lock. During those calls, `pg_locks` shows **no** lock request from conn 2's backend on A's row. |
| **M1-2** | Recheck after the lock | *(2-conn)* In room L, member `l2` has two tabs. Conn 1 (`l2`) calls `leave_room(L)` inside an open transaction that holds L's lock. Conn 2 (`l2`) calls `leave_room(L)` too: it passes the pre-lock check (the leave isn't committed yet) and waits. Then conn 1 commits. Repeat with the account deletion of `l2` in place of conn 1. | Conn 2 fails the **recheck** with `ROOM_NOT_FOUND`, changes nothing, and logs no second `member_left`. |
| **M1-3** | Probing ids | *(pgTAP)* As `x`, call `place_bid` for every lot id from 1 to max+10, and `finalize_lot` likewise. | Every call → `LOT_NOT_FOUND`, the same message for existing and non-existing ids. No row and no `last_event_seq` changes anywhere. |
| **M1-4** | `join_room` lock scope | *(2-conn)* Conn 1 holds A's lock (A is `live`). Conn 2 (`x`) calls `join_room` with A's correct join code, then with a wrong code. | Both return at once: `ROOM_NOT_JOINABLE` and `ROOM_NOT_FOUND`, with no lock requested. A lobby room with a held lock → conn 2 waits, then joins (or gets `ROOM_BUSY` after 5 s). |
| **M1-5** | `admin_cancel_room` | *(2-conn)* Conn 1 holds A's lock; conn 2 (`a2`, non-admin) calls `admin_cancel_room(A)`. | `NOT_ADMIN` immediately, with no lock requested. |
| **M2-1** | Profiles visibility | *(pgTAP)* As `a2`: `select * from profiles`. | Exactly the 10 profiles of room A (own included). None from B or L. |
| **M2-2** | History keeps names | *(pgTAP)* Room A is `completed`, then `cancelled` by an admin; `a2` selects again. | Still the same 10 profiles. |
| **M2-3** | Isolated users | *(pgTAP)* As `x`: select `profiles`. As `anon`: select `profiles`. | `x` sees only their own row. `anon` gets permission denied. |
| **M2-4** | No recursion | *(pgTAP)* As `a2`, a query joining `profiles`, `room_members` and `bids` across all of A. | No "infinite recursion" error. `explain` shows the `room_members (user_id, room_id)` index used inside the helper. |
| **M2-5** | Helper grant | *(pgTAP)* `anon` calls `private.shares_room_with(uuid)`; `authenticated` (`x`) calls it with `a1`'s id. | `anon` → permission denied. `x` → `false`. |
| **M3-1** | Internal functions denied | *(pgTAP)* As `anon`, `authenticated` and `service_role`, call each function in the §7.1 internal, auth-trigger and table-trigger lists directly. | Permission denied for every function and every role. |
| **M3-2** | Definer allowlist | *(pgTAP, catalog)* `select proname from pg_proc join pg_namespace … where nspname in ('public','private') and prosecdef`. | Exactly equals the allowlist in §7.1. Each has `proconfig` containing `search_path=""`. |
| **M3-3** | No stray `EXECUTE` | *(pgTAP, catalog)* For every function in `private`, `has_function_privilege` for `anon`, `authenticated` and `service_role`. | `true` only for `authenticated` on the three RLS helpers; `false` everywhere else. |
| **M3-4** | Invoker as a second layer | *(pgTAP)* As table owner, temporarily `grant execute on private.allocate_locked to authenticated` inside a rolled-back transaction; call it as `a1`. | Fails with permission denied on `room_allocations`, so the invoker rule holds even with a wrong grant. The transaction is rolled back. |
| **M4-1** | Deleting a user with no rooms | *(pgTAP)* As `supabase_auth_admin`, `delete from auth.users where id = x`. | It succeeds. `profiles` row `x` still exists with `display_name` null and `deleted_at` set. |
| **M4-2** | Deletion in every room status | *(pgTAP)* Delete the Auth user of a member in each case below. | Each case behaves as shown in the list after this table. |
| **M4-3** | History is byte-identical | *(pgTAP)* Before M4-2, hash every existing row of `bids`, `auction_events`, `room_allocations`, `room_number_picks` and `room_franchises` (`md5(row_to_json(t)::text)`); hash again after. | All old hashes are unchanged; only new event rows were added. Proves no update reached append-only or immutable tables. |
| **M4-4** | Stale token | *(pgTAP)* After deleting `a2`, keep `a2`'s JWT claims, then: select from every room table; call every RPC; call `set_display_name`. | 0 rows from every room table; `ACCOUNT_DELETED` from every RPC; `ACCOUNT_DELETED` from `set_display_name`. |
| **M4-5** | Admin removed | *(pgTAP)* Delete `adm`. | The `admin_users` row is gone; `private.is_admin()` is false under `adm`'s claims. |
| **M4-6** | All or nothing | *(pgTAP)* Force the handler to fail (a test-only trigger on `auction_events` that raises), then delete `a1`. | The delete fails, `auth.users` row `a1` still exists, the profile is unchanged, and no event was added. |
| **M4-7** | Profiles can't be deleted | *(pgTAP)* As table owner: `delete from profiles where id = a2`; `update profiles set deleted_at = null` on a tombstone; set a name on a tombstone. | All rejected by `profiles_guard`. |
| **M4-8** | Room delete still works | *(pgTAP)* After M4-2, delete room A as owner (the H1 path). | It succeeds, the tombstone profiles remain, and other rooms are untouched. |
| **M4-9** | Profile/auth invariant | *(pgTAP)* After every deletion test. | Every `auth.users` id has a profile, and every profile with `deleted_at is null` has an `auth.users` row. |
| **M4-10** | Deletion during bidding | *(2-conn, ×50)* Conn 1: `a2` calls `place_bid` in A. Conn 2: delete `a2` from Auth. | No deadlock. Either the bid is stored and then the account is a tombstone, or the bid fails with `ACCOUNT_DELETED`/`ROOM_NOT_FOUND`. Never an error from a referential action. |
| **M4-11** | Multi-room deletion and lock order | *(2-conn, ×50)* `a1` is a member of A, L and S. Conn 1 deletes `a1`; conn 2 runs RPCs in A, L and S at the same time. | No deadlock (`40P01` never occurs), and every case ends in the M4-2 state. |
| **N1-1** | No `set null` or `cascade` into profiles | *(pgTAP, catalog)* `select conrelid::regclass, confdeltype from pg_constraint where confrelid = 'public.profiles'::regclass`. | Every row has `confdeltype = 'r'` (restrict): `room_members`, `room_allocations`, `auction_events`, `audit_log`, `admin_users`. No FK exists from `profiles` to `auth.users`. |
| **N1-2** | Append-only unchanged | *(pgTAP)* As owner: `update` one row each of `bids`, `auction_events`, `room_allocations` and `audit_log`. | All four rejected by their triggers, exactly as before 3.3. |
| **M5-1** | Defaults | *(pgTAP)* `create_room` as `x` (with a name). | `room_settings` = `(30, 10, 120)`. The catalog's column defaults are the same three numbers. |
| **M5-2** | Bounds | *(pgTAP)* `update_room_settings` with a timer of 4/121, an extension of −1/61, an extension above the timer, and selection 29/601. | Each rejected by a check. 30/10/120 and 120/60/600 accepted. |
| **M5-3** | Used values | *(pgTAP)* Open a lot; place a bid 25 s after opening. | `ends_at = opened_at + 30 s`; after the bid, `ends_at = v_now + 10 s` (`greatest` rule). |
| **M5-4** | Settings required | *(pgTAP)* As owner, delete a lobby room's settings row, then `start_franchise_selection`. | Rejected by the status guard. |
| **M6-1** | Publication contents | *(pgTAP, catalog)* `select * from pg_publication_tables where pubname = 'supabase_realtime'`. | Exactly one row: `public.auction_events`. Replica identity of every room table is `d` (default). |
| **M6-2** | Insert isolation | *(RT)* Client `b2` subscribes to `auction_events` with filter `room_id=eq.<A>`, and also without a filter. Bids happen in A. | `b2` receives **no** `INSERT` events from A in either case. `a2` receives all of A's events in `seq` order. |
| **M6-3** | What a DELETE carries | *(RT)* `b2` subscribed; an admin deletes room A. | `b2` receives `DELETE` events whose old record contains **only `id`**: no `room_id`, no payload. The test records the exact shape, so a change in Supabase behaviour is noticed. |
| **M6-4** | Removed tables | *(RT)* `b2` subscribes to `room_members`; someone leaves lobby room L. | No event is delivered (the table isn't published). |
| **M7-1** | Deadline set | *(pgTAP)* `start_franchise_selection` at server time T. | `selection_deadline_at = T + 120 s` (or the room's setting). A `selection_started` event carries it. |
| **M7-2** | Pick before the deadline | *(pgTAP)* `select_number` at deadline − 1 s (time moved by setting the deadline in the past/future as owner). | Stored; `is_auto_assigned = false`; `selected_at < deadline`. |
| **M7-3** | Pick after the deadline | *(pgTAP)* Room S (6 picks); the deadline passes; a participant without a pick calls `select_number(…, 7)`. | No error raised; outcome `deadline_passed`. 10 picks exist, 4 of them `is_auto_assigned = true` with `selected_at >= deadline`. 4 `number_auto_assigned` events (actor null). One allocation. Status `assigned`. The caller's number is whatever was assigned, not necessarily 7. |
| **M7-4** | `complete_selection` | *(pgTAP)* Before the deadline → `SELECTION_DEADLINE_NOT_REACHED`. After → allocation. Call it 5 more times. | The allocation is identical every time; no new picks or events after the first. |
| **M7-5** | Guard backstop | *(pgTAP)* As owner, insert a manual pick with `selected_at` after the deadline, an auto pick before it, and a pick with `selected_at` an hour in the past. | All three rejected by `room_number_picks_guard`. |
| **M7-6** | Deadline race | *(2-conn, ×50)* At the deadline instant, conn 1 calls `select_number`, conn 2 `complete_selection`. | Always exactly 10 picks and 1 allocation. Every manual pick has `selected_at < deadline`; every auto pick `>=`. |
| **M7-7** | Randomness of auto-assign | *(pgTAP, non-blocking)* 2,000 runs with 2 missing members and 2 free numbers. | Each member gets each number about 1,000 times, within a wide tolerance. |
| **M7-8** | Browser can't decide | *(pgTAP)* `complete_selection` called before the deadline with any client-side claim. | `SELECTION_DEADLINE_NOT_REACHED`: the function takes no time argument. |
| **ISO-1** | Room isolation, every RPC | *(pgTAP)* As `a2`, call every room RPC with B's room id or B's lot ids. | `ROOM_NOT_FOUND`/`LOT_NOT_FOUND` every time. B's rows and `last_event_seq` unchanged. |
| **ISO-2** | Room isolation, RLS matrix | *(pgTAP)* For each of the 9 room tables plus `profiles`, `admin_users` and `audit_log`, select as `anon`, `x`, `a2`, `b2`, a deleted user's token, and `adm`. | `anon`: permission denied on room tables. `x`: 0 room rows. `a2`: only A's rows. `b2`: only B's. Deleted: 0. `adm`: `audit_log` readable, but room rows only for rooms `adm` is in. |
| **ISO-3** | Cross-room FKs | *(pgTAP)* As owner, insert a bid in A for a lot of B, an event in A naming B's franchise, and a sale of A's lot to B's franchise. | All rejected by the composite FKs. |
| **CON-1** | Last seat | *(2-conn, ×50)* Room with 9 members; two outsiders `join_room` at once. | Exactly one joins; the other gets `ROOM_FULL`. Never 11 members. |
| **CON-2** | Join vs start | *(2-conn, ×50)* 9 members plus one joining, while the host calls `start_franchise_selection`. | Either 10 members and `selecting`, or 9 members and `NOT_ENOUGH_MEMBERS`/`ROOM_NOT_JOINABLE`. Never a join after `selecting`. |
| **CON-3** | Bid vs bid, bid vs finalize | Existing tests (§9 above and the H3 table). They are kept in the same script. | — |

**Expected results of M4-2, case by case (deleting the Auth user of the member named):**
- **Lobby non-host:** the member row is gone and a `member_left` event exists.
- **Lobby host, others present:** the host moves to the lowest seat, `host_transferred` and `member_left` are logged, and the room is still `lobby`.
- **Lobby host alone:** the room is `cancelled`, with a `room_cancelled` event.
- **Selecting, without a pick:** the member row stays; at the deadline the server assigns the number (M7).
- **Assigned, live with winning bids, or paused:** the member row, franchise and bids are unchanged. If the user was the host, the host role transfers.
- **Completed or cancelled:** no room change.

**Lucky Number Selection tests:**

| Area | Test |
|---|---|
| Duplicate selections | The same participant picks twice → `ALREADY_SELECTED`, still one row. A second participant picks a taken number → `NUMBER_TAKEN` with the free numbers listed. Direct duplicate inserts (as table owner) violate the PK or unique constraint. |
| Simultaneous selection | Two connections pick the same number at the same instant, repeated 50 times → every time exactly one row exists, and the other call gets `NUMBER_TAKEN`. Also: the 9th and 10th picks race → exactly one allocation. |
| Wrong phase / wrong caller | Picking in `lobby` → `SELECTION_NOT_OPEN`; in `assigned`/`live`/`cancelled` → `SELECTION_CLOSED`; a non-member → `ROOM_NOT_FOUND`, without taking the lock (3.3, M1); numbers 0 and 11 → `NUMBER_OUT_OF_RANGE`. Joining or leaving during `selecting` is rejected. |
| Incomplete selection | With 9 picks: `allocate_franchises` → `SELECTION_INCOMPLETE`, no `room_allocations` or `room_franchises` rows, status still `selecting`, `start_room` rejected |
| Completion | The 10th pick yields, in one transaction: 1 allocation, 10 `room_franchises` with 10 distinct franchises, each owned by the person who picked its number, each equal to `franchise_order[n]`, status `assigned`, MI purse 3,025. A forced failure during allocation also rolls back the 10th pick. |
| Duplicate franchise assignment | Inserting a second row for the same franchise → PK violation. An allocation whose `franchise_order` repeats a franchise → check violation. A `room_franchises` row that doesn't match `franchise_order[n]` → trigger rejects it. A row for a number nobody picked → FK violation. |
| Modifying a completed allocation | As a signed-in user (host included): `update`/`delete` on `room_allocations`, `room_number_picks` and `room_franchises` → denied. As table owner: `update` of `franchise_order`, `selection_number`, `franchise_code` or `controlled_by` → trigger rejects. Calling `allocate_franchises` again returns the identical mapping. |
| Randomness | `secure_random_int(n)` always returns a value in 1..n. `secure_shuffle` always returns a permutation of its input. A separate, non-blocking distribution check runs 10,000 shuffles and confirms each franchise appears at each position about 1,000 times, within a wide tolerance, so it doesn't fail randomly. |

**How simultaneous tests are run:** pgTAP tests run in a single database session, so they can't create true simultaneity. The concurrency cases go in a small separate script (Node with the `pg` package, which would be a new dev dependency) that opens two connections to the **local** Supabase database. Each connection acts as a different test user, and both call the function at the same moment. The same script runs the H3 lock-wait test: one connection holds the room lock with `select … for update` in an open transaction until after the deadline. Since 3.3 it also runs every *(2-conn)* case above (M1-1, M1-2, M1-4, M1-5, M4-10, M4-11, M7-6, CON-1, CON-2). For M1 it reads `pg_locks` from a third, owner connection to prove the non-member never requested the lock. Each repeated case (×50) reports any deadlock (`40P01`) or unexpected error as a failure. The Realtime *(RT)* cases use `@supabase/supabase-js` against the local stack's Realtime server, with two signed-in test users. It never runs against the live project.

**Frontend (separate later phase, after the database passes):**
- the Supabase client (public URL and anon key from Netlify environment variables)
- OTP login screen, followed by the "Choose your display name" onboarding screen when `display_name` is null (§4.2)
- lobby, franchise and auction-room pages

The existing pages stay as they are.

---

## 10. Rollback plan

The Supabase CLI applies migrations **forward only**; it has no built-in "down". The plan:

1. **Every migration has a paired undo script** in `supabase/rollback/<same name>_down.sql`. It lives outside `migrations/` so the CLI never runs it by accident. It undoes everything in reverse order: removes the tables from the publication; drops the cron jobs, functions, triggers, policies and tables; then drops the helpers.

   **Rollback order (revision 3.1, C2):** down scripts run strictly **from 10 back to 1**. Down script *N* runs only after the down scripts of every later migration. This is the exact reverse of the dependency table in §9, so nothing is dropped while a later object still uses it. Down scripts **never** use `drop … cascade`: cascade could silently remove an object owned by a later migration and hide an ordering mistake.

   | Down | Removes, in this order |
   |---|---|
   | 10 | `pg_cron` job (if created); `auction_events` from the `supabase_realtime` publication (the only table added, 3.3 M6) |
   | 9 | `pause_room`, `resume_room`, `finalize_lot`, `place_bid`, `open_next_lot`, `start_room` |
   | 8 | `complete_selection`, `allocate_franchises`, `select_number`, `start_franchise_selection`, `private.allocate_locked`, `private.auto_assign_numbers_locked` (3.3, M7) |
   | 7 | **First** `create or replace private.handle_user_deleted()` with the **migration-4 body** (admin row + tombstone only), so the `auth.users` trigger never calls a body that refers to room tables about to be dropped (3.3, M4). Then `server_time`, `admin_cancel_room`, `cancel_room`, `update_room_settings`, `transfer_host`, `leave_room`, `join_room`, `create_room`. |
   | 6 | `auction_rooms_status_guard` (trigger, then function); append-only triggers; policies; then the tables `bids`, `auction_events`, `room_lots` |
   | 5 | Room triggers and policies. Then the constraint `auction_rooms_host_is_member` (it links `auction_rooms` and `room_members` in a circle). Then the policy `profiles_select_room_mates` on `profiles` and `private.shares_room_with` (3.3, M2; they read `room_members`). Then the tables `room_franchises`, `room_allocations`, `room_number_picks`, `room_settings`, `room_members` (its indexes go with it), `auction_rooms`. Then `private.is_room_member`. |
   | 4 | Exact order (revised in 3.2, H5; extended in 3.3, M4):<br>**(1)** `drop trigger on_auth_user_created on auth.users` **and** `drop trigger on_auth_user_deleted on auth.users`. This must come first: if a function or `profiles` disappeared while a trigger still existed, every sign-up, or every account deletion, would fail.<br>**(2)** `drop function private.handle_new_user()` and `private.handle_user_deleted()`.<br>**(3)** `set_display_name` and the admin RPCs.<br>**(4)** The audit triggers on the reference tables, then `private.audit_reference_change()`.<br>**(5)** `audit_log` (its policy and `audit_log_append_only` go with it), then `private.is_admin()`. Nothing outside migration 4 still uses it by now, because down 6 and 7 removed the status guard and `admin_cancel_room`.<br>**(6)** `admin_users`, then `profiles` (with `profiles_guard`; `drop table` doesn't fire delete triggers), then `private.profiles_guard()` and `private.reject_update()`. Down 6 already removed the triggers on `bids`/`auction_events` that use it.<br>Before step 6, the script checks that no table from migrations 5–10 still references `profiles` (they were dropped by down 5–10), and stops if one does. |
   | 3 | The seed rows (child tables first) |
   | 2 | The reference tables (child tables first) |
   | 1 | Exact order (revised in 3.2, H5): **(1)** `private.secure_shuffle`, then `private.secure_random_int` (the shuffle calls it). **(2)** `next_bid_lakh`, then `bid_increment_lakh`. **(3)** Restore Supabase's default grant in `public` (`alter default privileges for role postgres in schema public grant execute on functions to anon, authenticated`). **(4)** `drop schema private` **without `cascade`**: it fails if anything is still inside, which reveals a missed down step. **The `pgcrypto` extension and the `extensions` schema are never dropped, altered or re-created.** Supabase manages them, other Supabase features rely on them, and migration 1 never created them (§9). |

   **Every down script runs as one transaction** (`begin; … commit;`). If any step fails, nothing in that script is applied. A sign-up that arrives during down 4 sees either the full migration-4 state or none of it, never a trigger without its function.
2. **Round-trip test locally before any push:** apply up → run tests → apply down → confirm the schema is back to the previous state (`supabase db diff` is empty) → apply up again → tests pass.
3. **Back up before each remote push:** run `supabase db dump -f backups/<date>_schema.sql` and `supabase db dump --data-only -f backups/<date>_data.sql`. You run these yourself, and the CLI asks for the database password in your terminal. Keep `backups/` out of git. Point-in-time recovery isn't part of the Free plan, so these dumps are the safety net.
4. **To roll back on the live project**, create a *new* migration containing the tested undo script and push it. **Never edit or delete a migration that has already been applied.** The project's migration history must match the files.
5. **What a rollback loses:**
   - Undoing migrations 5–10 deletes room data (rooms, bids, results). Do this only before real use, or after exporting results.
   - Undoing migration 4 deletes profiles, including tombstones of deleted accounts (harmless by then, because their room history went with down 5–10), so display names are lost. When it's re-applied, the backfill recreates a profile for every existing user, but with no name; each person goes through onboarding again.
   - Undoing 2–3 removes reference data. It's re-creatable exactly from `data-source/*.json`.
   - The app's bundled data files are never touched by any migration.
6. **Before going live**, the simplest recovery from any mistake is to roll back on the remote, fix the migration locally, and push again.

---

## 11. Supabase project settings (done in the dashboard, not SQL)
- **Auth → Email:**
  - Enable email OTP.
  - Edit the "Magic Link" template to show `{{ .Token }}` (the 6-digit code). The app calls `verifyOtp({ email, token, type: 'email' })`. That avoids redirect links, which work awkwardly with `/#/` routes.
  - Set the OTP expiry.
- **Auth → SMTP:** add a custom SMTP provider before inviting 10 people. The built-in sender has a very low hourly limit.
- **Auth → URL configuration:** add the Netlify site URL.
- **API:** keep the default exposed schemas (`public`), so the `private` schema isn't exposed.
- **Netlify environment variables:** only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. **Never** the `service_role` key or the database password. Add `.env*` to `.gitignore` before creating any local env file.
- **Free plan:** projects pause after about a week of inactivity, so open the dashboard before a game night. Check database size and Realtime connection limits on the dashboard's usage page.

### 11.1 Supabase behaviour this design depends on: must be verified (revision 3.3)

None of these has been tested. Nothing was run, and nothing connects to Supabase. Each must be confirmed **on the local stack** (`supabase start`) and against Supabase's current documentation **before the migration that depends on it is written**. If one turns out differently, the design must be revised, not worked around.

| # | Assumption | Used by | How to verify | If it's false |
|---|---|---|---|---|
| V1 | Deleting a user (dashboard, or Auth admin API **without** soft delete) runs a real `DELETE` on `auth.users` as `supabase_auth_admin`, and fires a user-defined `after delete` trigger on it | M4 (§4.2) | Local test M4-1 with the dashboard's local Studio and with the admin API | Use a soft-delete design instead: keep `auth.users`, and run the same tombstone function from an admin RPC |
| V2 | Supabase still allows `postgres` to create triggers on `auth.users` (it does for the insert trigger in C1) | C1, M4 | Migration 4 on the local stack | Same fallback as V1 |
| V3 | A deleted user's existing access token keeps working until it expires; the expiry is the project's JWT expiry setting | M4 point 7 | Test M4-4 against the local stack, and read the dashboard's Auth settings | Nothing to change: the database already refuses those tokens |
| V4 | Postgres Changes: RLS isn't applied to `DELETE`, deletes can't be filtered, and the old record holds only the primary key | M6 (§8.1) | Tests M6-2 and M6-3 on the local stack | If more is sent, move to Broadcast from Database with private channels (§8.1) before going live |
| V5 | The statement timeout Supabase sets for the `authenticated` role, which must be above the 5 s `lock_timeout` | M1 (§6) | `show statement_timeout` as `authenticated` locally and on the project | Lower `lock_timeout` to stay below it |
| V6 | Whether `pg_cron` can be enabled on this Free-plan project | §6.2, §12 #7 | Database → Extensions in the dashboard | Nothing breaks: browsers trigger `finalize_lot` and `complete_selection`, and correctness never depends on `pg_cron` |
| V7 | `pgcrypto` is installed in `extensions` (already a requirement, H5) | §6.3 | Migration 1's check | Migration 1 stops with a clear message |

---

## 12. Unresolved decisions

| # | Decision | Options | Proposed default |
|---|---|---|---|
| 1 | ~~How franchises are assigned~~ | **Decided (revision 3):** Lucky Number Selection + secure server-side shuffle (§6.3) | — |
| 2 | ~~**Bid timer length** and **extension per bid**~~ | **Decided (revision 3.3, M5):** 30-second timer, 10-second extension. These are the `room_settings` column defaults. The host may change them in `lobby` within 5–120 s and 0–60 s, with the extension never above the timer. | — |
| 3 | **No sale at base price** (§5.3): confirm the first valid bid is base + increment | confirm / allow first bid = base price | Confirm (matches your example) |
| 4 | **Lot order** | official serial 1–282; random within each set; host picks | official serial order |
| 5 | **Unsold players** | stay unsold; one re-auction round at the end | stay unsold (simplest) |
| 6 | **Next lot after a close** | automatic; host clicks "next" | automatic, after a short pause |
| 7 | **Who finalizes expired lots** | browsers only; plus a `pg_cron` safety net | browsers; add `pg_cron` only if §11.1 V6 confirms it's available. Correctness never depends on it (H3, M7). |
| 8 | **Host disconnects mid-auction** | auction continues; auto-pause; host transfer allowed during `live` | continues (bids and finalization don't need the host); transfer allowed |
| 9 | **A participant disconnects** | their franchise simply doesn't bid; no replacement | no replacement (seats are locked after `lobby`) |
| 10 | **Minimum-squad purse reserve** (keep money for remaining slots) | none; house rule | none: only the purse ≥ bid and slot rules (no official rule in our sources) |
| 11 | **Several active rooms per user** | allowed; one at a time; at most one room in `assigned`/`live`/`paused` (makes re-rolling by abandoning a room harder, H4) | allowed |
| 12 | ~~**Deleting an account** with auction history~~ | **Decided (revision 3.3, M4):** the Auth account is deleted. The profile stays as a nameless tombstone so the history is kept unchanged (§4.2). Deletion is done by an admin for now. | Still open: offer self-service deletion later (needs a server-side function holding the `service_role` key). Proposed: not for now. |
| 13 | **Finished-room retention** on the Free plan | keep forever; delete after N days | keep; revisit if storage grows |
| 14 | **SMTP provider** for OTP emails | your choice | — |
| 15 | ~~**A participant never picks a number**~~ | **Adopted in the design (revision 3.3, M7):** option (b). `selection_deadline_at` is enforced by the server; after it, the remaining numbers are assigned at random with secure randomness and logged as `number_auto_assigned` (§6.3). | Default 120 s (`room_settings.selection_seconds`, 30–600). Please confirm the 120 s default. |
| 16 | ~~**Cancelling after the shuffle**~~ | **Decided (revision 3.2, H4):** the host can cancel only in `lobby`/`selecting`. After allocation, only an admin can cancel (`admin_cancel_room`, with a reason). The allocation and history are always kept (§4.3). | Still open: should the participants be able to end an abandoned room themselves (for example by a unanimous vote) instead of asking an admin? Proposed: no, admin only, for now. |
| 17 | **Shuffle animation length**, and what latecomers see | — | about 5 seconds; latecomers see the result plus a replay button |
| 18 | **Show who picked each number** during selection | names visible; anonymous until allocation | names visible (more transparent) |
| 19 | **After allocation**, does the auction start automatically or when the host clicks Start? | — | host clicks Start |
| 20 | **Two people in one room with the same display name** (new in 3.1) | allow; unique per room (reject at `join_room`); show a seat number next to every name | allow, and always show the seat number |

---

## 13. Change logs

### Revision 3.2 → revision 3.3 (medium audit fixes and N1)

| Audit item | Revision 3.2 | Revision 3.3 |
|---|---|---|
| **M1. Lock before membership** (§2, §6 rules, new §6.0, §6.1, §6.2, §6.3) | Every room RPC took `for update` first, so a non-member with a guessed room or lot id could hold another room's lock | Membership (or the admin check, or join code + `lobby`) is checked **before** the lock with one error for "not found" and "not yours". It is **rechecked** after the lock. `lock_timeout = 5s` → `ROOM_BUSY`. Tests M1-1 to M1-5. |
| **M2. Profiles policy** (§7, new §7.2, §4.3 index) | "Shares a room" had no defined helper; an inline policy would be slow or recursive | `private.shares_room_with(uuid)`: security definer, `stable`, `search_path = ''`, owner reads bypass RLS, so no recursion. Two policies (own row; room-mates). New index `room_members (user_id, room_id)`. Tests M2-1 to M2-5. |
| **M3. Internal function privileges** (§4.6, §6.3, §7.1) | Only some internal functions were revoked by name; trigger functions and later helpers kept `PUBLIC` `EXECUTE` | Complete named revoke lists per migration, `from public, anon, authenticated, service_role`. All internal and trigger functions are `security invoker`. A definer allowlist. The catalog tests check definer set, `search_path` and every `EXECUTE`. Tests M3-1 to M3-4. |
| **M4. Account deletion** (§3, §4.2, §4.3, §6, §7, §12 #12) | `profiles` cascaded from `auth.users` into `room_members … restrict`, so any player's account deletion failed | No FK from `profiles` to `auth.users`. The profile becomes a **tombstone** (`deleted_at`, name null) via `on_auth_user_deleted` → `private.handle_user_deleted()`. Lobby memberships are removed, the host is transferred, and a sole-host lobby is cancelled, with rooms locked in ascending id order. `profiles_guard` blocks profile deletes. Stale tokens are refused (`ACCOUNT_DELETED`; helpers return false). Tests M4-1 to M4-11. |
| **N1. `set null` into append-only rows** (§4.3, §4.4) | `room_allocations.triggered_by`, `auction_events.actor_id` and `audit_log.actor_id` were `on delete set null`, which is an UPDATE that the immutable/append-only triggers reject | All FKs into `profiles` are `restrict`, and profiles are never deleted, so no referential action ever runs. **No append-only trigger was weakened**; `audit_log` became append-only as well. Tests N1-1, N1-2, M4-3. |
| **M5. Settings defaults** (§4.3, §6 `create_room`, §12 #2) | Timer columns were `not null` with no default, and the values were undecided | Defaults 30 s timer, 10 s extension, 120 s selection. Extension ≤ timer. `create_room` inserts only `room_id`, so the defaults have one source. The status guard requires the settings row. Tests M5-1 to M5-4. |
| **M6. Realtime deletes** (§7, new §8.1, §9 migration 10, §10 down 10) | Six tables published; `DELETE` events bypass RLS and carry primary keys such as `(room_id, user_id)` | Only `auction_events` is published. Its `DELETE` events (whole-room deletes only) reveal just bigint ids; what that does and doesn't reveal is documented. Clients ignore `DELETE`/`UPDATE` and re-read through RLS. Broadcast from Database is noted as the upgrade path. Tests M6-1 to M6-4. |
| **M7. Selection deadline** (§4.3, §4.4, §4.6, §6, §6.3, §8, §12 #15) | Decision #15 had no schema support | `auction_rooms.selection_deadline_at`, `room_settings.selection_seconds`, `room_number_picks.is_auto_assigned`, the `number_auto_assigned` event, `complete_selection` (idempotent) and `private.auto_assign_numbers_locked`. Enforced with `v_now` after the lock and backstopped by the picks guard. No `pg_cron` needed. Tests M7-1 to M7-8. |
| **M8. Missing tests** (§9) | RLS, permission, isolation, concurrency, deletion and Realtime cases were incomplete | 48 new concrete cases (IDs M1-1 … CON-2, plus CON-3, which points to the existing race tests) with fixture, steps and expected results; an extended two-connection script; local Realtime tests |
| Dependencies | — | Migration 4 adds the deletion trigger (minimal body). Migration 5 adds `shares_room_with` and the room-mates policy, because they need `room_members`. Migration 7 replaces the deletion handler body. Migration 8 adds `complete_selection` and auto-assign. Migration 10 publishes only `auction_events`. Down 4, 5, 7, 8 and 10 were updated to match. |
| New §11.1 | — | Seven Supabase behaviours (V1–V7) that must be verified locally before the dependent migration is written |
| Still open | — | L1, L2; the §11.1 verifications; a full re-review of revision 3.3. **Still not ready for migration.** |

### Revision 3.1 → revision 3.2 (high-priority audit fixes only)

| Audit item | Revision 3.1 | Revision 3.2 |
|---|---|---|
| **H1. Room delete blocked** (§4.6) | `room_members_guard` rejected every member delete outside `lobby`, including the cascade from deleting a room, so finished rooms could never be deleted | The guard allows a delete only when the parent room row is already gone. That's true only during a whole-room cascade, which PostgreSQL runs after removing the parent. Leaving after `lobby` is still rejected. The whole cascade path was checked: no other delete trigger, no `restrict` link. `room_settings_lock` is limited to update. Tests in every status. |
| **H2. Permutation check** (§4.3, §4.5) | `cardinality = 10` and "contains all 10" accepted 2×5 arrays and non-1 lower bounds | `array_ndims = 1`, `array_lower = 1`, `array_length = 10`, contains all 10 codes, wrapped in `coalesce(…, false)` so a NULL result can't pass |
| **H3. Bids after the deadline** (§2 rule 4, §6, §6.1, §6.2, §6.3) | Deadlines used `now()` (transaction start), so a call that waited for the lock could pass a deadline that had already gone | `v_now := clock_timestamp()` read once **after** the room lock, used for bid acceptance, timer extension, finalization, lot opening, pause/resume, `closed_at`, `bids.created_at`. Changeable rows are read after the lock. `server_time()` returns `clock_timestamp()`. A lock-wait test and a catalog check were added. |
| **H4. Re-roll by cancelling** (§4.3, §4.6, §6, §7.1, §12 #16, #11) | Host could cancel in any non-final status | The host cancels only in `lobby`/`selecting`, with a reason. After allocation only `admin_cancel_room` can cancel, and the status guard enforces this as well. The allocation, franchises, lots, bids and events are always kept and stay readable. Decision #16 closed. |
| **H5. Unsafe rollback** (§9 migration 1, §10) | Down 1 could drop `pgcrypto`; the down-4 order was only outlined | Migration 1 only checks that `pgcrypto` exists and never creates it; no down script touches `pgcrypto` or `extensions`. Down 4 has an exact order with the `auth.users` trigger first. Down 1 drops `private` without `cascade`. Each down script is one transaction. |
| **H6. Random function input** (§6.3) | `lim` computed in `DECLARE` before checking `n` (`n = 0` → division by zero, `NULL` → NULL) | `n` (including NULL) is validated first with SQLSTATE `22023`, then `lim` is computed. `secure_shuffle` validates its array shape too. Both are still executable by no client role (§7.1). |
| Dependencies | Migration 6 depended on 1, 2, 5 | Migration 6 depends on 1, 2, **4** (status guard calls `is_admin`). Migration 7 adds `admin_cancel_room`. The down-7 list was updated. |
| New observation **N1** (not fixed, for revision 4) | — | Some foreign keys use `on delete set null`, which PostgreSQL carries out as an **update** of the child row: `room_allocations.triggered_by` and `auction_events.actor_id` (and `audit_log.actor_id`, if `audit_log` is made append-only). The first two tables reject every update (immutable / append-only). Deleting such a profile would therefore be rejected by the trigger. Today this is masked, because `room_members.user_id` is `restrict` (M4, decision #12). It must be resolved together with M4. |
| Still open | — | M1–M8, L1–L2, N1 |

### Revision 3 → revision 3.1 (critical audit fixes only)

| Audit item | Revision 3 | Revision 3.1 |
|---|---|---|
| **C1. Email OTP sign-up** (§4.2, §6, §7, §9) | `profiles.display_name not null`, but an OTP sign-up supplies no name, so the `auth.users` trigger's insert would fail and **every sign-up would fail** | `display_name` is nullable until onboarding, with the format check kept for non-null values. `private.handle_new_user()` (security definer, `search_path = ''`) inserts only the id, `on conflict do nothing`, and never uses the email or client metadata. New `set_display_name` RPC (validates, self-repairs). `create_room`/`join_room` raise `PROFILE_INCOMPLETE`. Backfill for existing users. The direct column `update` grant on `profiles` is removed. |
| **C2. Migration order** (§4.6, §9, §10, §12 #7) | The room functions (6, 6b) wrote `auction_events`, which was created later (7). `auction_rooms_status_guard` (5) read `room_lots` (7). | Tables first: 5 `rooms_schema` → 6 `auction_schema` (now also holds the status guard) → 7 `room_functions` → 8 `franchise_selection_functions` → 9 `auction_functions` → 10 `realtime`. "Depends on" lists every referenced migration. Explicit rollback order 10 → 1 without `cascade`. A test calls every function after `db reset`. |
| **C3. Privileges** (§6 rules, §7, new §7.1) | No `USAGE` on `private` or `EXECUTE` on the helpers for `authenticated`, so the RLS policies would fail. The §6 rule "grant execute to authenticated" for *every* function would have exposed `allocate_locked` and the random functions. | A full privilege table: `USAGE` on `private` and `EXECUTE` on `is_room_member`/`is_admin` for `authenticated` only. Internal and trigger functions are granted to no client role. Public RPCs: `authenticated` only. Supabase's per-schema default grant in `public` is revoked. `PUBLIC` is revoked on each function individually; a global revoke is deliberately avoided because it would also affect extensions. Policies are `to authenticated`. No `force row level security` on the helper tables. A catalog test locks the table in place. |
| Decisions | #1–#19 | #20 added (duplicate display names) |
| Not changed | — | The audit's H1–H6 (high), M1–M8 (medium) and L1–L2 (low) are **open**, for revision 4 |

### Revision 2 → revision 3

| Area | Revision 2 | Revision 3 |
|---|---|---|
| Franchise assignment | `assign_franchises()`, triggered by the host, method undecided | **Lucky Number Selection + Franchise Shuffle** (§6.3): participants pick numbers 1–10; the 10th pick triggers a secure server-side shuffle in the same transaction; the host has no influence |
| New tables | — | `room_number_picks` (unique per room+user and per room+number, participants only, insert only while `selecting`, never updated) and `room_allocations` (one per room, permutation check, immutable, `animation_seed`) |
| `room_franchises` | Created by the host's function | Adds `selection_number`. FK to the pick (the franchise goes to whoever picked the number); FK to the allocation; must equal `franchise_order[n]` |
| Status flow | `lobby → assigned → live` | `lobby → selecting → assigned → live`; membership frozen from `selecting` |
| Randomness | Not specified | `pgcrypto` `gen_random_bytes` + Fisher–Yates with rejection sampling; `random()` explicitly not used |
| Realtime | Auction feed | Adds pick progress and the allocation event, with a shared animation seed; the result is always read, never recomputed |
| Functions | `assign_franchises` | `start_franchise_selection`, `select_number`, `private.allocate_locked`, idempotent `allocate_franchises` |
| Migrations | 9 | New `6b_franchise_selection_functions`; 1, 5, 8 and 9 extended |
| Tests | — | Duplicate, simultaneous, wrong-phase, incomplete, completion, duplicate-franchise, modify-after-completion and randomness tests |
| **Correction** | "Append-only" triggers rejected `delete` | Triggers reject only `update`; deletes are blocked by having no grant or policy. Revision 2's trigger would have stopped a room deletion from cascading. |
| Decisions | #1 open | #1 decided; #15–#19 added |

### Revision 1 → revision 2

| Review gap | Revision 1 | Revision 2 |
|---|---|---|
| **1. Host stored twice** | `owner_id` and `role='host'` could disagree | One column, `host_user_id`, with a deferrable composite FK to `room_members`. **Exactly one host, always a member.** The host can't leave without transferring. |
| **2. No 10-person cap; spectators** | Unlimited members, spectator role | `seat_no` 1–10 + unique (`room_id`, `seat_no`): **the database itself caps rooms at 10**. No spectators. Joining and leaving only in `lobby`. `assign_franchises` requires exactly 10. |
| **3. Controller not tied to the room** | `controlled_by` → `profiles` | FK (`room_id`, `controlled_by`) → `room_members`, `not null`, unique per room. Rows exist only after all 10 seats fill. |
| **4. Cross-room links possible** | Single-column FKs | Every room-table link carries `room_id` (lots, bids, events, buyers). `bids` also proves the bidder controls the franchise. |
| **5. No results table** | Open question | `room_lots`: status, buyer, price, times. Unique per (room, player), so no double sale. One live lot per room. |
| **6. Self-promotion to admin** | `profiles.role` | `admin_users` table with no API writes; `private.is_admin()`. `profiles` has no role. |
| **7. User deletion erased history** | `on delete cascade` from profiles | `restrict` on members (so their bids are kept), `set null` on event and audit actors; anonymise instead (§12). |
| Bid increments | House rules in a `jsonb` setting | **Fixed in the database:** `bid_increment_lakh()` used by a table check and by `place_bid()`. The client sends the amount it saw; mismatches are rejected as stale. |
| Concurrency | Described in general terms | One room-row lock in every function; append-only ladder of bids (unique step and amount); idempotent `finalize_lot`; gap-free event `seq` |
| Purse and slots | Counters without a ledger | Copied from the **active** official snapshot (MI 3,025), changed only in `finalize_lot` under the lock, and bounded by checks |
| Region | Seoul | Mumbai `ap-south-1` |
| Rollback | "matching down step" | Full plan §10: paired undo scripts, local round-trip tests, dumps before pushes, forward-only rollback on the remote |
