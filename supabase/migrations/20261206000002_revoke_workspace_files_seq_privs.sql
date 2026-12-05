-- Close P3-b privilege gap: revoke remaining sequence permissions (including UPDATE)
revoke all on sequence public.workspace_files_id_seq from anon, authenticated;
revoke all on sequence public.workspace_files_id_seq from public;
