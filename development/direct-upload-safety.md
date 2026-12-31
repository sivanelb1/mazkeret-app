# Direct upload rollout gate

Keep both feature flags disabled until all deletion paths are covered. A signed PUT is a bearer capability and cannot be revoked by deleting its object. The staged direct keys have a fixed 120-second signing window; the proposed one-hour deletion quarantine also allows time for in-flight requests. This is not a proof of a maximum transfer duration.

Live database inspection: claim_photo_purge and claim_account_cleanup currently block reserved objects only. account_cleanup_media_batch returns non-reserved objects; photo purge returns all keys after claim. Both must exclude or block young direct keys before any R2 DELETE, including cron and album deletion. The existing stale upload job runs after one hour. Audit all other deletion paths and test concurrent finish/delete and late PUT before rollout. Prefer a separate staging key and lifecycle cleanup if transfer duration cannot be bounded. No production schema or function changes in this step.
