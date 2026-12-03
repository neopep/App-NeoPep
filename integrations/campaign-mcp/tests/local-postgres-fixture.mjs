import postgres from 'postgres';

export async function openLocalFixture(suffix) {
 const address = new URL(process.env.NEO_LOCAL_POSTGRES_FIXTURE_URL);
 if (!['postgres:','postgresql:'].includes(address.protocol) ||
     address.hostname !== '127.0.0.1' || address.pathname !== '/neo_fixture' ||
     address.search || address.hash || !address.port ||
     !['approval','retention'].includes(suffix))
  throw Error('Use um PostgreSQL descartável em 127.0.0.1 com a base neo_fixture.');
 address.pathname += '_' + suffix;
 const db = postgres(address.toString(), {max:suffix === 'retention' ? 1 : 4,prepare:false,connect_timeout:5});
 try {
  const [state] = await db`select to_regnamespace('neo_private') is null as fresh`;
  if (!state.fresh) throw Error('Use uma base descartável vazia.');
 } catch (error) {
  await db.end();
  throw error;
 }
 return {
  exec: query => db.unsafe(query).simple(),
  query: async (query, args = []) => ({rows:await db.unsafe(query,args)}),
  command: async (...statements) => {
   const connection = await db.reserve();
   try {
    const lines = [];
    for (const statement of statements) {
     const result = await connection.unsafe(statement).simple();
     if (result.command === 'SELECT')
      for (const row of result) lines.push(Object.values(row).map(value =>
       value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : value).join('|'));
    }
    return lines.join('\n').trim();
   } catch (error) {
    await connection.unsafe('rollback').catch(() => {});
    throw error;
   } finally {
    connection.release();
   }
  },
  close: () => db.end()
 };
}
