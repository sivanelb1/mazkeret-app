// Pure key helpers for the staged direct-upload protocol. No network or database access.
export function promotionKeys(albumId,photoId,nonce){
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 if(![albumId,photoId,nonce].every(v=>typeof v==='string'&&uuid.test(v)))throw new Error('Invalid upload identifier');
 const suffix=[albumId,photoId,nonce].map(v=>v.toLowerCase()).join('/');
 return {stagingKey:'direct-staging/'+suffix,finalKey:'photos/'+suffix};
}
export function promotionDecision({ledgerState,reservationState,authorized,finalMatches,stagingMatches}){
 // Never delete a final object on an ambiguous database result.
 if(reservationState==='unknown'||ledgerState==='unknown')return 'retry';
 if(ledgerState==='committed')return reservationState==='ready'&&finalMatches?'clean-staging':'reconcile';
 if(ledgerState==='discarded')return 'reconcile';
 if(ledgerState!=='pending'||reservationState!=='reserved'||!authorized)return 'reconcile';
 if(finalMatches)return 'commit';
 if(stagingMatches)return 'copy';
 return 'wait';
}
