import { sql } from "drizzle-orm";
import { db } from "@/db";
import { MAX_BUY, TICKET_PRICE } from "@/lib/lottery/rules";
import { MAX_TAKE, TAKE_AMOUNT } from "@/lib/debt/rules";

/**
 * Idempotent, self-healing schema repair.
 *
 * If the deployed database was created before a schema change (e.g. it is
 * missing the `password_hash` column), normal queries fail and signup/login
 * die with a generic 500. When a route spots that class of error it calls
 * this once to bring the table up to date, then retries the operation.
 *
 * Everything here is `if not exists`, so it is safe to run any number of
 * times, including against a fully up-to-date database.
 */
export const STATEMENTS = [
  `create table if not exists players (
     id uuid primary key default gen_random_uuid(),
     name text not null,
     name_key text not null,
     password_hash text not null default '',
     secret text not null,
     emoji text not null default '🔥',
     clicks integer not null default 0,
     created_at timestamptz not null default now(),
     updated_at timestamptz not null default now()
   )`,
  `alter table players add column if not exists password_hash text not null default ''`,
  `alter table players add column if not exists secret text not null default ''`,
  `alter table players add column if not exists emoji text not null default '🔥'`,
  `alter table players add column if not exists clicks integer not null default 0`,
  `alter table players add column if not exists created_at timestamptz not null default now()`,
  `alter table players add column if not exists updated_at timestamptz not null default now()`,
  `alter table players add column if not exists highest_cps double precision not null default 0`,
  `alter table players add column if not exists active_seconds double precision not null default 0`,
  `alter table players add column if not exists click_frac double precision not null default 0`,
  `alter table players add column if not exists boost_until timestamptz`,
  `alter table players add column if not exists boost_pending_at timestamptz`,
  `alter table players add column if not exists casino_net bigint not null default 0`,
  // balances are 64-bit now that bets and gifts have no upper limit (a big win could pass 2.1 billion)
  `do $$ begin
     if (select data_type from information_schema.columns where table_schema = current_schema() and table_name = 'players' and column_name = 'clicks') = 'integer' then
       alter table players alter column clicks type bigint;
     end if;
   end $$`,
  `create table if not exists fame_fret (
     player_id uuid primary key references players(id) on delete cascade,
     score integer not null,
     song text not null,
     diff text not null,
     stars integer not null default 1,
     achieved_at timestamptz not null default now(),
     last_submit_at timestamptz not null default now()
   )`,
  `create index if not exists fame_fret_score_idx on fame_fret (score desc, achieved_at asc)`,
  `create table if not exists fame_banned (
     player_id uuid primary key references players(id) on delete cascade,
     created_at timestamptz not null default now()
   )`,
  `create table if not exists fame_boost (
     player_id uuid primary key references players(id) on delete cascade,
     bonus integer not null
   )`,
  `create table if not exists fame_state (
     id integer primary key,
     refreshed_at timestamptz not null default 'epoch'
   )`,
  `create index if not exists players_casino_net_idx on players (casino_net desc)`,
  `create unique index if not exists players_name_key_unique on players (name_key)`,
  `create index if not exists players_clicks_idx on players (clicks desc nulls last)`,
  `create table if not exists duel_scores (
     player_id uuid primary key references players(id) on delete cascade,
     best integer not null,
     best_at timestamptz not null default now(),
     matches integer not null default 1,
     last_report_at timestamptz not null default now()
   )`,
  `create index if not exists duel_scores_best_idx on duel_scores (best desc, best_at)`,
  `create table if not exists duel_cup (
     id integer primary key,
     starts_at timestamptz not null,
     status text not null default 'open',
     started_at timestamptz,
     champion_id uuid
   )`,
  `insert into duel_cup (id, starts_at) values (1, '2026-12-17T23:30:00Z') on conflict (id) do nothing`,
  `create table if not exists duel_entrants (
     player_id uuid primary key references players(id) on delete cascade,
     registered_at timestamptz not null default now(),
     seed integer,
     seed_score integer
   )`,
  `create table if not exists duel_matches (
     id serial primary key,
     round integer not null,
     slot integer not null,
     a_id uuid,
     b_id uuid,
     winner_id uuid,
     status text not null default 'waiting',
     a_report uuid,
     b_report uuid,
     first_report_at timestamptz,
     room text not null default gen_random_uuid()::text,
     unique (round, slot)
   )`,
  `create table if not exists court_cases (
     id uuid primary key default gen_random_uuid(),
     plaintiff_id uuid not null references players(id) on delete cascade,
     defendant_id uuid not null references players(id) on delete cascade,
     title text not null,
     grievance text not null,
     status text not null default 'pending',
     fee bigint,
     admin_note text,
     created_at timestamptz not null default now(),
     approved_at timestamptz,
     plaintiff_paid_at timestamptz,
     defendant_paid_at timestamptz,
     hearing_at timestamptz,
     p_used integer not null default 0,
     d_used integer not null default 0,
     p_rested boolean not null default false,
     d_rested boolean not null default false,
     verdict text,
     ruling text,
     decided_at timestamptz,
     busy_at timestamptz
   )`,
  `alter table court_cases add column if not exists max_award bigint not null default 0`,
  `alter table court_cases add column if not exists award_amount bigint not null default 0`,
  `alter table court_cases add column if not exists award_from text`,
  `create index if not exists court_cases_status_idx on court_cases (status, created_at)`,
  `create index if not exists court_cases_plaintiff_idx on court_cases (plaintiff_id)`,
  `create index if not exists court_cases_defendant_idx on court_cases (defendant_id)`,
  `create table if not exists court_messages (
     id bigserial primary key,
     case_id uuid not null references court_cases(id) on delete cascade,
     role text not null,
     body text not null,
     created_at timestamptz not null default now()
   )`,
  `create index if not exists court_messages_case_idx on court_messages (case_id, id)`,
  `create table if not exists admin_messages (
     id uuid primary key default gen_random_uuid(),
     recipient_id uuid not null references players(id) on delete cascade,
     from_name text not null default 'Admin',
     body text not null,
     created_at timestamptz not null default now(),
     read_at timestamptz
   )`,
  `alter table admin_messages add column if not exists from_name text not null default 'Admin'`,
  `alter table admin_messages add column if not exists read_at timestamptz`,
  `create index if not exists admin_messages_recipient_idx on admin_messages (recipient_id, read_at)`,
  `create table if not exists admin_inbox (
     id uuid primary key default gen_random_uuid(),
     sender_id uuid not null references players(id) on delete cascade,
     body text not null,
     created_at timestamptz not null default now(),
     handled_at timestamptz
   )`,
  `create index if not exists admin_inbox_open_idx on admin_inbox (handled_at, created_at)`,
  `create index if not exists admin_inbox_sender_idx on admin_inbox (sender_id, created_at)`,
  `create table if not exists clubs (
     id uuid primary key default gen_random_uuid(),
     name text not null,
     name_key text not null,
     owner_id uuid not null references players(id) on delete cascade,
     is_public boolean not null default true,
     created_at timestamptz not null default now()
   )`,
  `create unique index if not exists clubs_name_key_unique on clubs (name_key)`,
  `create table if not exists club_members (
     club_id uuid not null references clubs(id) on delete cascade,
     player_id uuid not null references players(id) on delete cascade,
     joined_at timestamptz not null default now()
   )`,
  `create unique index if not exists club_members_player_unique on club_members (player_id)`,
  `create index if not exists club_members_club_idx on club_members (club_id)`,
  `create table if not exists club_invites (
     id uuid primary key default gen_random_uuid(),
     club_id uuid not null references clubs(id) on delete cascade,
     player_id uuid not null references players(id) on delete cascade,
     invited_by text not null,
     created_at timestamptz not null default now()
   )`,
  `create index if not exists club_invites_player_idx on club_invites (player_id)`,
  `create index if not exists club_invites_club_idx on club_invites (club_id)`,
  `create table if not exists polls (
     id uuid primary key default gen_random_uuid(),
     question text not null,
     options text[] not null,
     created_by text not null default 'Admin',
     created_at timestamptz not null default now()
   )`,
  `create table if not exists poll_votes (
     poll_id uuid not null references polls(id) on delete cascade,
     player_id uuid not null references players(id) on delete cascade,
     option_index integer not null,
     voted_at timestamptz not null default now(),
     primary key (poll_id, player_id)
   )`,
  `create index if not exists poll_votes_poll_idx on poll_votes (poll_id)`,
  `create table if not exists click_buckets (
     bucket timestamptz primary key,
     clicks bigint not null default 0
   )`,
  `create table if not exists casino_rooms (
     id uuid primary key default gen_random_uuid(),
     game text not null,
     number integer not null,
     state jsonb not null,
     created_at timestamptz not null default now(),
     updated_at timestamptz not null default now()
   )`,
  `create unique index if not exists casino_rooms_game_number_unique on casino_rooms (game, number)`,
  `create table if not exists casino_seats (
     player_id uuid primary key references players(id) on delete cascade,
     room_id uuid not null references casino_rooms(id) on delete cascade,
     joined_at timestamptz not null default now(),
     last_seen timestamptz not null default now()
   )`,
  `create index if not exists casino_seats_room_idx on casino_seats (room_id)`,
  `create table if not exists game_rewards (
     player_id uuid primary key references players(id) on delete cascade,
     window_start bigint not null default 0,
     earned integer not null default 0,
     last jsonb not null default '{}'::jsonb
   )`,
  `create table if not exists playtest_applications (
     id uuid primary key default gen_random_uuid(),
     player_id uuid not null unique references players(id) on delete cascade,
     answers jsonb not null default '{}'::jsonb,
     status text not null default 'pending',
     created_at timestamptz not null default now(),
     decided_at timestamptz,
     decided_by text
   )`,
  `create index if not exists playtest_status_idx on playtest_applications (status)`,
  `create table if not exists pixel_wall (
     x smallint not null,
     y smallint not null,
     owner_id uuid references players(id) on delete set null,
     color smallint not null default 0,
     price integer not null default 5,
     updated_at timestamptz not null default now(),
     primary key (x, y)
   )`,
  `create table if not exists wall_state (
     id integer primary key,
     last_buy_ms bigint not null
   )`,
  `alter table wall_state add column if not exists price bigint`,
  `insert into wall_state (id, last_buy_ms) values (1, (extract(epoch from now()) * 1000)::bigint) on conflict (id) do nothing`,
  `create index if not exists pixel_wall_updated_idx on pixel_wall (updated_at)`,
  `create index if not exists pixel_wall_owner_idx on pixel_wall (owner_id)`,
  `create table if not exists moderation_state (
     id integer primary key,
     version integer not null default 0
   )`,
  `create table if not exists lottery_pot (
     id integer primary key,
     balance bigint not null default 0
   )`,
  `insert into lottery_pot (id, balance) values (1, 0) on conflict (id) do nothing`,
  `create table if not exists lottery_tickets (
     id bigserial primary key,
     player_id uuid not null references players(id) on delete cascade,
     draw_at timestamptz not null,
     qty integer not null,
     created_at timestamptz not null default now()
   )`,
  `create table if not exists click_transfers (
     id uuid primary key default gen_random_uuid(),
     from_id uuid references players(id) on delete set null,
     to_id uuid references players(id) on delete set null,
     amount bigint not null,
     note text not null default '',
     created_at timestamptz not null default now()
   )`,
  `alter table click_transfers alter column amount type bigint`,
  `create index if not exists click_transfers_from_idx on click_transfers (from_id, created_at)`,
  `create index if not exists click_transfers_to_idx on click_transfers (to_id, created_at)`,
  `create unlogged table if not exists room_peers (
     room text not null,
     peer text not null,
     presence jsonb not null default '{}'::jsonb,
     updated_at timestamptz not null default now(),
     primary key (room, peer)
   )`,
  `create index if not exists room_peers_updated_idx on room_peers (updated_at)`,
  `create table if not exists debt_takes (
     id bigserial primary key,
     player_id uuid not null references players(id) on delete cascade,
     draw_at timestamptz not null,
     amount integer not null,
     qty integer not null default 1,
     created_at timestamptz not null default now()
   )`,
  `alter table debt_takes add column if not exists qty integer not null default 1`,
  `drop index if exists debt_takes_player_draw_unique`,
  `create index if not exists debt_takes_draw_idx on debt_takes (draw_at)`,
  `create table if not exists debt_draws (
     draw_at timestamptz primary key,
     loser_id uuid references players(id) on delete set null,
     loser_name text not null,
     loser_emoji text not null default '',
     owed bigint not null,
     takers integer not null,
     balance_after bigint not null,
     drawn_at timestamptz not null default now()
   )`,
  `create table if not exists debt_chores (
     player_id uuid primary key references players(id) on delete cascade,
     last_at timestamptz not null default 'epoch',
     done integer not null default 0
   )`,
  `create index if not exists lottery_tickets_draw_idx on lottery_tickets (draw_at)`,
  `create index if not exists lottery_tickets_player_idx on lottery_tickets (player_id, draw_at)`,
  `create table if not exists lottery_draws (
     draw_at timestamptz primary key,
     winner_id uuid references players(id) on delete set null,
     winner_name text not null,
     winner_emoji text not null default '',
     prize bigint not null,
     tickets integer not null,
     entrants integer not null,
     drawn_at timestamptz not null default now()
   )`,
  // One-off cleanup: nobody may hold more than MAX_BUY / MAX_TAKE tickets for an undrawn draw. Excess normal-lottery
  // tickets are refunded in full (out of the pot); excess debt tickets are removed and the free clicks that came with
  // them are taken back, but only as far as the player's balance goes, so this can never push anyone into debt.
  // Idempotent: once everybody is under the cap it finds nothing to do.
  `do $$
   declare r record; t record; need integer; refund bigint; back bigint;
   begin
     for r in
       select player_id, draw_at, sum(qty)::int as total from lottery_tickets lt
       where not exists (select 1 from lottery_draws d where d.draw_at = lt.draw_at)
       group by player_id, draw_at having sum(qty) > ${MAX_BUY}
     loop
       need := r.total - ${MAX_BUY};
       refund := need::bigint * ${TICKET_PRICE};
       for t in select id, qty from lottery_tickets where player_id = r.player_id and draw_at = r.draw_at order by id desc loop
         exit when need <= 0;
         if t.qty <= need then delete from lottery_tickets where id = t.id; need := need - t.qty;
         else update lottery_tickets set qty = qty - need where id = t.id; need := 0; end if;
       end loop;
       update players set clicks = clicks + refund where id = r.player_id;
       update lottery_pot set balance = greatest(0, balance - refund) where id = 1;
       insert into admin_messages (recipient_id, from_name, body) values (r.player_id, 'Lottery',
         'Lottery tickets are now limited to ${MAX_BUY} per draw. You held ' || r.total || ', so ' || (r.total - ${MAX_BUY}) || ' were refunded: ' || refund || ' clicks are back in your balance.');
     end loop;
     for r in
       select player_id, draw_at, sum(qty)::int as total from debt_takes dt
       where not exists (select 1 from debt_draws d where d.draw_at = dt.draw_at)
       group by player_id, draw_at having sum(qty) > ${MAX_TAKE}
     loop
       need := r.total - ${MAX_TAKE};
       for t in select id, qty from debt_takes where player_id = r.player_id and draw_at = r.draw_at order by id desc loop
         exit when need <= 0;
         if t.qty <= need then delete from debt_takes where id = t.id; need := need - t.qty;
         else update debt_takes set qty = qty - need, amount = (qty - need) * ${TAKE_AMOUNT} where id = t.id; need := 0; end if;
       end loop;
       select least((r.total - ${MAX_TAKE})::bigint * ${TAKE_AMOUNT}, greatest(0, clicks)) into back from players where id = r.player_id;
       update players set clicks = clicks - coalesce(back, 0) where id = r.player_id;
       insert into admin_messages (recipient_id, from_name, body) values (r.player_id, 'Debt Collector',
         'Debt Lottery tickets are now limited to ${MAX_TAKE} per draw. You held ' || r.total || ', so ' || (r.total - ${MAX_TAKE}) || ' were cancelled and ' || coalesce(back, 0) || ' clicks taken back.');
     end loop;
   end $$`,
  `create table if not exists puzzle_config (k text primary key, v text not null)`,
  `create table if not exists puzzle_progress (
     player_id uuid not null,
     stage smallint not null,
     reached_at timestamptz not null default now(),
     meta text,
     primary key (player_id, stage)
   )`,
];

let inflight: Promise<boolean> | null = null;

export function ensureSchema(): Promise<boolean> {
  if (!inflight) {
    inflight = (async () => {
      for (const statement of STATEMENTS) {
        await db.execute(sql.raw(statement));
      }
      return true;
    })()
      .catch((error) => {
        console.error("ensureSchema failed", error);
        return false;
      })
      .finally(() => {
        // allow a later request to try again if this attempt failed
        inflight = null;
      });
  }
  return inflight;
}
