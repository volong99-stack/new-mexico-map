# New Mexico data checks

Open the map normally. The installed map draws before checks finish. Select **Data freshness** under the view controls to search by source or layer, filter a status or expand revision evidence. The original OCD and production dates appear in the footer. A check time is an observation time, independent of the data period.

## Local file mode

For automatic checks on each open and reload, keep a writable extracted copy on physical C: with Python 3.11 or later on Windows. Run **Start checks.pyw** in this directory once per session, then open or reload the page. You can also run **python -B mapfresh/helper.py** from the map directory and stop it with Ctrl+C. The launcher does not install a service. Shapely 2 is needed for OSE and surface ownership geometry comparisons. Without it those comparisons report UNVERIFIABLE.

The helper listens only on 127.0.0.1 port 49374. It creates a per-copy random token in local.js. Keep the generated file local. Ship only the null placeholder, including when preparing an updated public copy. Only one copy can use the port at once. Other copies can still display their packaged data. If the helper is unavailable, the map reports that and does not certify the data. A reload while a check is running queues a new pass. Multiple opens before the queued pass starts can share it.

Full scans can take several minutes and substantial bandwidth and disk space. Each pass checks the actual agency sources. Annual archives and agency pages may change independently. A strong validator is reused only for a previously accepted archive. ArcGIS comparisons use a sorted ID census and two complete reads of the registered fields and geometry. The FTP catalog and later holding and spacing extracts retain separate receipts.

## Static website

Run **python -B mapfresh/helper.py --publish-manifest** in an isolated physical C: checkout before deploying an edition. This refreshes that checkout and writes status.json. The command makes no deployment. To keep checks current the site operator must rerun it and publish the resulting files together at least daily. Use a clean public copy with the null local.js. Keep old version objects available to tabs that opened an earlier edition.

Each page load fetches the same-origin status file without caching. Incomplete, unrelated, missing, over-24-hour or excessively future-dated results cannot certify the displayed edition. Static hosting alone cannot run the native checker.

## Reading the result

- **FRESH** means the agency revision or a verified projection matches the pinned input.
- **UPDATED** means the full candidate passed verification and the new edition is available. Reload an older tab to use it.
- **STALE** means a change, failed validation or failed activation needs attention. Keep using the prior edition with its limitations.
- **UNAVAILABLE** means the check could not be obtained.
- **UNVERIFIABLE** means the available evidence cannot verify the edition. A reachable service, current date or matching count alone is insufficient.

The helper verifies a fixed, unredirected C: stage under the local application data folder. It checks installed hashes, schema, keys, counts and spatial constraints before writing approved immutable objects. One atomic index replacement selects eager and deferred layers together. Only supported, independently verifiable changes such as newer facility edit dates or a consistent OSE dump-date advance can activate in place. Changes to linked listings, derived production, holdings or verdicts require a coordinated rebuild. A changed input cannot silently replace those data.
