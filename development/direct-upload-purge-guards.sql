-- Draft: requires atomic reservation/ledger creation and complete deletion audit.
CREATE OR REPLACE FUNCTION public.account_cleanup_media_batch(u uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
select jsonb_build_object(
'r2',coalesce((select jsonb_agg(to_jsonb(q)) from (select r.object_key,r.album_id from public.r2_objects r join private.account_cleanup_albums a on a.album_id=r.album_id where a.user_id=u and r.state<>'reserved' and not exists(select 1 from private.direct_upload_promotions d where d.final_key=r.object_key and d.state='pending') order by r.object_key limit 25) q),'[]'::jsonb),
'legacy',coalesce((select jsonb_agg(q.name) from (select o.name from storage.objects o join private.account_cleanup_albums a on split_part(o.name,'/',1)=a.album_id::text where a.user_id=u and o.bucket_id='mazkeret-private' order by o.name limit 25) q),'[]'::jsonb))
where exists(select 1 from public.account_deletion_requests where user_id=u and cleanup_started_at is not null)
$function$;

CREATE OR REPLACE FUNCTION public.claim_account_cleanup(u uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r public.account_deletion_requests%rowtype;
begin
select * into r from public.account_deletion_requests where user_id=u for update;
if not found or r.verified_at is null or (r.cleanup_started_at is null and r.verified_at<now()-interval '10 minutes') then raise exception 'Verification required'; end if;
perform 1 from public.albums where owner_id=u order by id for update;
if exists(select 1 from public.albums a join public.album_members m on m.album_id=a.id where a.owner_id=u and m.user_id<>u) then raise exception 'Transfer required'; end if;
if exists(select 1 from public.r2_objects o join public.albums a on a.id=o.album_id where a.owner_id=u and o.state='reserved') then raise exception 'Upload pending'; end if;
if exists(select 1 from private.direct_upload_promotions d join public.albums a on a.id=d.album_id where a.owner_id=u and d.state='pending') then raise exception 'Upload pending'; end if;
insert into private.account_cleanup_albums(album_id,user_id) select id,u from public.albums where owner_id=u on conflict do nothing;
update public.account_deletion_requests set cleanup_started_at=coalesce(cleanup_started_at,now()) where user_id=u;
return jsonb_build_object('albums',coalesce((select jsonb_agg(album_id) from private.account_cleanup_albums where user_id=u),'[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.claim_photo_purge(p uuid, u uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r public.photos%rowtype;
begin
select * into r from public.photos x where x.id=p and x.deleted_at is not null and exists(select 1 from public.albums a where a.id=x.album_id and (a.owner_id=u or (x.uploader_id=u and exists(select 1 from public.album_members m where m.album_id=a.id and m.user_id=u)))) for update;
if not found then raise exception 'Forbidden'; end if;
if exists(select 1 from public.r2_objects where photo_id=p and state='reserved') then raise exception 'Upload pending'; end if;
if exists(select 1 from private.direct_upload_promotions d where d.photo_id=p and d.state='pending') then raise exception 'Upload pending'; end if;
update public.photos set purge_started_at=coalesce(purge_started_at,now()) where id=p;
return jsonb_build_object('r2',coalesce((select jsonb_agg(object_key) from public.r2_objects where photo_id=p),'[]'::jsonb),'legacy',coalesce((select jsonb_agg(name) from storage.objects where bucket_id='mazkeret-private' and name in (r.storage_path,r.thumbnail_path)),'[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.stale_upload_jobs(token text)
 RETURNS TABLE(object_key text, bytes bigint)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ select r.object_key,r.bytes from public.r2_objects r where not exists(select 1 from private.direct_upload_promotions d where d.final_key=r.object_key and d.state='pending') and r.state='reserved' and r.created_at<now()-interval '1 hour' and exists(select 1 from vault.decrypted_secrets s where s.name='mazkeret_trash_cron_token' and s.decrypted_secret=token) order by r.created_at limit 20 $function$;

