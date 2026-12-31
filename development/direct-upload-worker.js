// Development-only orchestration. Adapter must implement durable exclusive claims,
// authorization checks and atomic database commit; no production adapter is wired.
export async function promoteUpload(adapter,id){
 const claim=await adapter.claim(id);
 if(!claim)return {state:'busy'};
 let uncertainCopy=false;
 try{
  const record=await adapter.inspect(claim);
  if(!record||record.uncertain)return {state:'retry'};
  if(record.committed)return {state:'ready'};
  if(!record.authorized||!record.reserved)return {state:'reconcile'};
  const matches=h=>h&&h.bytes===record.bytes&&h.mime===record.mime;
  let final=await adapter.head(record.finalKey);
  if(final&&!matches(final))return {state:'reconcile'};
  if(!final){
   const staging=await adapter.head(record.stagingKey);
   if(!matches(staging))return {state:'pending'};
   if(!await adapter.authorizeCopy(claim))return {state:'reconcile'};
   if(!await adapter.reserveWrite(claim))return {state:'quota'};
   // A failed/ambiguous copy is retried by inspecting the same final key.
   uncertainCopy=true;
   await adapter.copy(record.stagingKey,record.finalKey,staging.etag);
   uncertainCopy=false;
   final=await adapter.head(record.finalKey);
   if(!matches(final))return {state:'retry'};
  }
  // Must atomically check claim, membership, photo/album state and reservation.
  if(!await adapter.commit(claim))return {state:'reconcile'};
  // Leave staging cleanup to lifecycle; never delete final objects here.
  return {state:'ready'};
 }finally{if(!uncertainCopy)await adapter.release(claim);else await adapter.markUncertain(claim);}
}
