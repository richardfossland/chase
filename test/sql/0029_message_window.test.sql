-- Assertions for 0029_message_window.sql: a teacher's message still arrives after a gap in coverage.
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
declare s uuid; v_p uuid; t jsonb; v jsonb; texts jsonb;
begin
  s := pg_temp.mk('p29', 1, true);
  v_p := pg_temp.pid('p29');
  assert (chase.host_action(s, pg_temp.h('host-p29'), 'message', '{"text":"ni minutter"}') ->> 'ok')::boolean, 'send';
  assert (chase.host_action(s, pg_temp.h('host-p29'), 'message', '{"text":"elleve minutter"}') ->> 'ok')::boolean, 'send';
  update chase.events set at = now() - interval '9 minutes' where session_id = s and payload ->> 'text' = 'ni minutter';
  update chase.events set at = now() - interval '11 minutes' where session_id = s and payload ->> 'text' = 'elleve minutter';

  t := chase.tick(v_p, pg_temp.h('tok-p29-1'), 59.91045, 10.7509, 5);
  select coalesce(jsonb_agg(m ->> 'text'), '[]') into texts from jsonb_array_elements(t -> 'messages') m;
  assert texts = '["ni minutter"]'::jsonb, 'tick: ' || texts::text;
  v := chase.player_view(v_p, pg_temp.h('tok-p29-1'), s);
  select coalesce(jsonb_agg(m ->> 'text'), '[]') into texts from jsonb_array_elements(v -> 'messages') m;
  assert texts = '["ni minutter"]'::jsonb, 'view: ' || texts::text;
  assert chase.k('message_window_s') = 600 and chase.k('signal_alarm_s') = 60 and chase.k('max_players') = 300, 'only the window changed';
  perform chase._end_session(s);
  raise notice '0029 message window: ok';
end $$;
