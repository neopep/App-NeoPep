import {syncInstallmentBatch} from '../shop-installment-admin/installment-sync.ts';
export {productionInstallmentConfig} from '../shop-installment-admin/installment-sync.ts';

export function syncInstallments(admin:any,environment:'production',manual=false,fetcher=fetch){
 if(environment!=='production')throw Error('configuration_pending');
 return syncInstallmentBatch(admin,manual,fetcher);
}
