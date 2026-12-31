-- Draft server-only atomic reservation; not enabled in production.
create function private.reserve_direct_promotion(p uuid,a uuid,u uuid,n uuid,b bigint,t text,m text)
returns bigint language plpgsql security invoker set search_path='' as $fn$
declare suffix text; k text; used bigint;
begin
 if p is null or a is null or u is null or n is null or t is null or t not in ('original','thumbnail') or m is null or length(m)>100 then raise exception 'Invalid upload'; end if;
 perform 1 from public.albums where id=a and deleted_at is null for update;
 if not found then raise exception 'Album unavailable'; end if;
 if exists(select 1 from public.account_deletion_requests where user_id=u and cleanup_started_at is not null) then raise exception 'Account unavailable'; end if;
 perform 1 from public.photos where id=p and album_id=a and uploader_id=u and deleted_at is null for update;
 if not found then raise exception 'Photo unavailable'; end if;
 perform 1 from public.album_members where album_id=a and user_id=u for share;
 if not found then raise exception 'Not member'; end if;
 suffix:=a::text||'/'||p::text||'/'||n::text;
 k:='photos/'||suffix;
 used:=public.r2_reserve(k,p,a,u,b,t);
 insert into private.direct_upload_promotions(staging_key,final_key,photo_id,album_id,uploader_id,bytes,mime_type)
 values('direct-staging/'||suffix,k,p,a,u,b,m);
 return used;
end $fn$;
revoke all on function private.reserve_direct_promotion(uuid,uuid,uuid,uuid,bigint,text,text) from public,anon,authenticated;
