create table if not exists boards (
  id text primary key,
  kind text not null,
  invite_code text unique,
  round_ms integer not null,
  created_at timestamptz not null default now()
);

create table if not exists board_state (
  board_id text primary key references boards(id),
  round_number integer not null,
  phase text not null,
  phase_ends_at bigint not null,
  version integer not null,
  teams jsonb not null,
  cells jsonb not null,
  start_cells jsonb,
  detonation jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists players (
  id text not null,
  board_id text not null,
  country text not null,
  charges integer not null,
  charge_at bigint not null,
  last_seen bigint not null,
  primary key (id, board_id)
);

create table if not exists placements (
  id bigserial primary key,
  board_id text not null,
  round_number integer not null,
  player_id text not null,
  team text not null,
  x integer not null,
  y integer not null,
  at bigint not null
);

create table if not exists rounds (
  id text primary key,
  board_id text not null,
  round_number integer not null,
  winner text,
  standings jsonb not null,
  tiles_flipped integer not null,
  biggest_chain integer not null,
  start_cells jsonb not null,
  final_cells jsonb not null,
  teams jsonb not null,
  player_stats jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists rounds_board_created on rounds (board_id, created_at desc);
create index if not exists placements_round on placements (board_id, round_number);
