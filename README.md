# New Mexico Map

Download the full repository, extract it, and open [index.html](index.html) in Chrome. Keep the data folders beside the page. Internet access supplies Esri basemaps and external record links. All screening and data exploration use the packaged public files.

## December 31, 2026 · Partial statewide coverage

The statewide inventory contains 142,843 public OCD surface wells and 9,685 facilities. The holding screen covers 15,353 Authorized federal cases with geometry. [Read coverage and limitations](coverage.html) or download the [county and category counts](coverage/county-category.csv). The source returned no well rows for two counties. Statewide ATS and API-less permit coverage, operator standing outside Lea and Eddy, and additional directional completion evidence remain unverified.

CHECK is a request for review. Missing bulk data cannot establish that a case has expired. [20 Authorized records without polygons](coverage/mlrs-unlocated-authorized.csv) remain outside the spatial screen. The [Lea and Eddy reconciliation](coverage/reconciliation.csv) separates the published baseline, updated credit rules, new pulls and county attribution.

This is a separate map based on the public [Lea/Eddy release](https://github.com/volong99-stack/lea-eddy-map/tree/104d65da278ca6dd815c8e2a0606bc718bb0d8a6). The original runtime, local libraries, source notices and panel layout are retained. The statewide data are distributed across local scripts, including per-county and per-API production files. Open the map from the extracted folder to load them.
