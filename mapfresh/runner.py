"""Native background checker. Never accept a URL, path or payload from the browser."""
import concurrent.futures as futures
from contextlib import contextmanager
from pathlib import Path
import hashlib
import json
import msvcrt
import os
import re
import secrets
import shutil
import tempfile
import urllib.request as http
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
import zipfile

import adapters
import arcgis
from version import PRIMARY, View, digest, encode, now, physical_stage, public_file, public_root


def short(error):
    msg = ' '.join(str(error).split()) or type(error).__name__
    return re.sub(r'[A-Za-z]:[\\/]\S+', 'local file', msg)[:320]


def registry(root=PRIMARY):
    public_root(root)
    entries = json.loads(public_file('mapfresh/sources.json').read_text('utf8'))
    if len(entries) != len({s['id'] for s in entries}):
        raise ValueError('Duplicate registry key')
    return entries


@contextmanager
def run_lock(spool):
    path = physical_stage(spool) / 'refresh.lock'
    with path.open('a+b') as f:
        f.seek(0)
        msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        try:
            yield
        finally:
            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)


def download(s, stage, pin):
    stage = physical_stage(stage)
    if s.get('onrrFile') and s['onrrFile'] not in ('XREF.txt', 'ALwState.xlsx', 'saaname.xlsx'):
        raise ValueError('Unrecognized ONRR file')
    url = s['url']
    if urlsplit(url).scheme not in ('https', 'ftp', 'http'):
        raise ValueError('Unsupported source protocol')
    heads = {'User-Agent': 'Mozilla/5.0 (compatible; New Mexico Map/1.0)',
             'Cache-Control': 'no-cache', 'Accept-Encoding': 'identity'}
    # A validator belongs to a specific installed byte digest and URL. Never
    # bootstrap a validator from a HEAD request or a matching date alone.
    if (pin.get('url') == url and pin.get('sha256') and pin.get('etag')
            and not s.get('onrrFile') and not pin['etag'].startswith('W/')):
        heads['If-None-Match'] = pin['etag']
    try:
        response = http.urlopen(http.Request(url, headers=heads), timeout=45)
    except HTTPError as e:
        if e.code == 304 and 'If-None-Match' in heads and e.geturl() == pin.get('finalUrl'):
            return dict(pin, checked=now(), validated=True)
        raise
    with response as r:
        if url.startswith('https:') and not r.geturl().startswith('https:'):
            raise ValueError('Insecure download redirect')
        if 'text/html' in r.headers.get('Content-Type', '').lower():
            raise arcgis.ArcUnavailable('Agency returned a web page instead of the download')
        folder = Path(tempfile.mkdtemp(dir=stage))
        path = folder / s.get('onrrFile', 'download')
        with path.open('xb') as out:
            while block := r.read(1024 * 512):
                out.write(block)
                if out.tell() > (128 * 1024**2 if s.get('member') else 2 * 1024**3):
                    raise ValueError('Archive exceeds the staging limit')
            out.flush()
            os.fsync(out.fileno())
        size = path.stat().st_size
        if size == 0 or size != int(r.headers.get('Content-Length', size)):
            raise ValueError('Incomplete download')
        obs = dict(path=str(path), sha256=digest(path), bytes=size, checked=now(),
                   url=url, finalUrl=r.geturl(), etag=r.headers.get('ETag'),
                   modified=r.headers.get('Last-Modified'))
    if s.get('member') or path.name.endswith('.xlsx'):
        with zipfile.ZipFile(path) as z:
            if sum(i.file_size for i in z.infolist()) > 4 * 1024**3:
                raise ValueError('Oversized archive')
            if s.get('member') and s['member'].casefold() not in {n.casefold() for n in z.namelist()}:
                raise ValueError('Missing archive member ' + s['member'])
            if z.testzip():
                raise ValueError('Failed archive CRC')
    return obs


def collect(s, stage, pin):
    if s['kind'] == 'manual' and s.get('url'):
        # Live lookup services have no installed bulk edition. Test reachability
        # without inferring data currency from the web page or metadata.
        url = s['url']
        if '/rest/services/' in url:
            url += '?f=json'
        req = http.Request(url, headers={'Cache-Control':'no-cache', 'User-Agent':'Mozilla/5.0 (compatible; New Mexico Map/1.0)'})
        try:
            with http.urlopen(req, timeout=25) as response:
                if not response.read(128):
                    raise arcgis.ArcUnavailable('No response from the lookup service.')
        except HTTPError as e:
            if e.code not in (401, 403):
                raise
        raise NotImplementedError(s['reason'])
    if s['kind'] == 'ftp':
        import ftpcheck
        return ftpcheck.observe(s, stage, pin)
    if s['kind'] == 'arcgis':
        return arcgis.collect(s, stage)
    if s['kind'] == 'file':
        return download(s, stage, pin)
    raise NotImplementedError(s.get('reason') or 'No verifiable publication signal')


def evidence(obs):
    return {k: obs[k] for k in ('url', 'finalUrl', 'sha256', 'idsSha256', 'count', 'bytes',
                                 'etag', 'modified', 'fullReads', 'oidField', 'memberSha256', 'rowCount') if obs.get(k) is not None}


def staging_area():
    # Stage only on physical C:, with no redirected ancestors.
    # Each checkout has its own lock and pending public downloads.
    key = hashlib.sha256(os.fsencode(os.path.normcase(PRIMARY))).hexdigest()
    return physical_stage(Path(os.environ['LOCALAPPDATA']) / 'NewMexicoMapPublic' / key)


def cycle(root=PRIMARY, observe=collect, progress=None, apply=True, entries=None):
    """One transaction for the entire set. Independent failures retain prior layer pins."""
    root = public_root(root)
    physical_stage(root)
    spool = staging_area()
    with run_lock(spool), tempfile.TemporaryDirectory(prefix='stage-', dir=spool) as tmp:
        stage = physical_stage(Path(tmp))
        view = View(root)
        sources = entries if entries is not None else registry(root)
        pins = dict(view.meta['pins'])
        state = dict(schema=1, started=now(), base=view.meta['id'], active=view.meta['id'],
                     complete=False, rows={}, run=secrets.token_hex(10))
        rows, outputs, accepted, observations = state['rows'], {}, set(), {}
        def publish():
            if progress:
                # Announce updates only after the index switch succeeds.
                visible = state if state['complete'] else dict(state, rows={
                    k: row for k, row in rows.items() if row['status'] != 'UPDATED'})
                progress(json.loads(encode(visible)))
        def record(s, status, reason, obs=None, counts=None):
            info = obs or {}
            rows[s['id']] = dict(status=status, reason=reason, checked=info.get('checked') or now(),
                                 signal=evidence(info), counts=counts or {})
        def pin(s, obs, result):
            entry = dict(evidence(obs), url=s['url'], counts=result.get('counts', {}))
            previous = pins.get(s['id'], {})
            if result['changed']:
                entry['retrieved'] = obs.get('checked') or now()
                entry['vintage'] = result.get('vintage') or 'Verified revision ' + entry['sha256'][:12]
                if result.get('period'):
                    entry['period'] = result['period']
            else:
                for k in ('vintage', 'retrieved', 'period'):
                    if k in previous:
                        entry[k] = previous[k]
            pins[s['id']] = entry
            accepted.add(s['id'])
            record(s, 'UPDATED' if result['changed'] else 'FRESH', result['reason'], obs, entry['counts'])
        def accept(group, answer):
            if not answer['changed']:
                for item in group:
                    key = item['id']
                    old, obs = pins.get(key, {}), observations[key]
                    if item['kind'] == 'arcgis' and old.get('sha256') and any(
                            old.get(k) != obs[k] for k in ('sha256','idsSha256')):
                        raise ValueError('Source IDs or full attributes changed since the installed pin. A coordinated rebuild is required.')
            changed_files = answer['files']
            if answer['changed'] and not changed_files:
                raise ValueError('No replacement was staged')
            if set(outputs).intersection(changed_files):
                raise ValueError('Layer output conflict')
            for file in changed_files.values():
                p = Path(file)
                if not p.resolve(strict=True).is_relative_to(stage) or p.resolve() != p:
                    raise ValueError('Verification produced a redirected path')
            outputs.update(changed_files)
            for item in group:
                pin(item, observations[item['id']], answer)
        def reconcile(s, obs):
            old = pins.get(s['id'], {})
            expected = old.get('sha256') or s.get('sha256')
            if s['kind'] == 'arcgis':
                if ((s.get('idsSha256') and obs['idsSha256'] != s['idsSha256'])
                        or (s.get('sourceCount') is not None and obs['count'] != s['sourceCount'])):
                    raise ValueError('The source ID set or record count changed. Rebuild dependent layers together.')
                if s.get('projectionSha256'):
                    if not s.get('idsSha256') or not s.get('sourceCount') or obs.get('fullReads') != 2:
                        raise NotImplementedError('Incomplete source projection receipt.')
                    if obs['sha256'] != s['projectionSha256']:
                        raise ValueError('Source attributes or geometry changed. Rebuild dependent layers together.')
                    return dict(changed=False, files={}, counts={},
                                reason='Two full reads match the packaged IDs, source fields and geometry.')
            if s['kind'] == 'ftp':
                if obs.get('stale'):
                    raise ValueError(obs['reason'])
                if s.get('sourceCount') is not None:
                    obs['count'] = s['sourceCount']
                return dict(changed=False, files={}, counts={}, reason=obs['reason'])
            if s.get('member') and not obs.get('validated'):
                import gotech
                obs['pin'] = old
                return gotech.reconcile(s, obs, view, stage)
            if s['kind'] == 'file' and expected and expected.lower() == obs['sha256']:
                return dict(changed=False, files={}, counts=old.get('counts', {}),
                            reason='Strong ETag confirmed the pinned archive.' if obs.get('validated')
                            else 'SHA-256 matches the installed source archive.')
            if s['kind'] == 'file' and expected:
                raise ValueError('Source SHA-256 changed. Dependent map data require a coordinated rebuild.')
            return adapters.reconcile(s, obs, view, stage)

        publish()
        try:
            view.check()
        except Exception as e:
            for s in sources:
                record(s, 'STALE', short(e))
            state.update(complete=True, completed=now())
            publish()
            return state
        group = [s for s in sources if s.get('onrrFile')]
        for s in sources:
            if s['kind'] == 'manual' and not s.get('url'):
                record(s, 'UNVERIFIABLE', s.get('reason') or 'No public revision can be checked.')
        publish()
        # Bounded independent pools keep the county-year production archives from
        # delaying the spatial census or the ONRR join.
        with (futures.ThreadPoolExecutor(max_workers=3) as spatial,
              futures.ThreadPoolExecutor(max_workers=4) as files):
            jobs = {}
            for s in sorted(sources, key=lambda x: not bool(x.get('onrrFile'))):
                if s['kind'] == 'manual' and not s.get('url'):
                    continue
                pool = spatial if s['kind'] == 'arcgis' else files
                jobs[pool.submit(observe, s, stage, pins.get(s['id'], {}))] = s
            for task in futures.as_completed(jobs):
                s = jobs[task]
                obs = None
                try:
                    obs = task.result()
                    observations[s['id']] = obs
                    if not s.get('onrrFile'):
                        accept([s], reconcile(s, obs))
                except (arcgis.ArcUnavailable, URLError, TimeoutError, ConnectionError) as e:
                    record(s, 'UNAVAILABLE', short(e), obs)
                except NotImplementedError as e:
                    record(s, 'UNVERIFIABLE', short(e), obs)
                except Exception as e:
                    record(s, 'STALE', short(e), obs)
                # Reconciled raw inputs are not map objects. Retain just the
                # evidence and verified candidates, not hundreds of archives.
                if not s.get('onrrFile') and obs and obs.get('path'):
                    folder = Path(obs['path']).parent
                    if folder.parent == stage and folder.resolve() == folder:
                        shutil.rmtree(folder)
                publish()
        if group:
            try:
                if len(group) != 3 or any(s['id'] not in observations for s in group):
                    raise ValueError('Incomplete ONRR source set. Association joins withheld.')
                for item in group:
                    if item.get('sha256') and observations[item['id']]['sha256'] != item['sha256']:
                        raise ValueError('An ONRR input changed. Rebuild and verify the association extract together.')
                obs = {'inputs': {s['onrrFile']: observations[s['id']]['path'] for s in group}}
                accept(group, adapters.reconcile({'id': 'onrr'}, obs, view, stage))
            except Exception as e:
                for s in group:
                    if s['id'] not in rows:
                        record(s, 'UNVERIFIABLE' if isinstance(e, NotImplementedError) else 'STALE',
                               short(e), observations.get(s['id']))
        try:
            if apply:
                state['active'] = view.commit(outputs, pins, stage)
            elif outputs:
                raise ValueError('Observation-only pass. No changes installed.')
        except Exception as e:
            for key in accepted:
                if rows[key]['status'] == 'UPDATED':
                    rows[key].update(status='STALE', reason='Commit refused. ' + short(e))
            state['commitError'] = short(e)
        state.update(complete=True, completed=now())
        publish()
        return state
