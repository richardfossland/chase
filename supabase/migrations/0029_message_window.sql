-- Chase — 0029 — lærerbeskjeder leveres i 10 minutter (ADR-046).
--
-- tick og player_view tar med beskjeder yngre enn k('message_window_s'). Med 120 s mistet en
-- elev uten dekning et par minutter beskjeden. Hele chase.k fra 0013; bare den verdien er ny.

set search_path = chase, extensions, public;
set local lock_timeout = '3s';

create or replace function chase.k(p_name text)
returns real
language sql
immutable
set search_path = chase, extensions, public
as $$
  select case p_name
    when 'max_players'        then 300
    when 'edge_warn_m'        then 15    -- geofence level 1
    when 'outside_alarm_s'    then 30    -- level 3 after this long outside …
    when 'outside_alarm_m'    then 40    -- … or this far outside
    when 'outside_high_m'     then 100   -- high alarm
    when 'forbidden_margin_m' then 15    -- "possibly inside": within min(acc, this)
    when 'good_acc_m'         then 25    -- distance/active: discard worse fixes
    when 'uncertain_acc_m'    then 50    -- shown as uncertain above this
    when 'max_speed_mps'      then 8     -- distance: discard faster segments
    when 'active_min_mps'     then 1.2
    when 'active_max_mps'     then 7
    when 'segment_reset_s'    then 30    -- gap that restarts the distance anchor
    when 'jitter_min_m'       then 3     -- anchor gate: greatest(this, acc/2)
    when 'still_radius_m'     then 10
    when 'still_alert_s'      then 90
    when 'signal_uncertain_s' then 20
    when 'signal_alarm_s'     then 60
    when 'gather_radius_m'    then 25
    when 'message_window_s'   then 600
  end::real;
$$;
