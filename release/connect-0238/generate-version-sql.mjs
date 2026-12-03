import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const [inventoryFile, output] = process.argv.slice(2);
assert.ok(inventoryFile && output, 'Informe o inventário privado revisado e o diretório de saída.');
const inventory = JSON.parse(await readFile(inventoryFile, 'utf8'));
const preflight = await readFile(new URL('./compatibility.production.preflight.sql', import.meta.url), 'utf8');
const signatures = [...preflight.matchAll(/^ \('([\w.,()]+)'\)/gm)].map(match => match[1]);
assert.equal(signatures.length, 9);
assert.deepEqual(inventory.map(row => row.signature).sort(), signatures.sort());
const hash = value => createHash('md5').update(value).digest('hex');
const countIn = (source, clause) => source.split(clause).length - 1;
const anchor = "'0.2.36'";
const states = inventory.map(({signature, definition, fingerprint, edits}) => {
  assert.equal(hash(definition), fingerprint, signature);
  assert.match(definition, /^CREATE OR REPLACE FUNCTION /);
  assert.ok(!/'0\.2\.3[78]'/.test(definition), signature);
  const clauses = edits.map(edit => {
    const {old, count} = typeof edit === 'string' ? {old: edit, count: 1} : edit;
    assert.ok(typeof old === 'string' && old.length > 0 && Number.isSafeInteger(count) && count > 0);
    assert.equal(countIn(definition, old), count, signature + ' contagem de cláusula divergente');
    // Edit only a reviewed literal version list or single-version comparison.
    if (/^\(\s*'0\.2\.\d+'(?:\s*,\s*'0\.2\.\d+')*\s*\)$/.test(old)) {
      assert.match(old, /'0\.2\.36'\s*\)$/);
      return {old, count, expand: suffix => old.replace(anchor, anchor + suffix)};
    }
    const match = /^([a-z_][a-z_0-9]*(?:\.[a-z_][a-z_0-9]*)*)\s*=\s*'0\.2\.36'$/i.exec(old);
    assert.ok(match, signature + ' cláusula fora dos formatos aceitos');
    return {old, count, expand: suffix => match[1] + ' IN (' + anchor + suffix + ')'};
  });
  assert.equal(new Set(clauses.map(({old}) => old)).size, edits.length, signature);
  const levels = ['', ", '0.2.37'", ", '0.2.37', '0.2.38'"];
  const definitions = levels.map(suffix => clauses.reduce((source, clause) => {
    assert.equal(countIn(source, clause.old), clause.count, signature + ' cláusulas sobrepostas');
    return suffix ? source.replaceAll(clause.old, clause.expand(suffix)) : source;
  }, definition));
  return {signature, hashes: definitions.map(hash), clauses, levels, definitions};
});
assert.ok(states.some(row => row.clauses.length), 'Nenhuma alteração revisada.');

function render(from, to) {
  const plan = states.map(({signature, hashes, clauses, levels}) => ({
    signature,
    before: hashes[from],
    after: hashes[to],
    edits: clauses.map(({old, expand, count}) => ({
      count,
      old: from ? expand(levels[from]) : old,
      new: to ? expand(levels[to]) : old
    }))
  }));
  for (const [index, item] of plan.entries()) {
    const state = states[index];
    let definition = state.definitions[from];
    for (const edit of item.edits) {
      assert.equal(countIn(definition, edit.old), edit.count, item.signature + ' contagem divergente na transição');
      definition = definition.replaceAll(edit.old, edit.new);
    }
    assert.equal(hash(definition), item.after, item.signature + ' transição não reversível');
  }
  const manifest = JSON.stringify(plan, null, 2);
  assert.ok(!manifest.includes('$plan$') && !manifest.includes('$migration$'));
  return `-- Derived from a reviewed baseline. Apply only during an exclusive migration window.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;
DO $migration$
DECLARE
  item jsonb;
  edit jsonb;
  original text;
  patched text;
  target regprocedure;
  plan jsonb := $plan$
${manifest}
$plan$::jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(20380237);
  FOR item IN SELECT jsonb_array_elements(plan) LOOP
    target := (item->>'signature')::regprocedure;
    original := pg_get_functiondef(target);
    IF md5(original) = item->>'after' THEN CONTINUE; END IF;
    IF md5(original) IS DISTINCT FROM item->>'before' THEN
      RAISE EXCEPTION 'Unexpected fingerprint for %', item->>'signature';
    END IF;
    patched := original;
    FOR edit IN SELECT jsonb_array_elements(item->'edits') LOOP
      IF cardinality(string_to_array(patched, edit->>'old')) - 1 <> (edit->>'count')::integer THEN
        RAISE EXCEPTION 'Unexpected clause for %', item->>'signature';
      END IF;
      patched := replace(patched, edit->>'old', edit->>'new');
    END LOOP;
    IF md5(patched) IS DISTINCT FROM item->>'after' THEN
      RAISE EXCEPTION 'Unexpected candidate fingerprint for %', item->>'signature';
    END IF;
    EXECUTE patched;
    IF md5(pg_get_functiondef(target)) IS DISTINCT FROM item->>'after' THEN
      RAISE EXCEPTION 'Unexpected installed fingerprint for %', item->>'signature';
    END IF;
  END LOOP;
END;
$migration$;
COMMIT;
`;
}

const outputs = [
  ['0237.candidate', 0, 1], ['0237.rollback', 1, 0],
  ['0238.candidate', 1, 2], ['0238.rollback', 2, 1]
].map(([name, from, to]) => [name, render(from, to)]);
await Promise.all(outputs.map(([name, sql]) => writeFile(join(output, name + '.sql'), sql, {flag: 'wx', mode: 0o600})));
