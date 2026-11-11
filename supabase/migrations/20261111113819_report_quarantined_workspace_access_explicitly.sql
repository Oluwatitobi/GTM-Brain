create or replace function public.get_active_gtm_brain_state()
returns text language plpgsql stable security definer set search_path='' as $function$
begin
if auth.uid() is null then return 'signed_out'; end if;
if public.gtm_workspace_is_quarantined() then
 raise exception 'Your workspace is preserved under privacy review because content overlap was reported. No saved work has been deleted. Account access must be reviewed before this workspace can reopen.'
 using errcode='42501';
end if;
if exists(select 1 from public.gtm_active_brains where user_id=auth.uid()) then return 'ready'; end if;
if exists(select 1 from public.gtm_brains where user_id=auth.uid()) then return 'ownership_review'; end if;
return 'empty';
end
$function$;
revoke all on function public.get_active_gtm_brain_state() from public,anon;
grant execute on function public.get_active_gtm_brain_state() to authenticated;
