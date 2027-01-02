-- Chase — 0028 — «Fortsett» nullstiller klientklokka (ADR-046).
--
-- tick avviser et fix med client_ts <= player_live.last_client_ts som 'stale'. resume_player
-- beholdt verdien fra den gamle enheten, så en ny enhet med klokke bak fikk alt avvist.
-- Det gamle tokenet dør i samme kall, så den gamle enheten kan ikke levere noe etterpå.

set search_path = chase, extensions, public;
set local lock_timeout = '3s';

create or replace function chase.resume_player(
  p_pin              text,
  p_resume_code_hash text,
  p_new_token_hash   text)
returns jsonb
language plpgsql
security definer
set search_path = chase, extensions, public
as $$
declare
  v_p chase.players;
begin
  if coalesce(length(p_new_token_hash), 0) < 32 then
    return jsonb_build_object('ok', false, 'error', 'bad_token');
  end if;
  select p.* into v_p
    from chase.players p join chase.sessions s on s.id = p.session_id
   where s.join_pin = btrim(p_pin) and s.status <> 'ended'
     and p.resume_code_hash = p_resume_code_hash;
  if v_p.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_p.status = 'kicked' then
    return jsonb_build_object('ok', false, 'error', 'kicked');
  end if;
  update chase.players set token_hash = p_new_token_hash, status = 'active' where id = v_p.id;
  update chase.player_live set last_client_ts = null where player_id = v_p.id;
  return jsonb_build_object('ok', true, 'session_id', v_p.session_id, 'player_id', v_p.id,
                            'nickname', v_p.nickname);
end;
$$;
