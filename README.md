# New Mexico Map

Extract the full repository and keep the data folders beside the page. On Windows, open **Open New Mexico Map.pyw** on a writable physical C: drive for automatic [source checks](mapfresh/README.md). Opening [index.html](index.html) directly also works offline. Without the native checker a local page can compare public MLRS IDs online but cannot verify or replace the complete edition.

The holding screen uses the packaged New Mexico files. For national BLM oil and gas leases, agreements and participating areas, turn on the relevant category and zoom in outside New Mexico or search by full serial. Live polygons and records are separate from the New Mexico screen. Name searches use packaged data. A record without a verified polygon has no map position. Check active and historical land separately in its Serial Register Page.

## December 31, 2026 · Partial statewide coverage

The statewide inventory contains 142,843 public OCD surface wells and 9,685 facilities. The holding screen covers 15,353 Authorized federal cases with geometry. [Read coverage and limitations](coverage.html) or download the [county and category counts](coverage/county-category.csv). The source returned no well rows for two counties. Statewide ATS and API-less permit coverage, operator standing outside Lea and Eddy, and additional directional completion evidence remain unverified.

CHECK is a request for review. Missing bulk data cannot establish that a case has expired. [20 Authorized records without polygons](coverage/mlrs-unlocated-authorized.csv) remain outside the spatial screen. The [Lea and Eddy reconciliation](coverage/reconciliation.csv) separates the published baseline, updated credit rules, new pulls and county attribution.

This is a separate map based on the public [Lea/Eddy release](https://github.com/volong99-stack/lea-eddy-map/tree/104d65da278ca6dd815c8e2a0606bc718bb0d8a6). The original runtime, local libraries, source notices and panel layout are retained. The statewide data are distributed across local scripts, including per-county and per-API production files. Open the map from the extracted folder to load them.
