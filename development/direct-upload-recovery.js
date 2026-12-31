// Development-only recovery: never infer failure from a missing object.
export async function recoverPromotion(adapter,id){
 const record=await adapter.inspectRecovery(id);
 if(!record||record.uncertainRead)return 'retry';
 if(record.state==='committed')return 'ready';
 if(record.state!=='pending'||!record.claimToken)return 'skip';
 const final=await adapter.head(record.finalKey);
 if(!final)return 'wait';
 if(final.bytes!==record.bytes||final.mime!==record.mime)return 'review';
 // Adapter must atomically validate the old claim, current authorization,
 // reservation and deletion state; no new COPY or DELETE is issued.
 return await adapter.commitRecovered(record.claimToken,record.finalKey)?'ready':'review';
}
