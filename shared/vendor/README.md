# Third-party scripts

Unmodified copies of the published npm builds, served from this site so that a
visit makes no request to anyone else. Do not edit them; `tests/pages.test.mjs`
checks each against the hash below.

| File | npm package and file | SHA-384 |
|---|---|---|
| `d3-7.9.0.min.js` | `d3@7.9.0`, `dist/d3.min.js` | `CjloA8y00+1SDAUkjs099PVfnY2KmDC2BZnws9kh8D/lX1s46w6EPhpXdqMfjK6i` |
| `d3-cloud-1.2.9.js` | `d3-cloud@1.2.9`, `build/d3.layout.cloud.js` | `xQ341kXZh9V/CNGZ1khb5YRiKeBlXA7SHpxBWH0L87OPp97kGQ51NLAlVLaDiR0v` |
| `topojson-client-3.1.0.min.js` | `topojson-client@3.1.0`, `dist/topojson-client.min.js` | `Ukv1p/xTma6P4/2bY5KzWBw+ydSpXmhCMtyciIQVDJ1RmOxtCYNMF1uXT9T63H67` |

To update one: `npm pack <package>@<version>`, copy the file under its new
versioned name with its licence, and change the table and the pages that load it.
