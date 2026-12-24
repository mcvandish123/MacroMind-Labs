-- Work the team saves in the app: Series Setup series and their map scenarios.
-- Kept apart from `grid`, which load_grid.py empties on every run.
-- Only the backend reads this schema, through DATABASE_URL. Safe to run more than once.

create schema if not exists app;

create table if not exists app.series (
    id           bigint generated always as identity primary key,
    blue_team    text not null,
    red_team     text not null,
    best_of      smallint not null check (best_of in (3, 5)),
    fearless     boolean not null,
    team_a_style text not null,
    team_b_style text not null,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);

-- Persist the Series Planner's main draft and independent scenarios.
alter table app.series add column if not exists planner_draft jsonb;
alter table app.series add column if not exists team_a_grid_id text;
alter table app.series add column if not exists team_b_grid_id text;

create table if not exists app.scenarios (
    id           bigint generated always as identity primary key,
    series_id    bigint not null references app.series on delete cascade,
    name         text not null,
    elements     jsonb not null,
    team_a_style text,
    team_b_style text,
    notes        text not null default '',
    saved_at     timestamptz,
    last_result  jsonb,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);

-- Store the intended game phase for each map scenario.
alter table app.scenarios add column if not exists
    game_type text not null default 'early_game';

create index if not exists scenarios_series_idx on app.scenarios (series_id);

-- Coach notes history: one row per saved version (the backend keeps the newest 50).
create table if not exists app.scenario_note_versions (
    id          bigint generated always as identity primary key,
    scenario_id bigint not null references app.scenarios on delete cascade,
    notes       text not null,
    saved_at    timestamptz not null default now()
);

create index if not exists scenario_note_versions_scenario_idx
    on app.scenario_note_versions (scenario_id, id desc);

-- Optional name for a saved notes version, e.g. "Before scrim".
alter table app.scenario_note_versions add column if not exists label text;

-- Timeline: map snapshots at game times (e.g. 3:00, 6:00, 14:00) for each scenario.
alter table app.scenarios add column if not exists steps jsonb not null default '[]'::jsonb;

-- Notes for the whole series (game_number 0) and for each game of it (1-5).
create table if not exists app.series_notes (
    series_id   bigint not null references app.series on delete cascade,
    game_number smallint not null check (game_number between 0 and 5),
    notes       text not null default '',
    updated_at  timestamptz not null default now(),
    primary key (series_id, game_number)
);

create table if not exists app.series_note_versions (
    id          bigint generated always as identity primary key,
    series_id   bigint not null references app.series on delete cascade,
    game_number smallint not null check (game_number between 0 and 5),
    notes       text not null,
    label       text,
    saved_at    timestamptz not null default now()
);

create index if not exists series_note_versions_idx
    on app.series_note_versions (series_id, game_number, id desc);

-- Backstop if the Data API is ever turned on: no access for the public API roles.
alter table app.series enable row level security;
alter table app.scenarios enable row level security;
alter table app.scenario_note_versions enable row level security;
alter table app.series_notes enable row level security;
alter table app.series_note_versions enable row level security;
revoke all on schema app from anon, authenticated;
revoke all on all tables in schema app from anon, authenticated;
