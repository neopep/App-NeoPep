"""Real PostgreSQL concurrency tests; only against the disposable CI database."""
import json
import os
import queue
import subprocess
import threading
import time
from pathlib import Path

assert os.environ.get("NEO_REVIEW_DISPOSABLE_DB") == "1", "Disposable CI database required"
assert os.environ.get("PGHOST") == "127.0.0.1"
assert os.environ.get("PGDATABASE") == "neo_review_ci"

A = "10000000-0000-4000-8000-000000000001"
B = "10000000-0000-4000-8000-000000000002"
SA = "20000000-0000-4000-8000-000000000001"
SB = "20000000-0000-4000-8000-000000000002"
BASE = ["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"]
def env(name):
    return dict(os.environ, PGAPPNAME=name, PGOPTIONS="-c statement_timeout=15000 -c lock_timeout=10000")
def sql(stmt, name="review_control", ok=True):
    r = subprocess.run(BASE + ["-c",stmt], env=env(name), text=True, capture_output=True, timeout=20)
    if ok:
        assert r.returncode == 0, r.stderr
    return r
def val(stmt):
    return sql(stmt).stdout.strip()
def literal(s):
    return "'" + s.replace("'", "''") + "'"
def claim(actor, sid):
    return "select set_config('request.jwt.claims'," + literal(json.dumps({"sub":actor,"session_id":sid})) + ",false);"
def submit(tag, actor=B, sid=SB):
    rows = [{"id":A,"name":"Synthetic educational receipt","category":"Education","description":"CI only","state":"new"}]
    return claim(actor,sid)+"select public.neo_private_review_submit_json('"+tag*64+"',"+literal(json.dumps(rows))+"::jsonb);"
class Held:
    def __init__(self, stmt):
        self.proc = subprocess.Popen(BASE, env=env("review_holder"), text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, bufsize=1)
        self.lines=queue.Queue()
        threading.Thread(target=lambda: [self.lines.put(line.rstrip()) for line in self.proc.stdout], daemon=True).start()
        self.proc.stdin.write("begin;\n"+stmt+"\n\\echo HELD\n");self.proc.stdin.flush()
        end=time.monotonic()+10
        seen=[]
        try:
            while time.monotonic()<end:
                line=self.lines.get(timeout=max(.01,end-time.monotonic()))
                seen.append(line)
                if line=="HELD":return
            raise AssertionError(seen)
        except BaseException:
            self.close();raise
    def commit(self):
        self.proc.stdin.write("commit;\n\\q\n");self.proc.stdin.flush()
        assert self.proc.wait(timeout=10)==0
    def close(self):
        if self.proc.poll() is None:
            self.proc.kill();self.proc.wait(timeout=5)
def race(held, waiting, expected):
    h=Held(held)
    p=None
    try:
        p=subprocess.Popen(BASE+["-c",waiting],env=env("review_waiter"),text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        end=time.monotonic()+5
        while time.monotonic()<end:
            if p.poll() is not None:
                raise AssertionError("Second connection completed before lock: "+str(p.communicate()))
            if val("select exists(select 1 from pg_stat_activity where application_name='review_waiter' and wait_event_type='Lock' and cardinality(pg_blocking_pids(pid))>0)")=="t":
                break
            time.sleep(.05)
        else:
            raise AssertionError("Expected actual PostgreSQL lock wait was not observed")
        h.commit()
        out,err=p.communicate(timeout=15)
        if expected=="allow":
            assert p.returncode==0, (out,err)
        else:
            assert p.returncode!=0 and "42501" in err,(out,err)
    finally:
        h.close()
        if p and p.poll() is None:p.kill();p.communicate(timeout=5)
    print("PASS: confirmed concurrent lock and expected result",flush=True)

root=Path(__file__).resolve().parents[1]
r=subprocess.run(BASE+["-f",str(root/"tests/fixtures/private-review-postgres.sql")],env=env("review_fixture"),text=True,capture_output=True,timeout=60)
assert r.returncode==0,r.stderr
sql(f"insert into auth.users values ('{A}'),('{B}');insert into auth.sessions values ('{SA}','{A}',null),('{SB}','{B}',null);insert into neo_private.admin_members values ('{A}'),('{B}');insert into neo_review_private.responsible(user_id) values ('{A}');")
# Verify dormant grants before enabling only the JSON RPC for this disposable test.
assert val("select has_function_privilege('authenticated','public.neo_private_review_submit_json(text,jsonb)','execute')")=="f"
sql("grant execute on function public.neo_private_review_submit_json(text,jsonb),neo_review_private.submit_json(text,jsonb) to authenticated")
# Use real invoker RPC and authenticated role, not a superuser bypass.
def auth_submit(tag,actor=B,sid=SB):
    return "set local role authenticated;"+submit(tag,actor,sid)
# SET LOCAL is scoped to explicit transaction in both connections.
def txn(s):
    return "begin;"+s+"commit;"
# Session revocation wins: no document may be created after deletion commits.
race(f"delete from auth.sessions where id='{SB}';",txn(auth_submit("a")),"deny")
assert val("select count(*) from neo_review_private.documents")=="0"
sql(f"insert into auth.sessions values ('{SB}','{B}',null)")
# Administrative revocation wins.
race(f"delete from neo_private.admin_members where user_id='{B}';",txn(auth_submit("b")),"deny")
assert val("select count(*) from neo_review_private.documents")=="0"
sql(f"insert into neo_private.admin_members values ('{B}')")
# Reviewer revocation wins even though the submitting administrator is still valid.
race(f"delete from neo_private.admin_members where user_id='{A}';",txn(auth_submit("c")),"deny")
assert val("select count(*) from neo_review_private.documents")=="0"
sql(f"insert into neo_private.admin_members values ('{A}')")
# Operation wins: revocation must wait for the authenticated transaction to commit.
race(auth_submit("d"),f"delete from auth.sessions where id='{SB}';","allow")
assert val("select count(*) from neo_review_private.documents")=="1"
assert sql(txn(auth_submit("e")),ok=False).returncode!=0
sql(f"insert into auth.sessions values ('{SB}','{B}',null)")
# Revoking the submitter or the designated reviewer must likewise wait.
race(auth_submit("f"),f"delete from neo_private.admin_members where user_id='{B}';","allow")
sql(f"insert into neo_private.admin_members values ('{B}')")
race(auth_submit("1"),f"delete from neo_private.admin_members where user_id='{A}';","allow")
assert val("select count(*) from neo_review_private.documents")=="3"
assert sql(txn(auth_submit("2")),ok=False).returncode!=0
# Rollback must restore dormancy, not expose any content RPC.
r=subprocess.run(BASE+["-f",str(root/"release/private-human-review/document-session-guard-rollback.sql")],env=env("review_rollback"),text=True,capture_output=True,timeout=30)
assert r.returncode==0,r.stderr
assert val("select has_function_privilege('authenticated','public.neo_private_review_submit_json(text,jsonb)','execute')")=="f"
assert val("select count(*) from neo_review_private.documents")=="3"
assert val("select count(*) from neo_review_private.responsible")=="1"
print("PASS: six concurrent races, no unauthorized writes, and rollback preserves records",flush=True)
