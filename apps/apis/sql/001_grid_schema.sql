-- GRID-derived League of Legends tables for MacroMind Labs.
-- Holds only what the app needs (no raw events or positions), per the GRID data license.
-- Only the backend reads this schema, through DATABASE_URL. Safe to run more than once.

create schema if not exists grid;

create table if not exists grid.teams (
    team_id text primary key,
    name    text not null
);

create table if not exists grid.champions (
    champion_id text primary key,
    name        text not null
);

create table if not exists grid.players (
    player_id text primary key,
    name      text not null,
    team_id   text references grid.teams,
    role      text check (role in ('Top', 'Jungle', 'Mid', 'Bot', 'Support'))
);

create table if not exists grid.series (
    series_id       text primary key,
    event           text not null,
    stage           text,
    scheduled_start timestamptz,
    best_of         smallint
);

create table if not exists grid.games (
    game_id        text primary key,
    series_id      text not null references grid.series,
    game_number    smallint not null,
    patch          text,
    started_at     timestamptz,
    valid          boolean not null default true,
    winner_team_id text references grid.teams,
    blue_team_id   text references grid.teams,
    red_team_id    text references grid.teams
);

create table if not exists grid.game_players (
    game_id      text not null references grid.games on delete cascade,
    player_id    text not null references grid.players,
    team_id      text not null references grid.teams,
    side         text check (side in ('blue', 'red')),
    role         text check (role in ('Top', 'Jungle', 'Mid', 'Bot', 'Support')),
    champion_id  text references grid.champions, -- null for the few rows GRID left blank
    win          boolean,
    kills        integer,
    deaths       integer,
    assists      integer,
    damage_dealt integer,
    vision_score real,
    net_worth    integer,
    primary key (game_id, player_id)
);

create table if not exists grid.draft_actions (
    game_id     text not null references grid.games on delete cascade,
    seq         smallint not null,
    team_id     text not null references grid.teams,
    action      text not null check (action in ('ban', 'pick')),
    champion_id text references grid.champions,
    primary key (game_id, seq)
);

-- Added after the first load, so existing databases get them too.
alter table grid.games add column if not exists duration_seconds integer;
alter table grid.game_players
    add column if not exists gold_earned integer,
    add column if not exists gold_at_15  integer,
    add column if not exists cs_at_15    integer, -- lane and jungle minions, from the snapshot nearest 15:00
    add column if not exists first_blood boolean; -- got the kill or an assist

create index if not exists game_players_team_idx on grid.game_players (team_id);
create index if not exists game_players_player_idx on grid.game_players (player_id);
create index if not exists draft_actions_team_idx on grid.draft_actions (team_id);
create index if not exists games_series_idx on grid.games (series_id);

-- Backstop if the Data API is ever turned on: no access for the public API roles.
do $$
declare t text;
begin
    foreach t in array array['teams', 'champions', 'players', 'series', 'games', 'game_players', 'draft_actions'] loop
        execute format('alter table grid.%I enable row level security', t);
    end loop;
end $$;
revoke all on schema grid from anon, authenticated;
revoke all on all tables in schema grid from anon, authenticated;
