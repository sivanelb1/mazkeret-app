// Development-only integration of storage and database ports.
// The database port is intentionally server-only and must implement the SQL contract.
import {promoteUpload} from './direct-upload-worker.js';
import {recoverPromotion} from './direct-upload-recovery.js';
import {createPromotionStorage} from './direct-upload-r2-adapter.js';
export function createPromotionService(db,s3,bucket,commands){
 const storage=createPromotionStorage(s3,bucket,commands);
 const adapter={
  ...storage,
  claim:id=>db.claim(id),
  inspect:claim=>db.inspect(claim),
  authorizeCopy:claim=>db.authorizeCopy(claim),
  reserveWrite:claim=>db.reserveWrite(claim),
  commit:claim=>db.commit(claim),
  release:claim=>db.release(claim),
  markUncertain:claim=>db.markUncertain(claim),
  inspectRecovery:id=>db.inspectRecovery(id),
  commitRecovered:(token,key)=>db.commitRecovered(token,key)
 };
 return {promote:id=>promoteUpload(adapter,id),recover:id=>recoverPromotion(adapter,id)};
}
