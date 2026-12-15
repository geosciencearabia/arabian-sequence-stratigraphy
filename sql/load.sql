-- Load the CSV files into the strat schema. Run from the folder that holds data/:
--   psql -d geoarabia -f sql/schema.sql
--   psql -d geoarabia -f sql/load.sql
SET search_path = strat, public;
BEGIN;
\copy sources         FROM 'data/sources.csv'         WITH (FORMAT csv, HEADER true)
\copy countries (iso3, name, display_order, centroid_lon, centroid_lat, covered_by_source) FROM 'data/countries.csv' WITH (FORMAT csv, HEADER true)
UPDATE countries SET centroid = ST_SetSRID(ST_MakePoint(centroid_lon, centroid_lat), 4326);
CREATE TEMP TABLE _areas (iso3 char(3), source text, wkt text);
\copy _areas FROM 'data/country_areas.csv' WITH (FORMAT csv, HEADER true)
UPDATE countries c SET area = ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_GeomFromText(a.wkt, 4326)), 3)) FROM _areas a WHERE a.iso3 = c.iso3;
CREATE TEMP TABLE _cols (iso3 char(3), column_order int, area_name text, basis text, approximate boolean, wkt text);
\copy _cols FROM 'data/column_locations.csv' WITH (FORMAT csv, HEADER true, NULL '')
INSERT INTO column_locations (iso3, column_order, area_name, basis, approximate, area)
  SELECT iso3, column_order, area_name, basis, approximate,
         CASE WHEN wkt IS NULL THEN NULL ELSE ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_GeomFromText(wkt, 4326)), 3)) END
  FROM _cols;
\copy time_scale      FROM 'data/time_scale.csv'      WITH (FORMAT csv, HEADER true)
\copy lithologies     FROM 'data/lithologies.csv'     WITH (FORMAT csv, HEADER true)
\copy megasequences   FROM 'data/megasequences.csv'   WITH (FORMAT csv, HEADER true)
\copy mfs             FROM 'data/mfs.csv'             WITH (FORMAT csv, HEADER true)
\copy formations      FROM 'data/formations.csv'      WITH (FORMAT csv, HEADER true, NULL '')
\copy members         FROM 'data/members.csv'         WITH (FORMAT csv, HEADER true, NULL '')
\copy mfs_occurrences FROM 'data/mfs_occurrences.csv' WITH (FORMAT csv, HEADER true, NULL '')
\copy hiatuses        FROM 'data/hiatuses.csv'        WITH (FORMAT csv, HEADER true)
\copy bibliography    FROM 'data/bibliography.csv'    WITH (FORMAT csv, HEADER true, NULL '')
\copy formation_citations FROM 'data/formation_citations.csv' WITH (FORMAT csv, HEADER true, NULL '')
CREATE TEMP TABLE _subs (id int, iso3 char(3), sub_order int, code text, name text, basis text, approximate boolean,
                         source text, source_pages text, wkt text);
\copy _subs FROM 'data/sub_columns.csv' WITH (FORMAT csv, HEADER true, NULL '')
INSERT INTO sub_columns (id, iso3, sub_order, code, name, basis, approximate, source, source_pages, area)
  SELECT id, iso3, sub_order, code, name, basis, approximate, source, source_pages,
         CASE WHEN wkt IS NULL THEN NULL ELSE ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_GeomFromText(wkt, 4326)), 3)) END
  FROM _subs;
-- The bulk load is the starting state, not an edit, so it is not written to the change history.
SET LOCAL strat.skip_audit = 'on';
\copy unit_occurrences FROM 'data/unit_occurrences.csv' WITH (FORMAT csv, HEADER true, NULL '')
CREATE TEMP TABLE _contacts (id int, occurrence_id int, side text, type text, points jsonb, teeth int, amplitude numeric,
                             neighbour_occurrence_id int, approximate boolean, basis text, source text, source_pages text, wkt text);
\copy _contacts FROM 'data/contacts.csv' WITH (FORMAT csv, HEADER true, NULL '')
INSERT INTO contacts (id, occurrence_id, side, type, points, teeth, amplitude, neighbour_occurrence_id, approximate, basis,
                      source, source_pages)
  SELECT id, occurrence_id, side, type, points, teeth, amplitude, neighbour_occurrence_id, approximate, basis, source, source_pages
  FROM _contacts;
\copy lateral_links  FROM 'data/lateral_links.csv'  WITH (FORMAT csv, HEADER true, NULL '')
\copy change_history FROM 'data/change_history.csv' WITH (FORMAT csv, HEADER true, NULL '')
-- new rows added later take ids after the loaded ones
SELECT setval(pg_get_serial_sequence('strat.sub_columns', 'id'), (SELECT max(id) FROM sub_columns));
SELECT setval(pg_get_serial_sequence('strat.unit_occurrences', 'id'), (SELECT max(id) FROM unit_occurrences));
SELECT setval(pg_get_serial_sequence('strat.contacts', 'id'), (SELECT max(id) FROM contacts));
SELECT setval(pg_get_serial_sequence('strat.lateral_links', 'id'), (SELECT max(id) FROM lateral_links));
SELECT setval('change_history_id_seq', greatest(1, (SELECT coalesce(max(id), 0) FROM change_history)),
              (SELECT count(*) > 0 FROM change_history));
COMMIT;
-- Quick checks
SELECT 'formations' AS t, count(*) FROM formations UNION ALL
SELECT 'mfs', count(*) FROM mfs UNION ALL
SELECT 'mfs_occurrences', count(*) FROM mfs_occurrences UNION ALL
SELECT 'hiatuses', count(*) FROM hiatuses UNION ALL
SELECT 'bibliography', count(*) FROM bibliography UNION ALL
SELECT 'formation_citations', count(*) FROM formation_citations UNION ALL
SELECT 'sub_columns', count(*) FROM sub_columns UNION ALL
SELECT 'unit_occurrences', count(*) FROM unit_occurrences UNION ALL
SELECT 'contacts', count(*) FROM contacts UNION ALL
SELECT 'lateral_links', count(*) FROM lateral_links;
