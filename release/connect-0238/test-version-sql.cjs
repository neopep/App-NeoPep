const assert = require('node:assert/strict');
const {readFileSync, writeFileSync} = require('node:fs');
const {createHash} = require('node:crypto');
const {execFileSync, spawnSync} = require('node:child_process');
const {Client} = require(process.env.NEO_TEST_PG_DRIVER || 'pg');

(async () => {
  const [socket, dir, port] = process.argv.slice(2);
  assert.ok(socket?.startsWith('/tmp/') || socket?.startsWith('/dev/shm/'));
  assert.ok(dir && port);
  const db = new Client({host: socket, port: Number(port), database: 'postgres', user: require('node:os').userInfo().username});
  await db.connect();
  try {
    const prefix = 'release/connect-0238/';
    const signatures = [...readFileSync(prefix+'compatibility.production.preflight.sql','utf8').matchAll(/^ \('([\w.,()]+)'\)/gm)].map(m => m[1]);
    await db.query('CREATE SCHEMA neo_private; CREATE ROLE fixture_dispatch');
    const inventory = [];
    const list = "('0.2.35','0.2.36')";
    const exact = "v = '0.2.36'";
    for (const [index,sig] of signatures.entries()) {
      const clause = index === 0 ? exact : list;
      const count = index < 2 ? 4 : 3;
      const predicate = Array(count).fill(index === 0 ? exact : 'v IN ' + list).join(' AND ');
      await db.query(`CREATE FUNCTION ${sig} RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path TO pg_catalog AS $$ SELECT ${predicate} FROM (VALUES ('0.2.36'::text)) x(v) $$;
        REVOKE EXECUTE ON FUNCTION ${sig} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${sig} TO fixture_dispatch`);
      const {rows:[row]} = await db.query('SELECT pg_get_functiondef($1::regprocedure) definition', [sig]);
      inventory.push({signature:sig, definition:row.definition, fingerprint:createHash('md5').update(row.definition).digest('hex'), edits:[{old:clause,count}]});
    }
    assert.equal(inventory.reduce((total, row) => total + row.edits[0].count, 0), 29);
    const badCount = structuredClone(inventory);
    badCount[0].edits[0].count--;
    writeFileSync(dir+'/inventory.json', JSON.stringify(badCount));
    assert.match(spawnSync('node', [prefix+'generate-version-sql.mjs',dir+'/inventory.json',dir], {encoding:'utf8'}).stderr, /contagem de cláusula divergente/);
    writeFileSync(dir+'/inventory.json', JSON.stringify(inventory));
    execFileSync('node', [prefix+'generate-version-sql.mjs',dir+'/inventory.json', dir]);
    const apply = name => db.query(readFileSync(dir+'/'+name+'.sql','utf8'));
    const snapshot = async () => (await db.query(`SELECT oid::regprocedure::text signature, proowner, proacl, proconfig, prosecdef, md5(pg_get_functiondef(oid)) hash FROM pg_proc WHERE oid = ANY(SELECT x::regprocedure::oid FROM unnest($1::text[]) x) ORDER BY 1`, [signatures])).rows;
    const initial = await snapshot();
    const check = async (phase, baseline) => {
      const current = await snapshot();
      current.forEach(({hash,...metadata},index) => {
        const {hash:oldHash,...oldMetadata} = baseline[index];
        assert.deepEqual(metadata,oldMetadata);
        assert.notEqual(hash,oldHash);
      });
      const defs = (await db.query('SELECT pg_get_functiondef(x::regprocedure) definition FROM unnest($1::text[]) x',[signatures])).rows;
      defs.forEach(({definition}, index) => {
        assert.match(definition, /0\.2\.36.*0\.2\.37/);
        assert.equal(definition.split("'0.2.37'").length - 1, inventory[index].edits[0].count);
        assert.equal(definition.split("'0.2.38'").length - 1, phase === 38 ? inventory[index].edits[0].count : 0);
      });
    };
    await assert.rejects(apply('0238.candidate'), /Unexpected fingerprint/);
    await db.query('ROLLBACK');
    const last = inventory.at(-1);
    await db.query(last.definition.replace('SELECT ', 'SELECT true AND '));
    const drift = await snapshot();
    await assert.rejects(apply('0237.candidate'), /Unexpected fingerprint/);
    await db.query('ROLLBACK');
    assert.deepEqual(await snapshot(),drift);
    await db.query(last.definition);
    await apply('0237.candidate');
    await check(37,initial);
    const v37 = await snapshot();
    await apply('0237.candidate');
    assert.deepEqual(await snapshot(),v37);
    await apply('0238.candidate');
    await check(38,v37);
    await apply('0238.rollback');
    assert.deepEqual(await snapshot(),v37);
    await apply('0237.rollback');
    assert.deepEqual(await snapshot(),initial);
    console.log('PostgreSQL: nove funções sintéticas; fase fora de ordem rejeitada; drift aborta atomicamente; idempotência; ACL, owner, SECURITY DEFINER e search_path preservados; reversão em duas fases.');
  } finally { await db.end(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
