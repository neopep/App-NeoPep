const {spawnSync}=require('node:child_process');
const result=spawnSync(process.execPath,['--test',...[
  "tests/registration-checkout-fixture.test.cjs",
  "tests/admin-ui.test.cjs",
  "tests/arrival.test.cjs",
  "tests/privacy-preferences.test.cjs",
  "tests/vial-cover-regression.test.cjs",
  "tests/shop-ui.test.cjs",
  "tests/private-inventory-backup.test.cjs"
]],{stdio:'inherit'});
if(result.error)throw result.error;
process.exitCode=result.status??1;
