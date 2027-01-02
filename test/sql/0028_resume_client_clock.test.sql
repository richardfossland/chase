-- Assertions for 0028_resume_client_clock.sql: after «Fortsett» the new phone's clock counts from scratch.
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

do $$
declare s uuid; v_p uuid; pin text; r jsonb;
begin
  s := pg_temp.mk('p28', 1, true);
  v_p := pg_temp.pid('p28');
  select join_pin into pin from chase.sessions where id = s;
  r := chase.tick(v_p, pg_temp.h('tok-p28-1'), 59.91045, 10.7509, 5, null, now() + interval '1 hour');
  assert (r ->> 'ok')::boolean, 'first tick: ' || r::text;
  assert chase.tick(v_p, pg_temp.h('tok-p28-1'), 59.91045, 10.7509, 5, null, now()) ->> 'error' = 'stale', 'same phone: still protected';

  r := chase.resume_player(pin, pg_temp.h('res-p28-1'), pg_temp.h('tok-p28-new'));
  assert (r ->> 'ok')::boolean, 'resume: ' || r::text;
  assert (select last_client_ts from chase.player_live where player_id = v_p) is null, 'client clock reset';
  assert (select pos from chase.player_live where player_id = v_p) is not null, 'last position kept for the teacher';
  r := chase.tick(v_p, pg_temp.h('tok-p28-new'), 59.91045, 10.7509, 5, null, now());
  assert (r ->> 'ok')::boolean, 'new phone with an earlier clock: ' || r::text;
  assert chase.tick(v_p, pg_temp.h('tok-p28-1'), 59.91045, 10.7509, 5, null, now() + interval '2 hours') ->> 'error' = 'auth', 'old phone is dead';

  -- A wrong code resets nothing.
  r := chase.resume_player(pin, pg_temp.h('nope'), pg_temp.h('tok-p28-x'));
  assert r ->> 'error' = 'not_found' and (select last_client_ts from chase.player_live where player_id = v_p) is not null, 'wrong code';
  assert not has_function_privilege('anon', 'chase.resume_player(text,text,text)', 'execute')
     and has_function_privilege('service_role', 'chase.resume_player(text,text,text)', 'execute'), 'privileges unchanged';
  perform chase._end_session(s);
  raise notice '0028 resume clock: ok';
end $$;
