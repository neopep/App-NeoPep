const {spawnSync}=require('node:child_process');
const tests=[
  "tests/shop-private-catalog-import.test.cjs",
  "tests/production-payment-preservation.test.cjs",
  "tests/shop-installment-demand.test.cjs",
  "tests/shop-installment-demand-concurrency.test.cjs",
  "tests/shop-installment-table.test.cjs",
  "tests/shop-installment-preparatory-production.test.cjs",
  "tests/shop-observed-fees-admin.test.cjs",
  "tests/shop-notices-renewal-production.test.cjs",
  "tests/shop-seller-fee-sync.test.cjs",
  "tests/shop-release-check.test.cjs",
  "tests/shop-discounts.test.cjs",
  "tests/shop-ui.test.cjs",
  "tests/shop-product-share-link.test.cjs"
];
const result=spawnSync(process.execPath,['--test',...tests],{stdio:'inherit'});
if(result.error)throw result.error;
process.exitCode=result.status??1;
