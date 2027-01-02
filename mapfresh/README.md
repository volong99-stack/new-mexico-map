# New Mexico data checks

Open the map normally. The installed map draws before checks finish. Select **Data freshness** under the view controls to search by source or layer, filter a status or expand revision evidence. The original OCD and production dates appear in the footer. A check time is an observation time, independent of the data period.

## Local file mode

For automatic checks on each open and reload, keep a writable extracted copy in a directory without links or junctions with Python 3.11 or later on Windows. **Open New Mexico Map.pyw** in the map folder starts the checker and opens the map in one step. It reuses an active checker for that copy. To run it separately, use **Start checks.pyw** in this directory or **python -B mapfresh/helper.py** from the map folder. The console command stops with Ctrl+C. Neither launcher installs a service. Shapely 2 is needed for OSE and surface ownership geometry comparisons. Without it those comparisons report UNVERIFIABLE.

The helper listens only on 127.0.0.1 port 49374. Keep the public transport configuration in **local.js**. The helper creates **session.js** locally with a random key after it binds the port. Never publish or copy that file. Only one copy can use the port at once. The page checks the copy, session, edition and run identifier. Reloading during an active check queues a new pass. Multiple opens before that pass starts can share it.

A file page cannot start a native process by itself. Without the helper, direct opens compare the three New Mexico MLRS ID sets when online. Matching IDs leave the rows UNVERIFIABLE because attributes and geometry can change. A changed ID set is STALE. Offline or inaccessible sources are named in the dialog. Mirrors retain their packaged edition.

Full scans can take several minutes and substantial bandwidth and disk space. Each pass checks the actual agency sources. Annual archives and agency pages may change independently. A strong validator is reused only for a previously accepted archive. A normal open uses the stored map at once, then an incremental pull. That pull reads a source cursor or a changed partition and does not download an entire database. Wells and facilities that return a changed partition go through the additive path: a validated new key is inserted, a blank is backfilled, and a changed stated value keeps its prior version. The pull record reports those added, backfilled, and corrected counts. ArcGIS layers without a reliable cursor, validator, or edit clock are counted and indexed on every run from returnCountOnly and returnIdsOnly. The pull record keeps the source count, the installed count, how many source keys are not installed, how many installed keys are absent from the source, and the index hash. Those indexes are appended to the pull ledger and are not overwritten or purged. A later full update of that source fetches the keys the kept index shows are missing. An FTP archive has a file time and size and no count or key query, so the refresh states that limit and does not estimate a row count. A source that did not update is flagged in the pull record and in this panel, with the reason, and is not marked fresh. Clicking a point shows the same flag, the reason, and that record's last verified vintage. The explicit publish command is a full reconciliation: two complete reads of the registered ArcGIS fields and geometry, with every prior key kept. It is not on a timer. The FTP catalog and later holding and spacing extracts retain separate receipts. An incremental FTP check reads the file modification time and size only.

## Static website

Run **python -B mapfresh/helper.py --publish-manifest** in an isolated physical C: checkout before deploying an edition. This refreshes that checkout and writes status.json. The command makes no deployment. To keep checks current the site operator must rerun it and publish the resulting files together at least daily. Exclude session.js. Keep old version objects available to tabs that opened an earlier edition.

Each page load fetches the same-origin status file without caching. Incomplete, unrelated, missing, over-24-hour or excessively future-dated results cannot certify the displayed edition. Static hosting alone cannot run the native checker.

## Reading the result

- **INDEXED** means the count and key list were retained. The source did not update. A matching ID list cannot establish that attributes are unchanged.
- **FLAGGED** identifies an unupdated source and gives the reason. File sizes and dates alone cannot establish row counts.

- **FRESH** means the agency revision or a verified projection matches the pinned input.
- **UPDATED** means the full candidate passed verification and the new edition is available. Reload an older tab to use it.
- **STALE** means a change, failed validation or failed activation needs attention. Keep using the prior edition with its limitations.
- **UNAVAILABLE** means the check could not be obtained.
- **UNVERIFIABLE** means the available evidence cannot verify the edition. A reachable service, current date or matching count alone is insufficient.

The helper uses a fixed, unredirected C: staging folder under local application data. Changed FTP archives remain pending there. Downloads stay on that volume. Manual references without a comparable edition remain separately labeled. A validated new well or facility key is inserted. A key the pull does not carry stays, unchanged. A blank agency value does not erase a stated value. A changed stated value keeps its prior version, and the map shows the latest value once. Status counts and the other roster dependencies rebuild in the same pass. OSE, grids, leases, surface ownership and federal layers keep their existing exact checks. An unchanged source does not rewrite the map database, its version or its timestamps. Only the separate pull log gains a line. Verification covers installed hashes, schema, identifiers, spatial joins and the dependent file set. A failed validation or failed replacement restores the prior bytes. Changes to linked listings, derived production, holdings or verdicts still require the federal layers to stay as they are unless a versioned correction says otherwise.
