"""Check the exact OCD Interface items used by the installed New Mexico map.

Each MDTM/SIZE pair is read from the file itself. The holding package records
MDTM to seconds. An FTP observation never becomes an installed pin by itself.
"""
import datetime as dt
import ftplib
import hashlib
import json
import os
import re
import stat
import tempfile
import threading
from pathlib import Path
from urllib.parse import unquote, urlsplit
from zipfile import ZipFile

from arcgis import ArcUnavailable, physical_stage


_HOST = '164.64.106.6'
_ROOT = '/Public/OCD/OCD Interface v1.1/'
_GROUPS = {
    'core': ('acreage', 'ogrid', 'ogridroles', 'pod', 'podwc', 'pool', 'property', 'punevent',
             'spacingunit', 'wchistory', 'wellhistory'),
    'other': ('facility', 'midstreamnaturalgaswaste', 'midstreamnaturalgaswastebeneficialuse',
              'midstreamnaturalgaswastegatheredvolume', 'upstreamnaturalgaswaste',
              'upstreamnaturalgaswastebeneficialuse'),
    'volumes': ('othervolume', 'podstorage', 'podvolume', 'wcinjection', 'wcproduction'),
}
_ITEMS = {name: f'{group}/{name}/{name}.zip' for group, names in _GROUPS.items() for name in names}
_ITEMS.update(facility='other/facility/Facility.zip', dictionary='OCD Interface v1.1 Data Dictionary.xlsx')
_LOCKS = {name: threading.Lock() for name in _ITEMS}


def _revision(ftp, name):
    ftp.voidcmd('TYPE I')
    stamp = ftp.sendcmd('MDTM ' + name).removeprefix('213 ').strip()
    size = ftp.size(name)
    if not re.fullmatch(r'[0-9]{14}(?:\.[0-9]+)?', stamp) or not size:
        raise NotImplementedError('OCD omitted the individual file revision or size.')
    dt.datetime.strptime(stamp[:14], '%Y%m%d%H%M%S')
    if not 0 < size <= 2 * 1024**3:
        raise ValueError('OCD archive size is outside the staging limit.')
    return stamp, size


def _digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def _check_archive(path, item):
    """Check a candidate in isolation. Never extract archive paths or install XML."""
    with ZipFile(path) as archive:
        members = archive.infolist()
        if item == 'dictionary':
            if (sum(i.file_size for i in members) > 128 * 1024**2
                    or 'xl/workbook.xml' not in archive.namelist() or archive.testzip()):
                raise ValueError('OCD dictionary workbook failed validation.')
            return None
        if len(members) != 1 or members[0].filename.lower() != item + '.xml':
            raise ValueError('Unexpected OCD archive member. Kept the installed data.')
        member = members[0]
        if member.file_size > 128 * 1024**3:
            raise ValueError('OCD XML exceeds the staging limit.')
        with archive.open(member) as xml:
            prefix = xml.read(8192)
            if not prefix.startswith((b'\xff\xfe', b'\xfe\xff')):
                raise ValueError('OCD XML encoding changed. Kept the installed data.')
            decoded = prefix.decode('utf-16', errors='replace')
            if '<root' not in decoded or '<xsd:schema' not in decoded:
                raise ValueError('OCD XML schema missing. Kept the installed data.')
            # Never certify a change from a matching prefix or ZIP size.
            # The ledger has pinned *archive* digests. No need to decompress
            # tens of gigabytes of XML to verify the identical ZIP.
    return None


def _candidate(ftp, stage, item, name, revision):
    """Keep one uncommitted candidate per source on C: across repeated opens."""
    stamp, size = revision
    folder = physical_stage(stage.parent / 'ftp-pending' / item)
    dest = folder / 'pending.zip'
    receipt = folder / 'pending.json'
    for p in (dest, receipt):
        if os.path.lexists(p) and (p.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT
                                 or not p.is_file() or p.resolve() != p):
            raise ValueError('Redirected FTP candidate refused.')
    if dest.is_file() and receipt.is_file() and dest.stat().st_size == size:
        try:
            prior = json.loads(receipt.read_text('utf8'))
            if (prior.get('stamp') == stamp and prior.get('name') == name
                    and prior.get('sha256') == _digest(dest)):
                return prior
        except (ValueError, AttributeError):
            pass
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        work = physical_stage(Path(tmp))
        path = work / 'source.zip'
        h = hashlib.sha256()
        with path.open('xb') as out:
            def receive(block):
                if out.tell() + len(block) > size:
                    raise ValueError('OCD archive grew during transfer.')
                out.write(block)
                h.update(block)
            ftp.retrbinary('RETR ' + name, receive, blocksize=256 * 1024)
            out.flush()
            os.fsync(out.fileno())
        if path.stat().st_size != size or _revision(ftp, name) != revision:
            raise ValueError('OCD file changed during transfer. No installation.')
        _check_archive(path, item)
        if _digest(path) != h.hexdigest():
            raise ValueError('OCD candidate failed digest readback.')
        data = dict(name=name, stamp=stamp, bytes=size, sha256=h.hexdigest())
        temp = work / 'receipt.json'
        temp.write_text(json.dumps(data), encoding='utf8')
        os.replace(path, dest)
        os.replace(temp, receipt)
        return data


def observe(s, stage, pin):
    """Return only reconciled evidence. Changed and unknown revisions fail closed."""
    stage = physical_stage(stage)
    item = s['ftpItem']
    url = urlsplit(s['url'])
    name = _ROOT + _ITEMS[item]
    if (url.scheme != 'ftp' or url.netloc != _HOST or unquote(url.path) != name
            or url.query or url.fragment):
        raise ValueError('Unrecognized OCD source path.')
    try:
        with _LOCKS[item], ftplib.FTP(_HOST, timeout=60) as ftp:
            ftp.login()
            stamp, size = rev = _revision(ftp, name)
            installed = s.get('stamp')
            meta = dict(url=s['url'], bytes=size, modified=stamp)
            reason = ''
            expected = s.get('archiveSha256') or s.get('sourceSha256')
            if installed and stamp[:14] == installed and size == s['size']:
                reason = 'OCD file modification time and size match the installed receipt.'
            elif ((s.get('archiveBytes') and size != s['archiveBytes'])
                    or (installed and not expected and (stamp[:14] != installed or size != s['size']))
                    or (s.get('builtBefore') and not installed and not expected
                        and stamp[:8] > s['builtBefore'])):
                # An unequal size cannot match a pinned ZIP. Do not fetch a
                # multi-GB copy when a rebuild is already known to be needed.
                if _revision(ftp, name) != rev:
                    raise ValueError('OCD revision changed during the freshness check.')
                return dict(meta, checked=dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),
                            stale=True, reason=f'OCD file revision {stamp[:14]} UTC ({size:,} bytes) differs. '
                            'Rebuild and verify dependent joins together. Installed data retained.')
            elif not installed and not expected and not s.get('builtBefore'):
                raise NotImplementedError(
                    f'OCD file modified {stamp[:8]} UTC. No comparable installed file revision.')
            else:
                staged = _candidate(ftp, stage, item, name, rev)
                meta['sha256'] = staged['sha256']
                if expected and expected.lower() == staged['sha256']:
                    reason = 'SHA-256 matches the pinned OCD source data.'
                elif not installed and not expected and stamp[:8] <= s['builtBefore']:
                    raise NotImplementedError('No installed revision for comparison with this OCD file.')
                else:
                    meta['stale'] = True
                    reason = (f'OCD file revision {stamp[:14]} UTC ({size:,} bytes) differs. '
                              'Staged archive held for a coordinated rebuild of dependent joins. '
                              'No verified replacement.')
            if _revision(ftp, name) != rev:
                raise ValueError('OCD revision changed during the freshness check.')
            return dict(meta, checked=dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),
                        reason=reason)
    except ftplib.all_errors as error:
        raise ArcUnavailable(f'OCD FTP {item} unavailable: {error}') from error
