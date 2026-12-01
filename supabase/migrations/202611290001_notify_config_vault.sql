-- Configurazione delle notifiche letta dal Vault di Supabase (chiavi VAPID, segreto di chiamata, contatto).
-- I valori NON stanno in questo file: si inseriscono nel Vault con vault.create_secret(...) con questi nomi:
-- NOTIFY_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
-- La funzione pick-change-notify usa prima le variabili d'ambiente della funzione e, se mancano, queste.
create or replace function public.get_notify_config() returns jsonb language sql security definer set search_path = public, vault as $$
  select coalesce(jsonb_object_agg(name, decrypted_secret), '{}'::jsonb)
  from vault.decrypted_secrets
  where name in ('NOTIFY_SECRET', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT')
$$;
revoke all on function public.get_notify_config() from public, anon, authenticated;
grant execute on function public.get_notify_config() to service_role;
