-- Assertions for 0026_player_view.sql: the pupil's screen without a position, and that it is never a sign of life.
-- Runs in scripts/test-db.sh. now() is constant inside a DO block: times are set by hand.
set search_path = chase, extensions, public;

create function pg_temp.h(t text) returns text language sql as
  $$ select encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;
create function pg_temp.mk(p_tag text, p_plan jsonb, p_players int) returns uuid language plpgsql as $$
declare r jsonb; j jsonb;
begin
  r := chase.create_session(pg_temp.h('host-' || p_tag), null,
    '{"type":"Polygon","coordinates":[[[10.75,59.91],[10.7518,59.91],[10.7518,59.9109],[10.75,59.9109],[10.75,59.91]]]}',
    '{"type":"Point","coordinates":[10.7509,59.91045]}', null, p_plan => p_plan);
  assert (r ->> 'ok')::boolean, 'mk create: ' || r::text;
  for i in 1 .. p_players loop
    j := chase.join_session(r ->> 'pin', p_tag || '-' || i, pg_temp.h('tok-' || p_tag || '-' || i), pg_temp.h('res-' || p_tag || '-' || i));
    assert (j ->> 'ok')::boolean, 'mk join ' || i || ': ' || j::text;
  end loop;
  return (r ->> 'session_id')::uuid;
end $$;
create function pg_temp.pid(p_tag text, p_i int) returns uuid language sql as
  $$ select id from chase.players where token_hash = pg_temp.h('tok-' || p_tag || '-' || p_i) $$;
create function pg_temp.tick(p_tag text, p_i int, p_lat float8 default 59.91045, p_lng float8 default 10.7509)
returns jsonb language sql as $$
  select chase.tick(pg_temp.pid(p_tag, p_i), pg_temp.h('tok-' || p_tag || '-' || p_i), p_lat, p_lng, 5)
$$;
create function pg_temp.act(p_session uuid, p_tag text, p_action text, p_payload jsonb default '{}') returns jsonb language sql as
  $$ select chase.host_action(p_session, pg_temp.h('host-' || p_tag), p_action, p_payload) $$;
create function pg_temp.place(p_tag text, p_i int, p_from geography, p_m float8, p_az float8 default 0) returns void language sql as $$
  update chase.player_live set pos = ST_Project(p_from, p_m, p_az)::geography, fix_at = now(), acc = 5
   where player_id = pg_temp.pid(p_tag, p_i)
$$;
-- Index of the first player (by number) with a role.
create function pg_temp.first_role(p_tag text, p_n int, p_role text, p_skip int default 0) returns int language sql as $$
  select i from generate_series(1, p_n) i
   where (select role from chase.players where id = pg_temp.pid(p_tag, i)) = p_role and i > p_skip
   order by i limit 1
$$;


create function pg_temp.view(p_tag text, p_i int) returns jsonb language sql as $$
  select chase.player_view(pg_temp.pid(p_tag, p_i), pg_temp.h('tok-' || p_tag || '-' || p_i),
                           (select session_id from chase.players where id = pg_temp.pid(p_tag, p_i)))
$$;

do $$
declare
  s uuid; o uuid; v jsonb; t jsonb; v_p uuid; v_live text; v_before text;
begin
  s := pg_temp.mk('pv', '{"rounds":[{"mode":"tag","variant":"convert","duration_s":300},{"mode":"posts","duration_s":300}],"countdown_s":0,"breather_s":60}', 3);
  o := pg_temp.mk('px', '{"rounds":[{"mode":"posts","duration_s":300}],"countdown_s":0}', 1);
  v_p := pg_temp.pid('pv', 1);

  -- Auth, like tick.
  assert chase.player_view(v_p, 'wrong', s) ->> 'error' = 'auth', 'wrong token';
  assert chase.player_view(v_p, pg_temp.h('tok-pv-1'), o) ->> 'error' = 'not_found', 'other session';

  -- Lobby, before the phone ever had a fix.
  v := pg_temp.view('pv', 1);
  assert (v ->> 'ok')::boolean and v ->> 'status' = 'lobby' and (v -> 'safety' ->> 'geofence')::int = 0, 'lobby: ' || v::text;
  assert not exists (select 1 from chase.player_live where player_id = v_p), 'no player_live row is made';

  perform pg_temp.act(s, 'pv', 'start');
  perform chase._advance(s);
  for i in 1 .. 3 loop perform pg_temp.tick('pv', i); end loop;
  t := pg_temp.tick('pv', 1);
  v := pg_temp.view('pv', 1);
  assert v ->> 'status' = 'live' and v ->> 'role' = t ->> 'role' and v -> 'round' = t -> 'round', 'live: same role and round';
  assert v -> 'tag' ->> 'code' = t -> 'tag' ->> 'code' and v -> 'tag' -> 'prey' = t -> 'tag' -> 'prey', 'live: code and counts';
  assert not (v -> 'tag' ?| array['radar', 'prey_near', 'hunter_near', 'hunter_close', 'revealed', 'hunter_pos']), 'nothing about where others are: ' || (v -> 'tag')::text;

  -- Rule 4: never a sign of life. Outside + silent for 5 min: signal alarm comes and stays, «outside» is not cleared.
  update chase.player_live set fix_at = now() - interval '5 minutes', geofence_state = 3, outside_m = 40, outside_since = now() - interval '5 minutes' where player_id = v_p;
  update chase.players set last_tick_at = now() - interval '5 minutes' where id = v_p;
  update chase.sessions set live_since = now() - interval '10 minutes' where id = s;
  perform chase._raise_alarm(s, v_p, 'outside', 1::smallint, null);
  perform chase.host_snapshot(s, pg_temp.h('host-pv'));
  assert (select count(*) from chase.alarms where player_id = v_p and kind in ('signal', 'outside') and resolved_at is null) = 2, 'both alarms open';
  select l::text || p::text into v_before from chase.player_live l join chase.players p on p.id = l.player_id where l.player_id = v_p;
  v := pg_temp.view('pv', 1);
  select l::text || p::text into v_live from chase.player_live l join chase.players p on p.id = l.player_id where l.player_id = v_p;
  assert v_live = v_before, 'player_live and players untouched';
  assert (select count(*) from chase.alarms where player_id = v_p and kind in ('signal', 'outside') and resolved_at is null) = 2, 'alarms still open';
  assert (v -> 'safety' ->> 'geofence')::int = 3 and (v -> 'safety' ->> 'uncertain')::boolean, 'last known safety: ' || (v -> 'safety')::text;

  -- The view itself moves the phase on: breather with my summary.
  update chase.sessions set phase_ends_at = now() - interval '1 second' where id = s;
  v := pg_temp.view('pv', 1);
  assert v ->> 'status' = 'breather' and (v ->> 'hint_all')::boolean and (v -> 'summary' ->> 'round')::int = 0, 'breather: ' || v::text;

  -- Gathering: no distance, no auto check-in; the teacher's tick shows.
  assert (pg_temp.act(s, 'pv', 'gather') ->> 'ok')::boolean, 'gather';
  v := pg_temp.view('pv', 1);
  assert v ->> 'status' = 'gathering' and v -> 'gather' -> 'distance_m' = 'null'::jsonb and not (v -> 'gather' ->> 'checked_in')::boolean, 'gathering: ' || (v -> 'gather')::text;
  update chase.players set checked_in_at = now() where id = v_p;
  assert (pg_temp.view('pv', 1) -> 'gather' ->> 'checked_in')::boolean, 'checked in by the teacher';

  -- Ceremony.
  update chase.sessions set status = 'ceremony', podiums = '[]' where id = s;
  v := pg_temp.view('pv', 1);
  assert v ->> 'status' = 'ceremony' and jsonb_typeof(v -> 'ceremony') = 'object' and (v -> 'ceremony' ->> 'voted')::boolean = false, 'ceremony: ' || v::text;

  -- Removed, and ended.
  update chase.players set status = 'kicked' where id = v_p;
  assert pg_temp.view('pv', 1) ->> 'error' = 'kicked', 'kicked';
  update chase.sessions set status = 'ended' where id = s;
  assert pg_temp.view('pv', 2) ->> 'error' = 'ended', 'ended';
  raise notice '0026 player view: ok';
end $$;

-- Every mode answers without a position, and with a team once it is dealt.
do $$
declare s uuid; v jsonb; r record;
begin
  for r in select * from (values ('m1', '{"mode":"tag","variant":"hide","duration_s":600,"head_start_s":75}'), ('m2', '{"mode":"tag","variant":"fox","duration_s":300}'),
      ('m3', '{"mode":"posts","duration_s":300}'), ('m4', '{"mode":"flag","duration_s":300}'), ('m5', '{"mode":"king","duration_s":300}'),
      ('m6', '{"mode":"relay","duration_s":300}'), ('m7', '{"mode":"scoreo","duration_s":300}'), ('m8', '{"mode":"tag","variant":"swap","duration_s":300,"zone":true}')) x(tag, rd) loop
    s := pg_temp.mk(r.tag, jsonb_build_object('rounds', jsonb_build_array(r.rd::jsonb), 'countdown_s', 0), 6);
    perform pg_temp.act(s, r.tag, 'start');
    perform chase._advance(s);
    for i in 1 .. 6 loop perform pg_temp.tick(r.tag, i); end loop;
    v := pg_temp.view(r.tag, 1);
    assert (v ->> 'ok')::boolean and v ->> 'status' = 'live', r.tag || ': ' || v::text;
    if r.tag = 'm1' then assert v -> 'tag' -> 'hide' ->> 'released' = 'false', 'hide clock: ' || (v -> 'tag')::text; end if;
    if r.tag = 'm2' then assert (v -> 'tag' ->> 'fox')::boolean, 'fox'; end if;
    if r.tag = 'm3' then assert jsonb_typeof(v -> 'posts') = 'array', 'posts'; end if;
    if r.tag in ('m4', 'm5', 'm6') then assert v ? 'team', r.tag || ' team: ' || v::text; end if;
    if r.tag = 'm6' then assert v ? 'relay', 'relay'; end if;
  end loop;
  raise notice '0026 all modes: ok';
end $$;
