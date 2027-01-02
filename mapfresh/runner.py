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
import time
import urllib.request as http
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
import zipfile

import adapters
import arcgis
import indexkeep
import pulllog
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


def _prior_ids(source_id, installed_hash):
    ledger = pulllog.Ledger(staging_area())
    # An observed but unapplied census must never hide keys on the next pull.
    if not installed_hash or not re.fullmatch("[a-f0-9]{64}", installed_hash):
        return None
    path = ledger.blobs / installed_hash
    if not path.is_file() or digest(path) != installed_hash:
        return None
    return path if any(e.get("source") == source_id and e.get("idsBlob") == installed_hash
                       for e in ledger.read()) else None


def head_file(s):
    """Lightweight file signal. Never a full archive download and never a row estimate."""
    url = s["url"]
    if urlsplit(url).scheme == "ftp":
        return dict(url=url, checked=now(), scope="incremental", incremental=True, unverified=True,
                    reason=indexkeep.flag_reason(
                        "no count/IDs query",
                        "This FTP item has no record count or key listing. The file was not downloaded."))
    if urlsplit(url).scheme not in ("https", "http"):
        raise ValueError("Unsupported source protocol")
    req = http.Request(url, method="HEAD", headers={
        "User-Agent": "Mozilla/5.0 (compatible; New Mexico Map/1.0)",
        "Cache-Control": "no-cache", "Accept-Encoding": "identity"})
    try:
        response = http.urlopen(req, timeout=45)
    except HTTPError as e:
        if e.code in (405, 501):
            return dict(url=url, checked=now(), scope="incremental", incremental=True, unverified=True,
                        reason=indexkeep.flag_reason(
                            "no change signal",
                            "no count/IDs query. The server rejected HEAD. The archive was not downloaded."))
        raise
    with response as r:
        final = r.geturl()
        if url.startswith("https:") and not final.startswith("https:"):
            raise ValueError("Insecure download redirect")
        if "text/html" in r.headers.get("Content-Type", "").lower():
            raise arcgis.ArcUnavailable("Agency returned a web page instead of the download")
        etag = r.headers.get("ETag")
        modified = r.headers.get("Last-Modified")
        length = r.headers.get("Content-Length")
    signal = []
    if etag:
        signal.append("ETag")
    if modified:
        signal.append("Last-Modified")
    if length and length.isdigit():
        signal.append("Content-Length " + format(int(length), ","))
    if not signal:
        reason = indexkeep.flag_reason(
            "no change signal",
            "no count/IDs query. HEAD returned no ETag, modification time, or length. "
            "The archive was not downloaded.")
    else:
        reason = indexkeep.flag_reason(
            "no count/IDs query",
            "HEAD returned " + ", ".join(signal) + ". That is not a record count or a key listing. "
            "The archive was not downloaded, so the pinned SHA-256 was not re-read.")
    return dict(url=url, finalUrl=final, checked=now(), scope="incremental", incremental=True,
                unverified=True, etag=etag, modified=modified,
                bytes=int(length) if length and length.isdigit() else None, reason=reason)


def collect(s, stage, pin, scope="full"):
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
        return ftpcheck.observe(s, stage, pin, scope=scope)
    if s['kind'] == 'arcgis':
        installed = pin.get("idsSha256") or s.get("idsSha256")
        prior = _prior_ids(s['id'], installed) if scope == "incremental" else None
        return arcgis.collect(s, stage, scope=scope, pin=pin, prior_ids=prior)
    if s['kind'] == 'file':
        if scope == "incremental":
            return head_file(s)
        return download(s, stage, pin)
    raise NotImplementedError(s.get('reason') or 'No verifiable publication signal')


def evidence(obs):
    return {k: obs[k] for k in ('url', 'finalUrl', 'sha256', 'idsSha256', 'count', 'bytes',
                                 'etag', 'modified', 'fullReads', 'oidField', 'memberSha256', 'rowCount',
                                 'dataLastEditDate', 'countyKeys') if obs.get(k) is not None}


def staging_area():
    # Stage only on physical C:, with no redirected ancestors.
    # Each checkout has its own lock and pending public downloads.
    key = hashlib.sha256(os.fsencode(os.path.normcase(PRIMARY))).hexdigest()
    return physical_stage(Path(os.environ['LOCALAPPDATA']) / 'NewMexicoMapPublic' / key)


def validators(view, sources):
    """Bootstrap only conditional GETs for archives with a pinned byte identity."""
    try:
        prior = json.loads(public_file('mapfresh/status.json').read_bytes())
        if not prior['complete'] or prior['active'] != view.meta['id']:
            return {}
        result = {}
        for s in sources:
            if s['kind'] != 'file' or s.get('onrrFile') or not s.get('sha256'):
                continue
            row = prior['rows'].get(s['id'], {})
            sig = row.get('signal', {})
            if (row.get('status') == 'FRESH' and sig.get('sha256') == s['sha256']
                    and sig.get('url') == s['url'] == sig.get('finalUrl')
                    and re.fullmatch(r'"[^"\r\n]+"', sig.get('etag') or '')
                    and (not s.get('member') or (sig.get('memberSha256') and sig.get('rowCount')))):
                result[s['id']] = sig
        return result
    except (OSError, KeyError, ValueError, TypeError, AttributeError):
        return {}


def cycle(root=PRIMARY, observe=collect, progress=None, apply=True, entries=None, edition=None,
          scope="incremental"):
    """Keep the previous edition if any required input fails verification."""
    root = public_root(root)
    spool = staging_area()
    ledger = pulllog.Ledger(spool)
    with run_lock(spool), tempfile.TemporaryDirectory(prefix='stage-', dir=spool) as tmp:
        stage = physical_stage(Path(tmp))
        view = View(root)
        if edition is not None and edition != view.meta['id']:
            raise ValueError('Map edition changed before the check. Reload to use the active edition.')
        sources = entries if entries is not None else registry(root)
        if entries is None and [s['id'] for s in sources] != [s['id'] for s in view.meta['sources']]:
            raise ValueError('The registry and displayed map have different source sets.')
        conditional = validators(view, sources)
        pins = dict(view.meta['pins'])
        state = dict(schema=1, started=now(), base=view.meta['id'], active=view.meta['id'],
                     complete=False, rows={}, run=secrets.token_hex(10))
        rows, outputs, accepted, observations = state['rows'], {}, set(), {}
        verified = {}
        last_progress = 0
        def publish():
            nonlocal last_progress
            last_progress = time.monotonic()
            if progress:
                # Announce updates only after the index switch succeeds.
                visible = state if state['complete'] else dict(state, rows={
                    k: row for k, row in rows.items() if row['status'] != 'UPDATED'})
                progress(json.loads(encode(visible)))
        def record(s, status, reason, obs=None, counts=None):
            info = obs or {}
            counts = dict(counts or {})
            reason = reason or ""
            # A real key index is kept on the pull record. The additive test's
            # census has a hash and no index file, so it stays unverifiable.
            if status != "STALE" and info.get("idPath") and info.get("idsSha256") and info.get("count") is not None:
                report = indexkeep.compare(s, info, pins.get(s["id"]), ledger)
                if report and report.get("indexHash"):
                    counts.update(indexkeep.public_counts(report))
                    # The county file keeps GEOIDs, not TIGER's transient OBJECTIDs.
                    if s["id"] == "grid_counties" and info.get("countyKeys"):
                        live = set(info["countyKeys"])
                        stored = {"35" + v[0] for v in adapters._counties(view).values()}
                        counts.update(sourceNotInstalled=len(live - stored),
                                      installedNotInSource=len(stored - live),
                                      difference=len(live - stored), keyField="GEOID")
                        counts.pop("indexLimit", None)
                    missing = report.get("missingKeys")
                    if missing:
                        counts["missingKeysBlob"] = ledger.store_bytes(indexkeep.encode_ids(missing))
                    if status != "UPDATED":
                        status = "INDEXED"
                        if "Counted and indexed." not in reason:
                            reason = reason.rstrip() + " Counted and indexed. This source was not updated."
            if status == "FLAGGED" and "not updated" not in reason.lower():
                reason = reason.rstrip() + " This source was not updated."
            rows[s['id']] = dict(status=status, reason=reason, checked=info.get('checked') or now(),
                                 signal=evidence(info), counts=counts,
                                 disposition=indexkeep.disposition(status))
            blob = ids_blob = None
            if info.get('path'):
                blob = ledger.store_file(info['path'])
            if info.get('idPath'):
                ids_blob = ledger.store_file(info['idPath'])
            event = dict(run=state['run'], source=s['id'], status=status, retrieved=info.get('checked') or now(),
                         scope=info.get('scope') or scope, counts=counts, reason=reason,
                         disposition=indexkeep.disposition(status))
            event['signal'] = evidence(info)
            if info.get('modified'):
                event['vintage'] = info['modified']
            checksum = info.get('sha256') or blob or info.get('idsSha256') or ids_blob
            if checksum:
                event['checksum'] = checksum
            if blob:
                event['blob'] = blob
            if ids_blob:
                event['idsBlob'] = ids_blob
            for key in ('indexHash', 'sourceCount', 'installedCount', 'sourceNotInstalled',
                        'installedNotInSource', 'difference', 'missingKeysBlob'):
                if key in counts:
                    event[key] = counts[key]
            ledger.add(event)
        def pin(s, obs, result):
            entry = dict(evidence(obs), url=s['url'], counts=result.get('counts', {}))
            previous = pins.get(s['id'], {})
            if result['changed']:
                entry['retrieved'] = obs.get('checked') or now()
                token = (entry.get('sha256') or obs.get('idsSha256') or 'unspecified')[:12]
                entry['vintage'] = result.get('vintage') or 'Verified revision ' + token
                if result.get('period'):
                    entry['period'] = result['period']
            else:
                for k in ('vintage', 'retrieved', 'period'):
                    if k in previous:
                        entry[k] = previous[k]
            status = 'UPDATED' if result['changed'] else 'FLAGGED'
            reason = result['reason']
            if status == 'FLAGGED' and s['kind'] in ('file', 'ftp') and 'no count/IDs query' not in reason:
                reason = 'no count/IDs query. ' + reason
            record(s, status, reason, obs, entry['counts'])
            pins[s['id']] = entry
            accepted.add(s['id'])
        def accept(group, answer):
            if answer.get('verified') is False and not answer.get('files'):
                for item in group:
                    # ArcGIS without an index file stays UNVERIFIABLE. That is
                    # the census the additive test feeds. FTP and the other
                    # unverified sources are flags, with the limit stated.
                    observed = observations[item['id']]
                    reason = answer.get('reason') or 'Unverified'
                    if item['kind'] == 'arcgis' and not (observed or {}).get('idPath'):
                        record(item, 'UNVERIFIABLE', reason, observed, answer.get('counts'))
                    else:
                        if item['kind'] == 'ftp' and 'no count/IDs query' not in reason:
                            reason = 'no count/IDs query. ' + reason
                        record(item, 'FLAGGED', reason, observed, answer.get('counts'))
                return
            if not answer['changed']:
                for item in group:
                    key = item['id']
                    old, obs = pins.get(key, {}), observations[key]
                    if item['id'] in ('wells', 'facilities'):
                        continue
                    if item['kind'] == 'arcgis' and old.get('sha256') and any(
                            old.get(k) != obs[k] for k in ('sha256','idsSha256')):
                        raise ValueError('Source IDs or full attributes changed since the installed pin. A coordinated rebuild is required.')
            changed_files = answer['files']
            if answer['changed'] and not changed_files:
                raise ValueError('No replacement was staged')
            if changed_files:
                # Wells and facilities may add a validated key and rebuild only
                # the roster dependencies. OSE still publishes its whole graph.
                # A federal layer is never an output of this pass.
                allowed = {
                    'wells': {'data/wells-points.js', 'data/status-counts.js', 'data/well-revisions.js',
                              'data/bottom-holes.js', 'data/idle-wells.js',
                              'sublayers/inventory.js', 'update-data/data-status.js',
                              'coverage/ulstr-unmatched.csv', 'coverage/county-category.csv',
                              'coverage.html', 'README.md'},
                    'facilities': {'data/facilities.js', 'data/facility-revisions.js',
                                   'update-data/data-status.js', 'coverage/county-category.csv',
                                   'coverage.html', 'README.md'},
                    'ose': {'OSE-Overlay-QA/ose-layer.js', 'OSE-Overlay-QA/coverage.json',
                            'OSE-Overlay-QA/integrated-ose.js'},
                }
                files = set(changed_files)
                permitted = allowed.get(group[0]['id']) if len(group) == 1 else None
                if (permitted is None or not files <= permitted
                        or (group[0]['id'] == 'ose' and files != permitted)):
                    raise ValueError('Incomplete or unrelated dependent layer set')
                primary = {'wells': 'data/wells-points.js', 'facilities': 'data/facilities.js'}.get(group[0]['id'])
                if primary and primary not in files:
                    raise ValueError('Primary layer was not staged')
            shared = {'update-data/data-status.js', 'coverage/county-category.csv', 'coverage.html', 'README.md'}
            overlap = outputs.keys() & changed_files.keys()
            if overlap and (not overlap <= shared or
                            {group[0]['id']} | (accepted & {'wells', 'facilities'}) != {'wells', 'facilities'}):
                raise ValueError('Layer output conflict')
            for file in changed_files.values():
                p = Path(file)
                if not p.resolve(strict=True).is_relative_to(stage) or p.resolve() != p:
                    raise ValueError('Verification produced a redirected path')
            # Both roster updates feed the same counts, coverage and status. Rebuild
            # these outputs from both accepted rosters instead of losing one change.
            if overlap:
                changed_files = dict(changed_files)
                combined = adapters.shared_files(view, stage, {**outputs, **changed_files},
                                                 observations, shared)
                for key in shared:
                    changed_files.pop(key, None)
                changed_files.update(combined)
            hashes = {k:digest(Path(p)) for k,p in changed_files.items()}
            for item in group:
                pin(item, observations[item['id']], answer)
            if overlap:
                for key in shared:
                    verified.pop(key, None)
                    outputs.pop(key, None)
            verified.update(hashes)
            outputs.update(changed_files)
        def reconcile(s, obs):
            old = pins.get(s['id'], {})
            expected = old.get('sha256') or s.get('sha256')
            if obs.get('url', s.get('url')) != s.get('url'):
                raise ValueError('The source URL does not match the registered edition.')
            if s['kind'] == 'arcgis':
                if s['id'] in ('wells', 'facilities'):
                    if obs.get('incremental') and not obs.get('path'):
                        return dict(changed=False, files={}, counts={'count': obs.get('count')},
                                    verified=False,
                                    reason=obs.get('coverage') or 'Incremental census only.')
                    if obs.get('fullReads') != 2:
                        raise NotImplementedError('Two agreeing source reads are required.')
                    return adapters.reconcile(s, obs, view, stage)
                if obs.get('incremental'):
                    return dict(changed=False, files={}, counts={'count': obs.get('count')},
                                verified=False,
                                reason=obs.get('coverage') or 'Incremental census only. Attributes were not read.')
                if obs.get('fullReads') != 2:
                    raise NotImplementedError('Two agreeing source reads are required.')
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
                if obs.get('unverified'):
                    return dict(changed=False, files={}, counts={}, verified=False, reason=obs['reason'])
                if obs.get('stale'):
                    raise ValueError(obs['reason'])
                if s.get('sourceCount') is not None:
                    obs['count'] = s['sourceCount']
                return dict(changed=False, files={}, counts={}, reason=obs['reason'])
            # An incremental file pass has a HEAD signal or a stated limit and no
            # archive. GO-TECH verification needs the ZIP, so it stays on the full pass.
            if s['kind'] == 'file' and obs.get('unverified'):
                return dict(changed=False, files={}, counts={}, verified=False, reason=obs['reason'])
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

        def _publish_flags():
            if apply and entries is None:
                indexkeep.write_flags(state, sources, pins)

        publish()
        try:
            view.check()
        except Exception as e:
            for s in sources:
                record(s, 'STALE', indexkeep.flag_reason('pull failed', short(e)))
            state.update(complete=True, completed=now())
            publish()
            _publish_flags()
            return state
        group = [s for s in sources if s.get('onrrFile')]
        for s in sources:
            if s['kind'] == 'manual' and not s.get('url'):
                record(s, 'FLAGGED', indexkeep.flag_reason(
                    'no change signal', s.get('reason') or 'No public revision can be checked. no count/IDs query.'))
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
                jobs[pool.submit(observe, s, stage, pins.get(s['id']) or conditional.get(s['id'], {}), scope)] = s
            for task in futures.as_completed(jobs):
                s = jobs[task]
                obs = None
                try:
                    obs = task.result()
                    observations[s['id']] = obs
                    if not s.get('onrrFile'):
                        accept([s], reconcile(s, obs))
                except (arcgis.ArcUnavailable, URLError, TimeoutError, ConnectionError) as e:
                    record(s, 'FLAGGED', indexkeep.flag_reason('source unavailable', short(e)), obs)
                except NotImplementedError as e:
                    record(s, 'FLAGGED', indexkeep.flag_reason('no change signal', short(e)), obs)
                except Exception as e:
                    record(s, 'STALE', indexkeep.flag_reason('pull failed', short(e)), obs)
                # Reconciled raw inputs are not map objects. Retain just the
                # evidence and verified candidates, not hundreds of archives.
                if not s.get('onrrFile') and obs and obs.get('path'):
                    folder = Path(obs['path']).parent
                    if folder.parent == stage and folder.resolve() == folder:
                        shutil.rmtree(folder)
                # A full public receipt is hundreds of KB. Coalesce progress
                # snapshots while retaining every source in the final result.
                if len(rows) % 12 == 0 or time.monotonic() - last_progress >= 2:
                    publish()
        if group and any((observations.get(s['id']) or {}).get('unverified') for s in group):
            for item in group:
                obs = observations.get(item['id']) or {}
                if item['id'] not in rows:
                    record(item, 'FLAGGED', obs.get('reason') or indexkeep.flag_reason(
                        'no count/IDs query', 'The ONRR archive was not downloaded on this incremental run.'), obs)
            group = []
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
            if outputs:
                if not apply:
                    raise ValueError('Observation-only pass. No changes installed.')
                # A STALE sibling, an unverifiable cursor, or an unavailable
                # source does not block a validated well or facility insert.
                # A failure while installing restores the previous bytes.
                state['active'] = view.publish_inplace(outputs, pins, stage, verified)
        except Exception as e:
            for key in accepted:
                if rows[key]['status'] == 'UPDATED':
                    rows[key].update(status='STALE', disposition='flagged', reason='Commit refused. ' + short(e))
                    ledger.add(dict(source=key, status='STALE', retrieved=now(), scope=scope,
                                    counts=rows[key].get('counts') or {},
                                    reason='Commit refused. ' + short(e)))
            state['commitError'] = short(e)
        state.update(complete=True, completed=now())
        _publish_flags()
        publish()
        return state
