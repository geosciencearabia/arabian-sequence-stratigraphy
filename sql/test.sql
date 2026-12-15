-- Checks for the schema and load: run after schema.sql and load.sql on a scratch database.
--   psql -v ON_ERROR_STOP=1 -d <db> -f sql/test.sql
SET search_path = strat, public;
\echo '1. Row counts'
SELECT (SELECT count(*) FROM formations) formations, (SELECT count(*) FROM sub_columns) sub_columns,
       (SELECT count(*) FROM unit_occurrences) occurrences, (SELECT count(*) FROM contacts) contacts,
       (SELECT count(*) FROM lateral_links) links, (SELECT count(*) FROM change_history) history,
       (SELECT count(*) FROM bibliography) bibliography, (SELECT count(*) FROM formation_citations) citations;
\echo '2. Geometry: valid sub-column areas, every contact has a line, share of each area inside its country'
SELECT count(*) FILTER (WHERE area IS NOT NULL AND ST_IsValid(area)) valid_areas, count(*) FILTER (WHERE area IS NULL) no_area FROM sub_columns;
SELECT s.iso3, s.code, round((100 * ST_Area(ST_Intersection(s.area, c.area)) / ST_Area(s.area))::numeric) AS pct_inside_country
  FROM sub_columns s JOIN countries c ON c.iso3 = s.iso3 WHERE s.area IS NOT NULL AND c.area IS NOT NULL ORDER BY 3 LIMIT 5;
SELECT count(*) FILTER (WHERE geom IS NULL) contacts_without_line FROM contacts;
\echo '3. Every occurrence is placed in a sub-column of its own country, inside the time range of its unit'
SELECT count(*) AS wrong_country FROM unit_occurrences o JOIN sub_columns s ON s.id = o.sub_column_id WHERE s.iso3 <> o.country_iso3;
SELECT count(*) AS outside_x FROM unit_occurrences WHERE least(x_tl, x_tr, x_bl, x_br) < 0 OR greatest(x_tl, x_tr, x_bl, x_br) > 1;
\echo '4. Edits are audited with editor and reason'
SET strat.editor = 'test editor'; SET strat.reason = 'test move';
UPDATE unit_occurrences SET top_right_ma = top_right_ma - 0.5 WHERE id = 1;
SELECT editor, table_name, row_id, column_name, old_value, new_value, reason FROM change_history ORDER BY id DESC LIMIT 1;
SELECT pg_sleep(0.05);
SELECT now() AS t_mark \gset
SELECT pg_sleep(0.05);
UPDATE contacts SET type = 'curved' WHERE id = 1;
UPDATE contacts SET points = '[[0,33],[1,31]]' WHERE id = 1;
SELECT id, type, ST_AsText(geom) FROM contacts WHERE id = 1;
\echo '5. History is append-only (both must fail)'
\set ON_ERROR_STOP 0
UPDATE change_history SET editor = 'x' WHERE id = 1;
DELETE FROM change_history;
\set ON_ERROR_STOP 1
\echo '6. Rebuild a row as it stood, then roll back to that moment'
SELECT row_as_of('contacts', 1, :'t_mark') ->> 'type' AS type_then, (row_as_of('contacts', 1, :'t_mark') -> 'points')::text AS points_then;
SELECT rollback_to(:'t_mark') AS undone;
SELECT id, type, points::text, ST_AsText(geom) FROM contacts WHERE id = 1;
\echo '7. Undo a single change, and undo a delete'
SELECT undo_change((SELECT min(id) FROM change_history WHERE table_name = 'unit_occurrences' AND row_id = 1));
SELECT top_right_ma, top_left_ma FROM unit_occurrences WHERE id = 1;
DELETE FROM contacts WHERE id = 2;
SELECT undo_change((SELECT max(id) FROM change_history WHERE table_name = 'contacts' AND row_id = 2 AND column_name = '*'));
SELECT count(*) AS contact_2_back FROM contacts WHERE id = 2;
\echo '8. A second source can be stored next to the preferred one; a second preferred row is refused'
INSERT INTO unit_occurrences (formation_id, country_iso3, sub_column_id, sub_order, piece, x_tl, x_tr, x_bl, x_br, top_left_ma, top_right_ma,
  base_left_ma, base_right_ma, lith_primary, age_quality, draw_order, approximate, basis, source, is_preferred)
  SELECT formation_id, country_iso3, sub_column_id, sub_order, piece, x_tl, x_tr, x_bl, x_br, top_left_ma + 1, top_right_ma + 1, base_left_ma, base_right_ma,
         lith_primary, age_quality, draw_order, true, 'test of a second source', source, false FROM unit_occurrences WHERE id = 3;
\set ON_ERROR_STOP 0
INSERT INTO unit_occurrences (formation_id, country_iso3, sub_column_id, sub_order, piece, x_tl, x_tr, x_bl, x_br, top_left_ma, top_right_ma,
  base_left_ma, base_right_ma, lith_primary, age_quality, draw_order, approximate, basis, source, is_preferred)
  SELECT formation_id, country_iso3, sub_column_id, sub_order, piece, x_tl, x_tr, x_bl, x_br, top_left_ma, top_right_ma, base_left_ma, base_right_ma,
         lith_primary, age_quality, draw_order, true, 'second preferred row', source, true FROM unit_occurrences WHERE id = 3;
\set ON_ERROR_STOP 1
\echo '9. The view the front end reads'
SELECT count(*) AS preferred_rows FROM v_occurrences;
SELECT count(*) AS history_rows FROM change_history;
\echo '10. References: each list, units with citations, a sample unit, no unit tied to one work twice'
SELECT list, count(*), count(doi) AS with_doi FROM bibliography GROUP BY list ORDER BY list;
SELECT count(*) AS duplicate_dois FROM (SELECT doi FROM bibliography WHERE doi IS NOT NULL GROUP BY doi HAVING count(*) > 1) d;
SELECT count(DISTINCT formation_id) AS units_with_citations, count(DISTINCT bibliography_id) AS works_cited_for_units FROM formation_citations;
SELECT country_iso3, name, n, left(citations, 120) AS citations FROM v_formation_citations WHERE name = 'Unayzah Formation';
SELECT count(*) AS duplicate_links FROM (SELECT formation_id, bibliography_id FROM formation_citations GROUP BY 1, 2 HAVING count(*) > 1) d;
\echo '11. Red Sea areas: units from other works, each with its own references; every unit has a rock type'
SELECT f.source, count(*) AS units, min(f.top_ma) AS youngest, max(f.base_ma) AS oldest FROM formations f GROUP BY f.source ORDER BY 2 DESC;
SELECT s.code, s.name, count(o.id) AS placements FROM sub_columns s LEFT JOIN unit_occurrences o ON o.sub_column_id = s.id
  WHERE s.iso3 = 'SAU' GROUP BY s.id, s.code, s.name, s.sub_order ORDER BY s.sub_order;
SELECT count(*) AS added_units_without_refs FROM formations f WHERE f.source <> 'Sharland2001'
  AND NOT EXISTS (SELECT 1 FROM formation_citations c WHERE c.formation_id = f.id);
SELECT rock_type, count(*) FROM formations GROUP BY rock_type;
