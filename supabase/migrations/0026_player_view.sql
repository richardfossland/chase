-- Chase — 0026 — elevens skjerm uten posisjon (ADR-043).
--
-- chase.tick krever en fersk posisjon, så en telefon uten GPS (gymsal, tunnel, avslått
-- posisjon) fikk verken pustepause, samling eller premier. chase.player_view gir samme
-- svarform som tick, men uten alt som regnes ut fra hvor eleven står.
--
-- Sikkerhet (regel 4): funksjonen er ikke et livstegn. Den skriver aldri til player_live,
-- players.last_tick_at eller alarms, så signaltap-varselet kommer akkurat som før, og et
-- «utenfor»-varsel ryddes bare av en ekte posisjon. «safety» er siste kjente tilstand.
--
-- Låser: ingen egen radlås. _advance tar sine i vanlig rekkefølge (ADR-025), som fra
-- host_snapshot.

set search_path = chase, extensions, public;
set local lock_timeout = '3s';

create or replace function chase.player_view(p_player uuid, p_token_hash text, p_session uuid)
returns jsonb
language plpgsql
security definer
set search_path = chase, extensions, public
as $$
declare
  v_now     timestamptz := now();
  v_p       chase.players;
  v_s       chase.sessions;
  v_l       chase.player_live;
  v_st      chase.player_stats;
  v_adv     jsonb;
  v_round   jsonb;
  v_rm      jsonb;
  v_mode    text;
  v_in_play boolean;
  v_rel     timestamptz;
  v_tag     jsonb;
  v_posts   jsonb;
  v_summary jsonb;
  v_sos     jsonb;
  v_msgs    jsonb;
  v_r       jsonb;
begin
  select * into v_p from chase.players where id = p_player and token_hash = p_token_hash;
  if v_p.id is null then
    return jsonb_build_object('ok', false, 'error', 'auth');
  end if;
  if v_p.session_id is distinct from p_session then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_p.status <> 'active' then
    return jsonb_build_object('ok', false, 'error', v_p.status);
  end if;

  v_adv := chase._advance(p_session);
  select * into v_s from chase.sessions where id = p_session;
  if v_s.status = 'ended' then
    return jsonb_build_object('ok', false, 'error', 'ended');
  end if;
  -- Read after _advance: a new round deals roles and moves round points.
  select * into v_p from chase.players where id = p_player;
  select * into v_l from chase.player_live where player_id = p_player;
  select * into v_st from chase.player_stats where player_id = p_player;
  v_round := chase._round_view(v_s);
  v_mode := case when v_s.round_idx >= 0 then v_s.plan -> 'rounds' -> v_s.round_idx ->> 'mode' end;
  v_in_play := v_s.status in ('live', 'paused');

  if v_in_play and v_mode = 'posts' then
    select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'pos', chase._latlng(o.pos), 'value', o.value,
                                                 'kind', o.kind, 'radius_m', o.radius_m, 'expires_at', o.expires_at)
                              order by o.spawned_at), '[]')
      into v_posts
      from chase.posts o
     where o.session_id = v_s.id and o.round_idx = v_s.round_idx and o.claimed_by is null
       and o.pos is not null and (o.expires_at is null or o.expires_at > v_now);
  end if;

  -- My role, my code and the counts. Nothing about where anybody is.
  v_rm := chase._round_mode(p_session);
  if v_rm ->> 'mode' = 'tag' then
    v_tag := jsonb_build_object(
      'variant', v_rm ->> 'variant',
      'code', case when v_p.role in ('prey', 'hunter') then v_p.catch_code end,
      'immune_until', case when v_p.immune_until > v_now then v_p.immune_until end,
      'role_changed_at', v_p.role_changed_at,
      'hunters', (select count(*) from chase.players where session_id = p_session and role = 'hunter' and status = 'active'),
      'prey', (select count(*) from chase.players where session_id = p_session and role = 'prey' and status = 'active'));
    if chase._is_fox(p_session) then
      v_tag := v_tag || '{"fox":true}'::jsonb;
    end if;
    if v_rm ->> 'variant' = 'hide' then
      select (r.state -> 'hide' ->> 'release_at')::timestamptz into v_rel
        from chase.rounds r where r.session_id = p_session and r.idx = v_s.round_idx;
      v_tag := v_tag || jsonb_build_object('hide', jsonb_build_object(
        'release_at', v_rel,
        'released', chase._hide_released(v_rel, coalesce(v_s.frozen_at, v_now)),
        'cooldown_s', chase.kv('cooldown_s')::int));
    end if;
  end if;

  if v_s.status in ('breather', 'gathering') and v_s.round_idx >= 0
     and exists (select 1 from chase.rounds r where r.session_id = v_s.id and r.idx = v_s.round_idx
                 and r.ended_at is not null) then
    v_summary := jsonb_build_object(
      'round', v_s.round_idx,
      'points', v_st.round_points, 'posts', v_st.round_posts,
      'distance_m', round(v_st.round_distance_m), 'active_s', floor(v_st.round_active_s),
      'move_pts', v_st.round_move_pts, 'badges', to_jsonb(v_st.round_badges));
  end if;

  select jsonb_build_object('id', a.id, 'acked', a.acked_at is not null)
    into v_sos from chase.alarms a
   where a.player_id = p_player and a.kind = 'sos'
     and (a.acked_at is null or a.acked_at > v_now - interval '60 seconds')
   order by a.created_at desc limit 1;

  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'at', e.at, 'text', e.payload ->> 'text',
                                               'private', e.target_player_id is not null) order by e.at), '[]')
    into v_msgs
    from chase.events e
   where e.session_id = v_s.id and e.type = 'message'
     and e.at > v_now - make_interval(secs => chase.k('message_window_s'))
     and (e.target_player_id is null or e.target_player_id = p_player);

  v_r := jsonb_build_object(
    'ok', true,
    'server_now', v_now,
    'session_id', v_s.id,
    'status', v_s.status,
    'round_idx', v_s.round_idx,
    'round_started_at', v_s.round_started_at,
    'round', v_round,
    'role', v_p.role,
    'stats', jsonb_build_object('points', v_st.points, 'distance_m', round(v_st.distance_m::numeric, 1),
                                'active_s', floor(v_st.active_s), 'posts', v_st.posts,
                                'round_points', v_st.round_points, 'badges', to_jsonb(v_st.badges),
                                'steps', coalesce(v_l.steps, 0), 'best_streak_s', coalesce(v_st.best_streak_s, 0)),
    'posts', v_posts,
    'claim', null,
    'claimed', null,
    'lost', false,
    'new_badges', '[]'::jsonb,
    'summary', v_summary,
    'safety', jsonb_build_object('geofence', coalesce(v_l.geofence_state, 0), 'forbidden', coalesce(v_l.in_forbidden, false),
                                 'outside_m', round(coalesce(v_l.outside_m, 0)::numeric, 1), 'uncertain', true),
    'hint_all', coalesce((v_adv ->> 'changed')::boolean, false) or coalesce((v_adv ->> 'golden')::boolean, false),
    'sos', v_sos,
    -- No distance and no auto check-in: the teacher ticks the pupil off.
    'gather', case when v_s.status = 'gathering' then jsonb_build_object(
      'assembly', chase._latlng(v_s.assembly_point), 'distance_m', null, 'checked_in', v_p.checked_in_at is not null) end,
    'messages', v_msgs,
    'voice', coalesce((v_s.settings ->> 'voice') = 'true', false));

  if v_tag is not null then
    v_r := v_r || jsonb_build_object('tag', v_tag);
  end if;
  if v_s.status = 'ceremony' then
    v_r := v_r || jsonb_build_object('ceremony', chase._ceremony_view(p_session, p_player));
  elsif v_p.team_id is not null then      -- dealing a team stays with tick, which holds the player row
    v_r := v_r || chase._team_tick(p_player, p_session);
  end if;
  return v_r || chase._relay_tick(p_player, p_session);
end;
$$;

-- ───────────────────────── privileges ─────────────────────────

revoke execute on all functions in schema chase from public, anon, authenticated;
grant execute on all functions in schema chase to service_role;

notify pgrst, 'reload schema';
