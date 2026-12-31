-- Run inside the draft ledger creation transaction before ROLLBACK.
do $test$
declare
 k text := 'direct-staging/test';
 a uuid := gen_random_uuid();
 b uuid := gen_random_uuid();
begin
 insert into private.direct_upload_promotions(staging_key,final_key,photo_id,album_id,uploader_id,bytes,mime_type) values(k,'photos/test',a,a,a,10,'image/jpeg');
 if not private.claim_direct_promotion(k,a) then raise exception 'claim failed'; end if;
 if private.claim_direct_promotion(k,b) then raise exception 'double claim'; end if;
 if private.release_direct_promotion(k,b) then raise exception 'wrong token'; end if;
 if not private.release_direct_promotion(k,a) then raise exception 'release failed'; end if;
 if not private.claim_direct_promotion(k,b) then raise exception 'reclaim failed'; end if;
 if not private.mark_direct_promotion_uncertain(k,b) then raise exception 'mark failed'; end if;
 if private.release_direct_promotion(k,b) then raise exception 'unsafe release'; end if;
 if private.commit_direct_promotion(k,b) then raise exception 'unauthorized commit'; end if;
 if has_table_privilege('authenticated','private.direct_upload_promotions','SELECT') or has_function_privilege('anon','private.claim_direct_promotion(text,uuid)','EXECUTE') then raise exception 'public access'; end if;
end $test$;
select '9 checks passed' as result;
