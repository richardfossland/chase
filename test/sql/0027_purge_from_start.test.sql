-- Assertions for 0027_purge_from_start.sql: abandoned sessions are counted from the start, not from creation.
-- Runs in scripts/test-db.sh. now() is constant inside a DO block: times are set by hand.
set search_path = chase, extensions, public;

create function pg_temp.h(t text) returns text language sql as
  $$ select encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;

-- One session with p_players pupils; ids by tag.
create function pg_temp.mk(p_tag text, p_players int, p_start boolean default false) returns uuid language plpgsql as $$
declare r jsonb; j jsonb;
begin
  r := chase.create_session(pg_temp.h('host-' || p_tag), null,
    '{"type":"Polygon","coordinates":[[[10.75,59.91],[10.7518,59.91],[10.7518,59.9109],[10.75,59.9109],[10.75,59.91]]]}',
    '{"type":"Point","coordinates":[10.7509,59.91045]}', null,
    p_plan => '{"rounds":[{"mode":"free","duration_s":1800}],"countdown_s":0}', p_teacher_phone => '+47 912 34 567');
  assert (r ->> 'ok')::boolean, 'mk create: ' || r::text;
  for i in 1 .. p_players loop
    j := chase.join_session(r ->> 'pin', p_tag || '-' || i, pg_temp.h('tok-' || p_tag || '-' || i), pg_temp.h('res-' || p_tag || '-' || i));
    assert (j ->> 'ok')::boolean, 'mk join: ' || j::text;
  end loop;
  if p_start then
    assert (chase.host_action((r ->> 'session_id')::uuid, pg_temp.h('host-' || p_tag), 'start') ->> 'ok')::boolean, 'mk start';
  end if;
  return (r ->> 'session_id')::uuid;
end $$;
create function pg_temp.pid(p_tag text, p_i int default 1) returns uuid language sql as
  $$ select id from chase.players where resume_code_hash = pg_temp.h('res-' || p_tag || '-' || p_i) $$;

create function pg_temp.age_created(p_session uuid, p_age interval) returns void language sql as
  $$ update chase.sessions set created_at = now() - p_age where id = p_session $$;
create function pg_temp.status(p_session uuid) returns text language sql as
  $$ select status from chase.sessions where id = p_session $$;

do $$
declare
  eve uuid; eve_old uuid; longrun uuid; prep uuid; stale_prep uuid; lobby_kids uuid; new_kids uuid;
  r jsonb;
begin
  -- Made 20 h ago, started 10 min ago: in the middle of the lesson.
  eve := pg_temp.mk('p27-eve', 1, true);
  perform pg_temp.age_created(eve, interval '20 hours');
  update chase.rounds set started_at = now() - interval '10 minutes' where session_id = eve;
  -- Started 3 h 59 min ago: still alive. Started 4 h 1 min ago: abandoned.
  longrun := pg_temp.mk('p27-long', 1, true);
  update chase.rounds set started_at = now() - interval '3 hours 59 minutes' where session_id = longrun;
  eve_old := pg_temp.mk('p27-old', 1, true);
  perform pg_temp.age_created(eve_old, interval '5 hours');
  update chase.rounds set started_at = now() - interval '4 hours 1 minute' where session_id = eve_old;
  -- Never started, no pupils: lives 24 h from creation.
  prep := pg_temp.mk('p27-prep', 0);
  perform pg_temp.age_created(prep, interval '23 hours');
  stale_prep := pg_temp.mk('p27-stale', 0);
  perform pg_temp.age_created(stale_prep, interval '25 hours');
  -- Never started, but pupils joined: 4 h from the first join.
  lobby_kids := pg_temp.mk('p27-kids', 2);
  perform pg_temp.age_created(lobby_kids, interval '6 hours');
  update chase.players set joined_at = now() - interval '5 hours' where id = pg_temp.pid('p27-kids');
  new_kids := pg_temp.mk('p27-new', 1);
  perform pg_temp.age_created(new_kids, interval '20 hours');

  r := chase.purge_expired();
  assert pg_temp.status(eve) = 'live', 'made last night, started now: ' || pg_temp.status(eve);
  assert pg_temp.status(longrun) = 'live', 'under 4 h since start';
  assert pg_temp.status(eve_old) = 'ended', 'over 4 h since start';
  assert pg_temp.status(prep) = 'lobby', 'prepared the evening before';
  assert pg_temp.status(stale_prep) = 'ended', 'never started, over 24 h';
  assert (select teacher_phone from chase.sessions where id = stale_prep) is null, 'phone wiped';
  assert pg_temp.status(lobby_kids) = 'ended', 'pupils left in a lobby for over 4 h';
  assert pg_temp.status(new_kids) = 'lobby', 'pupils just joined';
  assert (r ->> 'ended')::int >= 3 and r ? 'deleted' and r ? 'stray_positions' and r ? 'teachers' and r ? 'demo_ended', 'counts: ' || r::text;
  assert not has_function_privilege('anon', 'chase._purge_expired_base()', 'execute')
     and not has_function_privilege('authenticated', 'chase._purge_expired_base()', 'execute')
     and has_function_privilege('service_role', 'chase._purge_expired_base()', 'execute'), 'privileges unchanged';
  raise notice '0027 purge from start: ok';
end $$;
