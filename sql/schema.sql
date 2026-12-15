-- Geoscience Arabia: Arabian Plate stratigraphy prototype
-- PostgreSQL 14+ with PostGIS 3+. Compiled from Sharland et al. (2001), GeoArabia Special Publication 2, and the works it cites
-- (table bibliography; formation_citations ties each unit to the works cited for it).
-- Ages are in Ma on the Gradstein & Ogg (1996) scale used by that book. Rule: top_ma (younger) < base_ma (older).

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA IF NOT EXISTS strat;
SET search_path = strat, public;

CREATE TABLE sources (
  code        text PRIMARY KEY,
  citation    text NOT NULL,
  publisher   text,
  year        int,
  notes       text
);

CREATE TABLE countries (
  iso3              char(3) PRIMARY KEY,
  name              text NOT NULL UNIQUE,
  display_order     int  NOT NULL,
  centroid_lon      double precision,
  centroid_lat      double precision,
  covered_by_source text NOT NULL DEFAULT 'yes',
  centroid          geometry(Point, 4326),
  area              geometry(MultiPolygon, 4326)          -- Natural Earth 1:50m outline (public domain), from data/country_areas.csv
);
CREATE INDEX countries_area_gix ON countries USING gist (area);

-- The area each country column represents (approximate, hand-drawn from the regions the source names).
CREATE TABLE column_locations (
  iso3          char(3) PRIMARY KEY REFERENCES countries(iso3),
  column_order  int  NOT NULL UNIQUE,
  area_name     text NOT NULL,
  basis         text,
  approximate   boolean NOT NULL DEFAULT true,
  area          geometry(MultiPolygon, 4326)
);
CREATE INDEX column_locations_gix ON column_locations USING gist (area);

CREATE TABLE time_scale (
  id       int PRIMARY KEY,
  rank     text NOT NULL CHECK (rank IN ('era','period','epoch','stage')),
  name     text NOT NULL,
  parent   text,
  base_ma  numeric(7,3) NOT NULL,
  top_ma   numeric(7,3) NOT NULL,
  colour   char(7) NOT NULL CHECK (colour ~ '^#[0-9A-Fa-f]{6}$'),
  scale    text NOT NULL DEFAULT 'GO1996',
  CHECK (top_ma < base_ma),
  UNIQUE (scale, rank, name)
);

CREATE TABLE lithologies (
  code                text PRIMARY KEY,
  name                text NOT NULL,
  colour              char(7) NOT NULL,               -- pale colour drawn under the pattern
  pattern             text NOT NULL,
  pattern_description text,
  flat_colour         char(7) NOT NULL                -- stronger colour for the flat (default) display
);

CREATE TABLE megasequences (
  code              text PRIMARY KEY,                  -- AP1 .. AP11
  plate_setting     text NOT NULL,
  base_ma           numeric(7,3) NOT NULL,
  top_ma            numeric(7,3) NOT NULL,
  start_age_text    text,
  initiating_event  text,
  source_page       int,
  CHECK (top_ma < base_ma)
);

CREATE TABLE mfs (
  code          text PRIMARY KEY,                      -- Sharland code, e.g. K140
  tms           text NOT NULL REFERENCES megasequences(code),
  age_ma        numeric(7,3) NOT NULL,
  age_text      text,
  period_text   text,
  stage_text    text,
  preservation  smallint CHECK (preservation IN (1,2,3)),  -- 1 plate-wide, 2 sub-regional, 3 local
  source_page   int
);

CREATE TABLE formations (
  id              int PRIMARY KEY,
  country_iso3    char(3) NOT NULL REFERENCES countries(iso3),
  name            text NOT NULL,
  rank            text NOT NULL CHECK (rank IN ('Group','Formation','Member','Series')),
  region          text,
  base_ma         numeric(7,3) NOT NULL,
  top_ma          numeric(7,3) NOT NULL,
  lith_primary    text NOT NULL REFERENCES lithologies(code),
  lith_secondary  text REFERENCES lithologies(code),
  age_quality     text NOT NULL CHECK (age_quality IN ('bracketed','one-mfs','estimated','uncertain','published')),  -- published: ages from the unit's own references
  tms             text REFERENCES megasequences(code),
  source_pages    text,
  source          text NOT NULL REFERENCES sources(code),
  rock_type       text NOT NULL DEFAULT 'sedimentary' CHECK (rock_type IN ('sedimentary','hard')),  -- hard rocks are planned
  CHECK (top_ma < base_ma),
  UNIQUE (country_iso3, name, region)
);
CREATE INDEX formations_age_idx ON formations (country_iso3, top_ma, base_ma);
CREATE INDEX formations_rock_idx ON formations (rock_type);

CREATE TABLE bibliography (                            -- every work in the book's reference lists, plus the book itself
  id              int PRIMARY KEY,
  short_citation  text NOT NULL,                       -- as shown in popups: Author (year), Author and Author (year), Author et al. (year)
  authors         text NOT NULL,
  pub_year        text NOT NULL,                       -- text: keeps suffixes (1998a) and 'in press'
  reference       text NOT NULL,                       -- the full reference as listed
  doi             text CHECK (doi ~ '^10\.[0-9]{4,}/\S+$'),   -- from Crossref, matched on journal, volume, first page and year; NULL when none found
  list            text NOT NULL CHECK (list IN ('source','cited','other relevant','added')),  -- added: works used for units the book does not give (Red Sea areas)
  source          text NOT NULL REFERENCES sources(code),
  source_page     int
);

CREATE TABLE formation_citations (                     -- link table: works cited for a unit
  id              int PRIMARY KEY,
  formation_id    int NOT NULL REFERENCES formations(id) ON DELETE CASCADE,
  bibliography_id int NOT NULL REFERENCES bibliography(id),
  source          text NOT NULL REFERENCES sources(code),
  source_page     int,                                 -- page of the book where the unit and the citation appear together
  basis           text,
  UNIQUE (formation_id, bibliography_id)
);
CREATE INDEX formation_citations_bib_idx ON formation_citations (bibliography_id);

CREATE TABLE members (
  id            int PRIMARY KEY,
  formation_id  int NOT NULL REFERENCES formations(id) ON DELETE CASCADE,
  name          text NOT NULL,
  base_ma       numeric(7,3),
  top_ma        numeric(7,3),
  CHECK (top_ma IS NULL OR base_ma IS NULL OR top_ma < base_ma)
);

CREATE TABLE mfs_occurrences (                         -- link table: where each MFS is identified
  id            int PRIMARY KEY,
  mfs_code      text NOT NULL REFERENCES mfs(code),
  country_iso3  char(3) NOT NULL REFERENCES countries(iso3),
  formation_id  int REFERENCES formations(id),
  status        text NOT NULL CHECK (status IN ('present','uncertain','absent')),
  position      text CHECK (position IN ('base','lower','middle','upper','top','within','')),
  area_label    text,
  source_page   int
);
CREATE INDEX mfs_occ_idx ON mfs_occurrences (country_iso3, mfs_code);

CREATE TABLE hiatuses (
  id            int PRIMARY KEY,
  country_iso3  char(3) NOT NULL REFERENCES countries(iso3),
  top_ma        numeric(7,3) NOT NULL,
  base_ma       numeric(7,3) NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('unconformity','gap','not-compiled')),
  name          text,
  tms           text,
  note          text,
  CHECK (top_ma < base_ma)
);

CREATE TABLE wells (                                   -- for later: well-based columns
  id            bigserial PRIMARY KEY,
  name          text NOT NULL,
  country_iso3  char(3) REFERENCES countries(iso3),
  operator      text,
  spud_year     int,
  kb_elev_m     numeric,
  td_m          numeric,
  location      geometry(Point, 4326) NOT NULL,
  source        text REFERENCES sources(code)
);
CREATE INDEX wells_gix ON wells USING gist (location);

CREATE TABLE well_tops (                               -- for later: formation tops picked in wells
  id            bigserial PRIMARY KEY,
  well_id       bigint NOT NULL REFERENCES wells(id) ON DELETE CASCADE,
  formation_id  int REFERENCES formations(id),
  mfs_code      text REFERENCES mfs(code),
  depth_md_m    numeric NOT NULL,
  CHECK (formation_id IS NOT NULL OR mfs_code IS NOT NULL)
);

-- A formation must contain the age of every MFS linked to it (present identifications only).
CREATE OR REPLACE FUNCTION check_mfs_in_formation() RETURNS trigger AS $$
DECLARE a numeric; f record;
BEGIN
  IF NEW.formation_id IS NULL OR NEW.status <> 'present' THEN RETURN NEW; END IF;
  SELECT age_ma INTO a FROM mfs WHERE code = NEW.mfs_code;
  SELECT top_ma, base_ma, name INTO f FROM formations WHERE id = NEW.formation_id;
  IF a < f.top_ma OR a > f.base_ma THEN
    RAISE EXCEPTION 'MFS % (% Ma) lies outside % (% to % Ma)', NEW.mfs_code, a, f.name, f.base_ma, f.top_ma;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER mfs_occ_age_check BEFORE INSERT OR UPDATE ON mfs_occurrences
  FOR EACH ROW EXECUTE FUNCTION check_mfs_in_formation();

-- ---------------------------------------------------------------------------------------------------------
-- Sub-columns, unit occurrences, lateral contacts and the change history (round 3).
-- Every row carries its own source, so values from different references can sit side by side; the row
-- marked is_preferred is the one drawn. Contacts and sub-column outlines built from the book's wording are
-- flagged approximate.

-- Named areas inside a country column (e.g. Iraq: West, South, Central, North).
CREATE TABLE sub_columns (
  id            int GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  iso3          char(3) NOT NULL REFERENCES countries(iso3),
  sub_order     int  NOT NULL,                        -- 1 = leftmost
  code          text NOT NULL,
  name          text NOT NULL,
  basis         text,
  approximate   boolean NOT NULL DEFAULT true,
  source        text NOT NULL REFERENCES sources(code),
  source_pages  text,
  area          geometry(MultiPolygon, 4326),         -- approximate outline for the map
  UNIQUE (iso3, sub_order),
  UNIQUE (iso3, code)
);
CREATE INDEX sub_columns_gix ON sub_columns USING gist (area);

-- One unit (or one stacked piece of it) drawn in one sub-column. x runs from 0 (left edge of the sub-column) to 1 (right edge); each corner
-- has its own age, so a top or base can slope (diachronous contact).
CREATE TABLE unit_occurrences (
  id              int GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  formation_id    int NOT NULL REFERENCES formations(id) ON DELETE CASCADE,
  country_iso3    char(3) NOT NULL REFERENCES countries(iso3),
  sub_column_id   int NOT NULL REFERENCES sub_columns(id),
  sub_order       int NOT NULL,
  piece           int NOT NULL DEFAULT 1,              -- a unit beside overlapping units can be drawn in stacked pieces
  x_tl            numeric(6,4) NOT NULL CHECK (x_tl BETWEEN 0 AND 1),
  x_tr            numeric(6,4) NOT NULL CHECK (x_tr BETWEEN 0 AND 1),
  x_bl            numeric(6,4) NOT NULL CHECK (x_bl BETWEEN 0 AND 1),
  x_br            numeric(6,4) NOT NULL CHECK (x_br BETWEEN 0 AND 1),
  top_left_ma     numeric(7,3) NOT NULL,
  top_right_ma    numeric(7,3) NOT NULL,
  base_left_ma    numeric(7,3) NOT NULL,
  base_right_ma   numeric(7,3) NOT NULL,
  lith_primary    text NOT NULL REFERENCES lithologies(code),
  lith_secondary  text REFERENCES lithologies(code),
  age_quality     text NOT NULL CHECK (age_quality IN ('bracketed','one-mfs','estimated','uncertain','published')),  -- published: ages from the unit's own references
  draw_order      int  NOT NULL DEFAULT 0,             -- higher draws on top (lenses)
  approximate     boolean NOT NULL DEFAULT false,
  basis           text,
  source          text NOT NULL REFERENCES sources(code),
  source_pages    text,
  is_preferred    boolean NOT NULL DEFAULT true,
  CHECK (x_tl < x_tr AND x_bl < x_br),
  CHECK (top_left_ma < base_left_ma AND top_right_ma < base_right_ma)
);
CREATE UNIQUE INDEX unit_occ_preferred_uix ON unit_occurrences (formation_id, sub_column_id, piece) WHERE is_preferred;
CREATE INDEX unit_occ_sub_idx ON unit_occurrences (sub_column_id, top_left_ma, base_left_ma);

-- A decorated edge of an occurrence. points are (x, age) pairs along that edge in sub-column space; the
-- renderer builds the drawn path from the type, the tooth count and the amplitude (share of the sub-column width).
CREATE TABLE contacts (
  id                       int GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  occurrence_id            int NOT NULL REFERENCES unit_occurrences(id) ON DELETE CASCADE,
  side                     text NOT NULL CHECK (side IN ('top','right','base','left')),
  type                     text NOT NULL CHECK (type IN ('straight','zigzag','curved','pinch-out','unconformity')),
  points                   jsonb NOT NULL,
  teeth                    int CHECK (teeth IS NULL OR teeth BETWEEN 1 AND 60),
  amplitude                numeric(5,3) CHECK (amplitude IS NULL OR amplitude BETWEEN 0 AND 1),
  neighbour_occurrence_id  int REFERENCES unit_occurrences(id) ON DELETE SET NULL,
  approximate              boolean NOT NULL DEFAULT true,
  basis                    text,
  source                   text NOT NULL REFERENCES sources(code),
  source_pages             text,
  geom                     geometry(LineString, 0),   -- chart space: x across the country column (sub-column order - 1 + x), y = age in Ma
  UNIQUE (occurrence_id, side)
);
CREATE INDEX contacts_gix ON contacts USING gist (geom);

-- Which unit passes laterally into which, as stated in the source.
CREATE TABLE lateral_links (
  id                 int GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  country_iso3       char(3) NOT NULL REFERENCES countries(iso3),
  from_formation_id  int NOT NULL REFERENCES formations(id) ON DELETE CASCADE,
  to_formation_id    int NOT NULL REFERENCES formations(id) ON DELETE CASCADE,
  relation           text NOT NULL CHECK (relation IN ('passes-laterally-into','interfingers-with','grades-into',
                       'equivalent-to','progrades-over','pinches-out-into','diachronous-contact')),
  contact_type       text CHECK (contact_type IN ('straight','zigzag','curved','pinch-out','unconformity')),
  source             text NOT NULL REFERENCES sources(code),
  source_pages       text,
  note               text,
  CHECK (from_formation_id <> to_formation_id)
);

-- Append-only record of every change to occurrences and contacts. Any earlier state can be rebuilt by
-- replaying old_value back from the newest change, and any single change can be undone.
CREATE TABLE change_history (
  id           bigserial PRIMARY KEY,
  changed_at   timestamptz NOT NULL DEFAULT now(),
  editor       text NOT NULL,
  table_name   text NOT NULL,
  row_id       int  NOT NULL,
  column_name  text NOT NULL,                         -- '*' for a whole-row insert or delete
  old_value    jsonb,
  new_value    jsonb,
  reason       text,
  source       text
);
CREATE INDEX change_history_row_idx ON change_history (table_name, row_id, changed_at);

CREATE OR REPLACE FUNCTION change_history_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'change_history is append-only: % is not allowed', TG_OP;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER change_history_no_update BEFORE UPDATE OR DELETE ON change_history
  FOR EACH ROW EXECUTE FUNCTION change_history_append_only();
CREATE TRIGGER change_history_no_truncate BEFORE TRUNCATE ON change_history
  FOR EACH STATEMENT EXECUTE FUNCTION change_history_append_only();

-- Audit trigger: writes one history row per changed column. Set the editor and reason for a session with
--   SET strat.editor = 'name'; SET strat.reason = 'why';   (bulk loads set strat.skip_audit = 'on')
CREATE OR REPLACE FUNCTION audit_row() RETURNS trigger AS $$
DECLARE
  o jsonb; n jsonb; k text;
  ed text := coalesce(nullif(current_setting('strat.editor', true), ''), current_user);
  rs text := nullif(current_setting('strat.reason', true), '');
BEGIN
  IF current_setting('strat.skip_audit', true) = 'on' THEN RETURN coalesce(NEW, OLD); END IF;
  IF TG_OP = 'INSERT' THEN
    INSERT INTO change_history (editor, table_name, row_id, column_name, old_value, new_value, reason, source)
      VALUES (ed, TG_TABLE_NAME, NEW.id, '*', NULL, to_jsonb(NEW), rs, NEW.source);
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO change_history (editor, table_name, row_id, column_name, old_value, new_value, reason, source)
      VALUES (ed, TG_TABLE_NAME, OLD.id, '*', to_jsonb(OLD), NULL, rs, OLD.source);
    RETURN OLD;
  END IF;
  o := to_jsonb(OLD); n := to_jsonb(NEW);
  FOR k IN SELECT jsonb_object_keys(n) LOOP
    IF k <> 'geom' AND (o -> k) IS DISTINCT FROM (n -> k) THEN
      INSERT INTO change_history (editor, table_name, row_id, column_name, old_value, new_value, reason, source)
        VALUES (ed, TG_TABLE_NAME, NEW.id, k, o -> k, n -> k, rs, NEW.source);
    END IF;
  END LOOP;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER unit_occurrences_audit AFTER INSERT OR UPDATE OR DELETE ON unit_occurrences
  FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER contacts_audit AFTER INSERT OR UPDATE OR DELETE ON contacts
  FOR EACH ROW EXECUTE FUNCTION audit_row();

-- Keep a contact's chart-space line in step with its points.
CREATE OR REPLACE FUNCTION contact_geom() RETURNS trigger AS $$
DECLARE off int;
BEGIN
  SELECT sub_order - 1 INTO off FROM unit_occurrences WHERE id = NEW.occurrence_id;
  NEW.geom := ST_MakeLine(ARRAY(SELECT ST_MakePoint(off + (p ->> 0)::float8, (p ->> 1)::float8)
                                FROM jsonb_array_elements(NEW.points) WITH ORDINALITY AS e(p, i) ORDER BY i));
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER contacts_geom BEFORE INSERT OR UPDATE OF points, occurrence_id ON contacts
  FOR EACH ROW EXECUTE FUNCTION contact_geom();

-- Undo one change: writes the old value back (the undo is itself recorded in the history).
CREATE OR REPLACE FUNCTION undo_change(change_id bigint) RETURNS void AS $$
DECLARE h change_history; tbl regclass;
BEGIN
  SELECT * INTO h FROM change_history WHERE id = change_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'no change %', change_id; END IF;
  IF h.table_name NOT IN ('unit_occurrences', 'contacts') THEN RAISE EXCEPTION 'cannot undo %', h.table_name; END IF;
  tbl := format('strat.%I', h.table_name)::regclass;
  PERFORM set_config('strat.reason', 'undo of change ' || change_id, true);
  IF h.column_name = '*' AND h.old_value IS NULL THEN
    EXECUTE format('DELETE FROM %s WHERE id = $1', tbl) USING h.row_id;
  ELSIF h.column_name = '*' THEN
    EXECUTE format('INSERT INTO %s SELECT * FROM jsonb_populate_record(NULL::%s, $1)', tbl, tbl) USING h.old_value;
  ELSE
    EXECUTE format('UPDATE %1$s t SET %2$I = (jsonb_populate_record(NULL::%1$s, jsonb_build_object(%3$L, $1))).%2$I WHERE id = $2',
                   tbl, h.column_name, h.column_name) USING h.old_value, h.row_id;
  END IF;
END $$ LANGUAGE plpgsql;

-- Roll occurrences and contacts back to how they stood at a moment: undoes every later change, newest first.
CREATE OR REPLACE FUNCTION rollback_to(at timestamptz) RETURNS int AS $$
DECLARE r record; n int := 0; last_id bigint;
BEGIN
  SELECT max(id) INTO last_id FROM change_history;
  FOR r IN SELECT id FROM change_history WHERE changed_at > at AND id <= coalesce(last_id, 0)
             AND table_name IN ('unit_occurrences', 'contacts') ORDER BY id DESC LOOP
    PERFORM undo_change(r.id);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql;

-- How a row looked at a moment, rebuilt from its current state and the history.
CREATE OR REPLACE FUNCTION row_as_of(tbl text, rid int, at timestamptz) RETURNS jsonb AS $$
DECLARE cur jsonb; r record;
BEGIN
  EXECUTE format('SELECT to_jsonb(t) FROM strat.%I t WHERE id = $1', tbl) INTO cur USING rid;
  FOR r IN SELECT * FROM change_history WHERE table_name = tbl AND row_id = rid AND changed_at > at ORDER BY id DESC LOOP
    IF r.column_name = '*' THEN cur := r.old_value;
    ELSE cur := jsonb_set(coalesce(cur, '{}'::jsonb), ARRAY[r.column_name], coalesce(r.old_value, 'null'::jsonb));
    END IF;
  END LOOP;
  RETURN cur;
END $$ LANGUAGE plpgsql;

-- Views the web front end will read through an API later.
CREATE OR REPLACE VIEW v_column_units AS
  SELECT f.*, c.name AS country_name, c.display_order, l.flat_colour AS lith_colour, l.colour AS lith_pattern_colour, l.pattern AS lith_pattern
  FROM formations f JOIN countries c ON c.iso3 = f.country_iso3 JOIN lithologies l ON l.code = f.lith_primary;

CREATE OR REPLACE VIEW v_mfs_by_country AS
  SELECT o.*, m.age_ma, m.preservation, f.name AS formation_name
  FROM mfs_occurrences o JOIN mfs m ON m.code = o.mfs_code LEFT JOIN formations f ON f.id = o.formation_id;

CREATE OR REPLACE VIEW v_occurrences AS
  SELECT o.*, f.name AS formation_name, s.code AS sub_code, s.name AS sub_name, l.flat_colour, l.colour AS pattern_colour, l.pattern
  FROM unit_occurrences o JOIN formations f ON f.id = o.formation_id JOIN sub_columns s ON s.id = o.sub_column_id
  JOIN lithologies l ON l.code = o.lith_primary WHERE o.is_preferred;

CREATE OR REPLACE VIEW v_formation_citations AS        -- short citations per unit, oldest first, as the popup shows them
  SELECT f.id AS formation_id, f.country_iso3, f.name,
         string_agg(b.short_citation, '; ' ORDER BY b.pub_year, b.short_citation) AS citations, count(*) AS n
  FROM formation_citations fc JOIN formations f ON f.id = fc.formation_id JOIN bibliography b ON b.id = fc.bibliography_id
  GROUP BY f.id, f.country_iso3, f.name;
