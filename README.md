# Arabian Plate stratigraphic columns

A Geoscience Arabia prototype: stratigraphic columns for the countries of the Arabian Plate, with formations, members, maximum flooding surfaces (MFS), megasequences AP1 to AP11, hiatuses, sub-columns and lateral contacts. All records come from Sharland et al. (2001), *Arabian Plate Sequence Stratigraphy*, GeoArabia Special Publication 2, and the works it cites. Ages are in Ma on the Gradstein and Ogg (1996) scale used by that book.

## Folders

- `data/` the master CSV tables (countries, time scale, lithologies, megasequences, MFS, formations, members, MFS occurrences, hiatuses, sub-columns, unit occurrences, contacts, lateral links, change history, bibliography, unit citations).
- `scripts/` the build scripts and their curated inputs (`formations_src.txt`, `subcolumns.json`, `contacts_src.json`, `column_areas.json`).
- `sql/` the PostgreSQL + PostGIS schema, loader and checks.
- `web/` the static web site: column chart, map, data table and SVG, PNG and PDF exports. It reads the bundled `web/data/strat.js`.
- `skill/` the Claude skill that maintains this project.

## View the site

Open `web/index.html` in a browser, or serve the folder with any static server, for example:

```
cd web && python3 -m http.server 8000
```

## Rebuild the data

Run from the repository root:

1. `python3 -I scripts/build_data.py <book text> scripts/formations_src.txt data`
   builds the base tables and `build_report.json`. It needs a plain-text copy of Sharland et al. (2001), which is not included here, and stops on any rule break.
2. `python3 -I scripts/build_columns.py data scripts/subcolumns.json scripts/contacts_src.json`
   builds the sub-column, occurrence, contact, lateral link and change history tables and `columns_report.json`.
3. `node scripts/make_geo.js <countries-50m.json> <topojson-client.js> scripts/column_areas.json data web/data scripts/subcolumns.json`
   only when outlines or areas change. It needs world-atlas 2.0.2 and topojson-client 3.1.0 (for example with `npm pack`).
4. `python3 -I scripts/build_refs.py <book text> data`
   builds `bibliography.csv` (every work in the book's bibliography, cited as Author (year) or Author et al. (year), with DOIs from `scripts/dois.csv` where Crossref has a matching record) and `formation_citations.csv` (units linked to the works cited for them).
5. `python3 -I scripts/make_bundle.py data web/data/strat.js`, then `cp data/*.csv web/data/`.

## Load into PostgreSQL / PostGIS

Needs PostgreSQL 14+ with PostGIS 3+. Run from the repository root, so `data/` sits next to `sql/`:

```
createdb geoarabia
psql -v ON_ERROR_STOP=1 -d geoarabia -f sql/schema.sql
psql -v ON_ERROR_STOP=1 -d geoarabia -f sql/load.sql
```

`schema.sql` creates the `strat` schema with its tables, triggers, an append-only change history and views. `load.sql` loads the CSVs with `\copy` and builds the geometries.

To check a load, run `sql/test.sql` on a scratch database:

```
psql -v ON_ERROR_STOP=1 -d geoarabia -f sql/test.sql
```

It checks row counts, geometry, placement, the audit history, undo and rollback.

## Licences

The bundled libraries in `web/vendor/` keep their own licences: jsPDF, svg2pdf.js, Lucide icons and world-atlas (Natural Earth outlines, public domain).
