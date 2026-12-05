-- Close P3 privilege gap: revoke remaining sequence permissions (including UPDATE)
revoke all on sequence public.user_connectors_id_seq from anon, authenticated;
revoke all on sequence public.user_connectors_id_seq from public;
