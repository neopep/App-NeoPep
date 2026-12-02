// Local evidence runner. External provider checks are read-only and opt-in.
// No campaign operations, login automation, SQL execution or deployment.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const mode = process.argv[2] ?? 'local';

function run(label, command, args, env = process.env) {
  console.log('\n' + label);
  const result = spawnSync(command, args, {cwd: root, stdio: 'inherit', env});
  return {label, status: result.status ?? 1};
}

function input(name, pattern) {
  const value = process.env[name];
  if (!value || !pattern.test(value)) throw Error('Missing or invalid ' + name);
  return value;
}

async function evidence(url, token) {
  const response = await fetch(url, {
    redirect: 'error', signal: AbortSignal.timeout(15_000),
    headers: {Authorization: 'Bearer ' + token}
  });
  if (!response.ok) throw Error(new URL(url).hostname + ' HTTP ' + response.status);
  return response.json();
}

if (mode === 'local') {
  const steps = [
    ['Build', 'npm', ['run', 'build']],
    ['Check', 'npm', ['run', 'check']],
    ['MCP', 'npm', ['--prefix', 'integrations/campaign-mcp', 'test']],
    ['Aplicativo', 'npm', ['test']],
    ['MP4 convertido', process.execPath, ['release/connect-ai/central-20261201/prove-converted-video.mjs']],
    ...['campaign-central', 'connect-ai-consent', 'connect-ai-app-operation', 'campaign-editor', 'campaign-product-selector'].map(name =>
      [name, process.execPath, ['tests/' + name + '-browser.cjs']])
  ];
  const results = steps.map(step => run(...step));
  console.log(JSON.stringify(results, null, 2));
  process.exitCode = results.some(result => result.status !== 0) ? 1 : 0;
} else if (mode === 'postgres-race') {
  process.exitCode = run('Concorrência em PostgreSQL descartável', process.execPath,
    ['--test', 'integrations/campaign-mcp/tests/production-app-operation.test.mjs'],
    {...process.env, NEO_LOCAL_POSTGRES_RACE: '1'}).status;
} else if (mode === 'providers') {
  const account = input('NEO_CF_ACCOUNT', /^[a-f0-9]{32}$/);
  const script = input('NEO_CF_WORKER', /^[a-z0-9-]+$/);
  const version = input('NEO_CF_VERSION', /^[a-f0-9-]{36}$/);
  const deployment = input('NEO_VERCEL_DEPLOYMENT', /^dpl_[A-Za-z0-9]+$/);
  const project = input('NEO_SUPABASE_PROJECT', /^[a-z]{20}$/);
  const expectedSha = input('NEO_EXPECTED_SHA', /^[a-f0-9]{40}$/);
  const vercelTeam = process.env.NEO_VERCEL_TEAM
    ? '?teamId=' + encodeURIComponent(input('NEO_VERCEL_TEAM', /^team_[A-Za-z0-9]+$/)) : '';
  const results = await Promise.allSettled([
    evidence(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/${script}/versions/${version}`,
      input('NEO_CF_READ_TOKEN', /^\S+$/)).then(({success, result}) => {
      if (!success || result?.id !== version) throw Error('Cloudflare version mismatch');
      return {provider: 'Cloudflare', version: result.id};
    }),
    evidence(`https://api.vercel.com/v13/deployments/${deployment}${vercelTeam}`,
      input('NEO_VERCEL_READ_TOKEN', /^\S+$/)).then(value => {
      const sha = value.gitSource?.sha ?? value.meta?.githubCommitSha;
      if (value.id !== deployment || value.readyState !== 'READY' || sha !== expectedSha) throw Error('Vercel deployment mismatch');
      return {provider: 'Vercel', deployment, sha, state: value.readyState};
    }),
    evidence(`https://api.supabase.com/v1/projects/${project}`, input('NEO_SUPABASE_READ_TOKEN', /^\S+$/))
      .then(value => {
        if (value.id !== project) throw Error('Supabase project mismatch');
        return {provider: 'Supabase', project, state: value.status};
      })
  ]);
  console.log(JSON.stringify(results.map(result => result.status === 'fulfilled'
    ? result.value : {error: result.reason.message}), null, 2));
  process.exitCode = results.some(result => result.status === 'rejected') ? 1 : 0;
} else {
  console.error('Usage: node campaign-homologation.mjs [local|postgres-race|providers]');
  process.exitCode = 2;
}
