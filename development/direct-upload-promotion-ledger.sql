-- Draft only: durable ledger for server-side promotion of direct uploads.
-- Apply only after integrating the worker and reviewing all cleanup paths.
begin;
create table private.direct_upload_promotions (
  staging_key text primary key,
  final_key text not null unique,
  photo_id uuid not null,
  album_id uuid not null,
  uploader_id uuid not null,
  bytes bigint not null check (bytes between 1 and 50000000),
  mime_type text not null,
  state text not null default 'pending' check (state in ('pending','committed','discarded')),
  created_at timestamptz not null default now(),
  claim_token uuid,
  claimed_at timestamptz,
  uncertain_at timestamptz,
  check (uncertain_at is null or claim_token is not null),
  check ((claim_token is null) = (claimed_at is null)),
  check (staging_key like 'direct-staging/%'),
  check (final_key like 'photos/%'),
  check (staging_key <> final_key)
);
alter table private.direct_upload_promotions enable row level security;
revoke all on private.direct_upload_promotions from public, anon, authenticated;
-- No cascading foreign keys: the cleanup ledger must survive photo/account deletion.
-- Claims do not expire automatically: a timed-out network copy can still complete.
-- Recovery must inspect the final object and explicitly resolve the old claim.
create function private.claim_direct_promotion(k text, token uuid)
returns boolean language plpgsql security invoker set search_path = '' as $fn$
begin
 update private.direct_upload_promotions
 set claim_token=token, claimed_at=now()
 where staging_key=k and state='pending' and claim_token is null and token is not null;
 return found;
end $fn$;
create function private.release_direct_promotion(k text, token uuid)
returns boolean language plpgsql security invoker set search_path = '' as $fn$
begin
 update private.direct_upload_promotions
 set claim_token=null, claimed_at=null, uncertain_at=null
 where staging_key=k and claim_token=token and uncertain_at is null;
 return found;
end $fn$;
revoke all on function private.claim_direct_promotion(text,uuid) from public,anon,authenticated;
revoke all on function private.release_direct_promotion(text,uuid) from public,anon,authenticated;
create function private.mark_direct_promotion_uncertain(k text, token uuid)
returns boolean language plpgsql security invoker set search_path = '' as $fn$
begin
 update private.direct_upload_promotions set uncertain_at=coalesce(uncertain_at,now())
 where staging_key=k and claim_token=token and state='pending';
 return found;
end $fn$;
revoke all on function private.mark_direct_promotion_uncertain(text,uuid) from public,anon,authenticated;
-- Recovery must not clear an uncertain claim solely because a HEAD returns 404.
-- A late copy can still arrive. Only a verified completed copy may proceed to
-- atomic commit; otherwise retain the claim for reconciliation.
-- Finalization draft: caller must have verified the R2 object by HEAD.
-- All purge paths must honor the same ledger claim before this is deployed.
create function private.commit_direct_promotion(k text, token uuid)
returns boolean language plpgsql security invoker set search_path = '' as $fn$
declare
 v private.direct_upload_promotions%rowtype;
begin
 select * into v from private.direct_upload_promotions
 where staging_key=k and claim_token=token and state='pending' for update;
 if not found then return false; end if;
 perform 1 from public.albums where id=v.album_id and deleted_at is null for update;
 if not found then return false; end if;
 perform 1 from public.photos where id=v.photo_id and album_id=v.album_id
 and uploader_id=v.uploader_id and deleted_at is null for update;
 if not found then return false; end if;
 perform 1 from public.album_members where album_id=v.album_id and user_id=v.uploader_id for share;
 if not found then return false; end if;
 update public.r2_objects set state='ready'
 where object_key=v.final_key and photo_id=v.photo_id and album_id=v.album_id
 and uploader_id=v.uploader_id and bytes=v.bytes and state='reserved';
 if not found then return false; end if;
 update private.direct_upload_promotions set state='committed',claim_token=null,
 claimed_at=null,uncertain_at=null where staging_key=k;
 return true;
end $fn$;
revoke all on function private.commit_direct_promotion(text,uuid) from public,anon,authenticated;
commit;
