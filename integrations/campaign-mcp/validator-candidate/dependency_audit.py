"""Read-only host dependency assessment for the two exact tested image IDs.

No installs, rebuilds, host credentials, media, or service changes. Debian source
versions are compared against the Debian Security Tracker. OSV queries contain
only public package names/versions. Report is evidence, not a release verdict.
Bundled native libraries and non-dpkg software require separate assessment.
"""
import datetime as dt
import functools
import hashlib
import json
import os
from pathlib import Path
import subprocess
import urllib.request

IMAGES = {
    'scanner': 'sha256:efc9b2afe5fa897d7ad229d3f2a03a9a8a9b74ae6d812ae7d6fc5aefc3f15af3',
    'parser': 'sha256:c56494a9997bfff84dbc0c50e87ccdcbff1a6d0fc48593159539b69a45a5b97e',
}
TRACKER = 'https://security-tracker.debian.org/tracker/data/json'
OSV = 'https://api.osv.dev/v1/querybatch'
PYPI = [('Pillow','13.0.0'), ('pypdf','7.2.0')]


def fetch(url, limit, payload=None):
    data=None if payload is None else json.dumps(payload).encode()
    request=urllib.request.Request(url,data=data,headers={
        'User-Agent':'NeoPep-Connect-AI-Dependency-Audit/1',
        'Accept':'application/json',
        **({'Content-Type':'application/json'} if data else {}),
    })
    with urllib.request.urlopen(request,timeout=90) as response:
        if not response.geturl().startswith('https://'):
            raise ValueError('non-HTTPS redirect')
        raw=response.read(limit+1)
    if len(raw)>limit:
        raise ValueError('security dataset exceeds size limit')
    return json.loads(raw),hashlib.sha256(raw).hexdigest()


def source_packages(image, context=None):
    args=['docker',*(['--context',context] if context else []),'run','--rm','--pull=never','--network=none','--read-only',
          '--cap-drop=ALL','--security-opt=no-new-privileges','--user=65532:65532',
          '--memory=256m','--memory-swap=256m','--cpus=1','--pids-limit=64',
          '--log-driver=none','--entrypoint','/usr/bin/dpkg-query',image,'-W',
          '-f=${Package}\t${Version}\t${source:Package}\t${source:Version}\n']
    result=subprocess.check_output(args,timeout=30,text=True)
    packages=[]
    for line in result.splitlines():
        binary,version,source,source_version=line.split('\t')
        if not all((binary,version,source,source_version)):
            raise ValueError('incomplete dpkg source mapping')
        packages.append({'binary':binary,'version':version,'source':source,'source_version':source_version})
    if not packages:
        raise ValueError('empty image inventory')
    return packages


@functools.lru_cache(maxsize=None)
def older(installed,fixed):
    result=subprocess.run(['dpkg','--compare-versions',installed,'lt',fixed],
                          capture_output=True,timeout=5)
    if result.returncode not in (0,1):
        raise ValueError('invalid Debian version comparison')
    return result.returncode==0


def assess(packages,tracker):
    sources=sorted({(p['source'],p['source_version']) for p in packages})
    findings=[]
    no_tracker_entry=[]
    for source,version in sources:
        advisories=tracker.get(source)
        if advisories is None:
            no_tracker_entry.append(source)
            continue
        for identifier,entry in sorted(advisories.items()):
            release=entry.get('releases',{}).get('trixie')
            if not release:
                continue
            status=release.get('status','unknown')
            fixed=release.get('fixed_version')
            if status=='resolved' and fixed=='0':
                continue
            if status=='resolved' and fixed and fixed!='0' and not older(version,fixed):
                continue
            findings.append({'source':source,'installed':version,'id':identifier,
                             'status':status,'fixed_version':fixed,
                             'urgency':release.get('urgency'),
                             'nodsa':release.get('nodsa'),
                             'description':entry.get('description',''),
                             'url':'https://security-tracker.debian.org/tracker/'+identifier})
    return {'packages':packages,'unique_source_versions':len(sources),
            'findings_requiring_review':findings,
            'sources_without_tracker_entry':sorted(set(no_tracker_entry))}


def main():
    if subprocess.check_output(['docker','context','show'],text=True).strip()!='rootless':
        raise RuntimeError('rootless context required')
    report={'created_utc':dt.datetime.now(dt.timezone.utc).isoformat(),
            'images':IMAGES,'status':'review_required',
            'limitations':['No-entry is not a clean result.',
                           'Open Debian issues require reachability/severity review.',
                           'OSV batch results do not cover native libraries bundled in wheels.',
                           'ClamAV upstream binary and embedded dependencies not covered by dpkg.',
                           'Host WSL Python, Docker and gateway are separate audit surfaces.']}
    packages={label:source_packages(image) for label,image in IMAGES.items()}
    print('SOURCE_MAPPING_OK',*(f'{k}={len(v)}' for k,v in packages.items()),flush=True)
    tracker,digest=fetch(TRACKER,128*1024*1024)
    report['debian_tracker']={'url':TRACKER,'sha256':digest}
    report['debian']={label:assess(value,tracker) for label,value in packages.items()}
    print('DEBIAN_TRACKER_OK',*(f'{k}={len(v["findings_requiring_review"])}' for k,v in report['debian'].items()),flush=True)
    queries=[{'package':{'ecosystem':'PyPI','name':name},'version':version}
             for name,version in PYPI]
    try:
        osv,digest=fetch(OSV,4*1024*1024,{'queries':queries})
        results=osv.get('results',[])
        if len(results)!=len(queries):
            raise ValueError('OSV result count mismatch')
        report['pypi_osv']={'sha256':digest,'url':OSV,'queries':queries,'results':results}
        print('PYPI_OSV_OK',*(f'{q["package"]["name"]}={len(r.get("vulns",[]))}' for q,r in zip(queries,results)),flush=True)
    except (OSError,ValueError) as exc:
        report['pypi_osv']={'status':'unavailable','error':str(exc)}
        print('PYPI_OSV_UNAVAILABLE (review manually)',flush=True)
    root=Path.home()/'.config'/'neopep-validator'
    path=root/('dependency-audit-'+dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')+'.json')
    with os.fdopen(os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'w') as stream:
        json.dump(report,stream,ensure_ascii=False,indent=2)
    print('AUDIT_REPORT_SAVED',path,flush=True)
    print('DEPENDENCY_REVIEW_REQUIRED (not release approval)',flush=True)

if __name__=='__main__':
    main()
