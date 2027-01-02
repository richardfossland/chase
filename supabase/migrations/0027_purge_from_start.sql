-- Chase — 0027 — forlatte økter regnes fra start, ikke fra opprettelse (ADR-046).
--
-- _purge_expired_base (0002, omdøpt i 0010) avsluttet alt 4 t etter created_at. En økt laget
-- kvelden før eller tidlig om morgenen ble da avsluttet midt i timen.
--   * startet (har en runde): 4 t etter at første runde startet,
--   * aldri startet: 4 t etter at første elev ble med, og senest 24 t etter opprettelsen.
-- Selve slettingen (_end_session, 24 t etter øktslutt, løse posisjoner) er uendret.

set search_path = chase, extensions, public;
set local lock_timeout = '3s';

create or replace function chase._purge_expired_base()
returns jsonb
language plpgsql
security definer
set search_path = chase, extensions, public
as $$
declare
  v_id      uuid;
  v_ended   int := 0;
  v_deleted int := 0;
  v_stray   int := 0;
begin
  for v_id in
    select s.id from chase.sessions s
     where s.status <> 'ended'
       and (exists (select 1 from chase.rounds r
                     where r.session_id = s.id and r.started_at < now() - interval '4 hours')
         or (not exists (select 1 from chase.rounds r
                          where r.session_id = s.id and r.started_at is not null)
             and (s.created_at < now() - interval '24 hours'
               or exists (select 1 from chase.players p
                           where p.session_id = s.id and p.joined_at < now() - interval '4 hours'))))
  loop
    perform chase._end_session(v_id);
    v_ended := v_ended + 1;
  end loop;

  with d as (delete from chase.sessions where status = 'ended' and ended_at < now() - interval '24 hours' returning 1)
  select count(*) into v_deleted from d;

  with d as (
    delete from chase.player_live l using chase.sessions s
     where s.id = l.session_id and s.status = 'ended' returning 1)
  select count(*) into v_stray from d;

  return jsonb_build_object('ended', v_ended, 'deleted', v_deleted, 'stray_positions', v_stray);
end;
$$;
