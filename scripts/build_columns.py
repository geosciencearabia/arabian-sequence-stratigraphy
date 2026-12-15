#!/usr/bin/env python3
"""Build the sub-column tables from the base tables.

Usage: python3 -I scripts/build_columns.py <data_dir> <subcolumns.json> <contacts_src.json>

Reads   data/formations.csv, data/hiatuses.csv, data/countries.csv
Writes  data/sub_columns.csv, data/unit_occurrences.csv, data/contacts.csv,
        data/lateral_links.csv, data/change_history.csv (header only)

Model
- A country column is split into named sub-columns (areas). Each formation is placed in every
  sub-column its region covers. Usually that is one occurrence; where it shares the sub-column with
  overlapping units it can be drawn in a few stacked pieces (piece 1, 2, ...) that widen into free space.
- An occurrence stores its four corners: x from 0 (left edge of the sub-column) to 1 (right edge)
  and an age for each corner, so tops and bases can slope.
- Units that overlap in time inside one sub-column are laid side by side in lanes. A short unit
  that sits inside a much longer one is drawn over it as a lens instead.
- A contact is one decorated edge of an occurrence: zigzag (interfingering), curved (gradational),
  pinch-out (wedge ending in a point) or unconformity (wavy). Edges with no contact are straight.
  Contacts come from book-supported relations in contacts_src.json and from gaps that coincide
  with a named unconformity. All generated shapes are marked approximate.
"""
import csv, json, os, sys
from collections import defaultdict

SRC = 'Sharland2001'
MINOR = 0.2      # overlap below this share of the shorter unit is ignored (younger drawn on top)
LENS_IN = 0.8    # a short unit at least this much inside a long one ...
LENS_LEN = 0.5   # ... and no longer than this share of it becomes a lens


def rd(path):
    with open(path, newline='', encoding='utf-8') as fh:
        return list(csv.DictReader(fh))


def wr(path, cols, rows):
    with open(path, 'w', newline='', encoding='utf-8') as fh:
        w = csv.writer(fh)
        w.writerow(cols)
        for r in rows:
            w.writerow(['' if r.get(c) is None else fmt(r.get(c)) for c in cols])


def fmt(v):
    if isinstance(v, bool):
        return 'true' if v else 'false'
    if isinstance(v, float):
        return ('%.4f' % v).rstrip('0').rstrip('.')
    if isinstance(v, (list, dict)):
        return json.dumps(v, separators=(',', ':'))
    return v


def overlap(a, b):
    return max(0.0, min(a['base'], b['base']) - max(a['top'], b['top']))


def length(a):
    return max(a['base'] - a['top'], 0.01)


def relation(a, b):
    """How two units in one sub-column relate: None, 'minor', 'lens-a', 'lens-b' or 'conflict'."""
    ov = overlap(a, b)
    if ov <= 0:
        return None
    la, lb = length(a), length(b)
    short = min(la, lb)
    if ov < MINOR * short:
        return 'minor'
    if la <= lb and ov >= LENS_IN * la and la <= LENS_LEN * lb:
        return 'lens-a'
    if lb < la and ov >= LENS_IN * lb and lb <= LENS_LEN * la:
        return 'lens-b'
    return 'conflict'


def lanes_for(units, prefs):
    """Assign lanes to units that overlap in time. units: list of dicts; prefs: id -> 0..1 (0 left, 1 right).
    Returns (k, {id: [first lane, last lane]})."""
    order = sorted(units, key=lambda u: (u['top'], -u['base']))

    def fits(u, lane, placed):
        return all(relation(u, v) in (None, 'minor') for v in placed[lane])

    def colour(k, use_pref):
        placed = [[] for _ in range(k)]
        out = {}
        for u in order:
            cands = [i for i in range(k) if fits(u, i, placed)]
            if not cands:
                return None
            if use_pref:
                want = prefs[u['id']] * (k - 1)
                cands.sort(key=lambda i: (abs(i - want), i))
            out[u['id']] = cands[0]
            placed[cands[0]].append(u)
        return out

    k = 1
    while colour(k, False) is None:
        k += 1
    best = colour(k, True) or colour(k, False)
    return k, {i: [l, l] for i, l in best.items()}


def staircase(units, k, span):
    """Widen each unit into lanes that are empty beside it, interval by interval, so units fill the
    sub-column wherever nothing else is there. Returns {id: [(top, base, x0, x1), ...]} pieces."""
    cuts = sorted({u['top'] for u in units} | {u['base'] for u in units})
    rows = defaultdict(list)
    for t0, t1 in zip(cuts, cuts[1:]):
        here = [u for u in units if u['top'] <= t0 + 1e-9 and u['base'] >= t1 - 1e-9]
        if not here:
            continue
        occ = [[] for _ in range(k)]
        for u in here:
            a, b = span[u['id']]
            for l in range(a, b + 1):
                occ[l].append(u['id'])
        cur = {u['id']: list(span[u['id']]) for u in here}
        for u in sorted(here, key=lambda u: span[u['id']][0]):
            a, b = cur[u['id']]
            while a > 0 and not occ[a - 1]:
                a -= 1
                occ[a].append(u['id'])
            while b < k - 1 and not occ[b + 1]:
                b += 1
                occ[b].append(u['id'])
            cur[u['id']] = [a, b]
        for u in here:
            a, b = cur[u['id']]
            rows[u['id']].append((t0, t1, a / k, (b + 1) / k))
    out = {}
    for uid, segs in rows.items():
        segs.sort()
        merged = []
        for t0, t1, x0, x1 in segs:
            if merged and merged[-1][3] == x0 and merged[-1][2] == x1 and abs(merged[-1][1] - t0) < 1e-9 and (merged[-1][2], merged[-1][3]) == (x0, x1):
                pass
            if merged and abs(merged[-1][1] - t0) < 1e-9 and (merged[-1][2], merged[-1][3]) == (x0, x1):
                merged[-1] = (merged[-1][0], t1, x0, x1)
            else:
                merged.append((t0, t1, x0, x1))
        out[uid] = merged
    return out


def main(data_dir, sub_json, contacts_json):
    F = rd(os.path.join(data_dir, 'formations.csv'))
    H = rd(os.path.join(data_dir, 'hiatuses.csv'))
    C = rd(os.path.join(data_dir, 'countries.csv'))
    SUB = json.load(open(sub_json, encoding='utf-8'))['countries']
    CON = json.load(open(contacts_json, encoding='utf-8'))
    fid = {(f['country_iso3'], f['name']): int(f['id']) for f in F}
    fby = {int(f['id']): f for f in F}

    # ---- sub-columns
    # ids: the book's sub-columns first, then those added from other works, so earlier ids stay the same
    subs, sub_id = [], {}
    order = [(c['iso3'], i, s) for c in sorted(C, key=lambda r: int(r['display_order'])) for i, s in enumerate(SUB[c['iso3']]['subs'], 1)]
    order = [x for x in order if not x[2].get('added')] + [x for x in order if x[2].get('added')]
    for iso, i, s in order:
        ring = s.get('ring')
        wkt = None
        if ring:
            pts = ring + [ring[0]] if ring[0] != ring[-1] else ring
            wkt = 'MULTIPOLYGON(((' + ','.join('%g %g' % (x, y) for x, y in pts) + ')))'
        sid = len(subs) + 1
        sub_id[(iso, i)] = sid
        subs.append(dict(id=sid, iso3=iso, sub_order=i, code=s['code'], name=s['name'],
                         basis=s.get('basis', ''), approximate=True, source=s.get('source', SRC),
                         source_pages=s.get('pages', ''), wkt=wkt))

    def sub_range(f):
        d = SUB[f['country_iso3']]
        n = len(d['subs'])
        if n == 1:
            return 1, 1
        r = d['regions'].get(f['region'])
        return (r[0], r[1]) if r else (1, n)

    # links by country, both directions
    links = [l for l in CON['links']]
    linked = defaultdict(set)
    for l in links:
        a, b = fid[(l['iso3'], l['from'])], fid[(l['iso3'], l['to'])]
        linked[a].add(b)
        linked[b].add(a)
    side_link = {}
    for l in links:
        if l['contact'] in ('zigzag', 'curved'):
            a, b = fid[(l['iso3'], l['from'])], fid[(l['iso3'], l['to'])]
            side_link[(a, b)] = side_link[(b, a)] = True
    hint = {iso: {fid[(iso, n)]: i / max(1, len(L) - 1) for i, n in enumerate(L)}
            for iso, L in CON['lane_order'].items()}

    occ = []
    occ_at = {}          # (formation_id, sub_order) -> occurrence
    for c in sorted(C, key=lambda r: int(r['display_order'])):
        iso = c['iso3']
        n = len(SUB[iso]['subs'])
        units = [f for f in F if f['country_iso3'] == iso]
        for s in range(1, n + 1):
            here = []
            for f in units:
                a, b = sub_range(f)
                if a <= s <= b:
                    here.append(dict(id=int(f['id']), top=float(f['top_ma']), base=float(f['base_ma']),
                                     L=a < s, R=b > s, f=f))
            # lens detection
            ids_here = {u['id'] for u in here}
            forced = {u['id'] for u in here if any(p in ids_here and side_link.get((u['id'], p)) for p in linked[u['id']])}
            lens_host = {}
            for u in here:
                if u['id'] in forced:
                    continue
                best = None
                for v in here:
                    if v is u:
                        continue
                    r = relation(u, v)
                    if r == 'lens-a' and (best is None or length(v) < length(best)):
                        best = v
                if best is not None:
                    lens_host[u['id']] = best
            majors = [u for u in here if u['id'] not in lens_host]
            # conflict components among majors
            comp, seen = [], set()
            for u in majors:
                if u['id'] in seen:
                    continue
                stack, grp = [u], []
                seen.add(u['id'])
                while stack:
                    x = stack.pop()
                    grp.append(x)
                    for y in majors:
                        if y['id'] not in seen and relation(x, y) not in (None, 'minor'):
                            seen.add(y['id'])
                            stack.append(y)
                comp.append(grp)
            pieces = {}
            for grp in comp:
                if len(grp) == 1:
                    u = grp[0]
                    pieces[u['id']] = [(u['top'], u['base'], 0.0, 1.0)]
                    continue
                prefs = {}
                hh = hint.get(iso, {})
                ranked = sorted((u for u in grp if u['id'] in hh), key=lambda u: hh[u['id']])
                rank = {u['id']: (i / (len(ranked) - 1) if len(ranked) > 1 else 0.5) for i, u in enumerate(ranked)}
                for u in grp:
                    if u['L'] and not u['R']:
                        p = 0.0
                    elif u['R'] and not u['L']:
                        p = 1.0
                    else:
                        p = rank.get(u['id'], 0.5)
                    prefs[u['id']] = p
                k, span = lanes_for(grp, prefs)
                pieces.update(staircase(grp, k, span))
            for u in here:
                f = u['f']
                basis = 'Region in source: ' + (f['region'] or 'not stated')
                if u['id'] in lens_host:
                    h = lens_host[u['id']]
                    hp = max(pieces.get(h['id'], [(h['top'], h['base'], 0.0, 1.0)]),
                             key=lambda p: max(0.0, min(p[1], u['base']) - max(p[0], u['top'])))
                    plist = [(u['top'], u['base'], hp[2], hp[3])]
                    draw = 1
                    basis += '; drawn as a lens within ' + h['f']['name']
                else:
                    plist = pieces[u['id']]
                    draw = 0
                for n_, (t0, t1, x0, x1) in enumerate(plist, 1):
                    o = dict(id=len(occ) + 1, formation_id=u['id'], country_iso3=iso, sub_column_id=sub_id[(iso, s)],
                             sub_order=s, piece=n_, x_tl=x0, x_tr=x1, x_bl=x0, x_br=x1,
                             top_left_ma=t0, top_right_ma=t0, base_left_ma=t1, base_right_ma=t1,
                             lith_primary=f['lith_primary'], lith_secondary=f['lith_secondary'] or None,
                             age_quality=f['age_quality'], draw_order=draw,
                             approximate=(x0, x1) != (0.0, 1.0) or draw > 0 or len(plist) > 1,
                             basis=basis + ('; drawn in %d steps beside overlapping units' % len(plist) if len(plist) > 1 else ''),
                             source=f['source'], source_pages=f['source_pages'], is_preferred=True,
                             host=lens_host[u['id']]['id'] if u['id'] in lens_host else None)
                    occ.append(o)
                    occ_at.setdefault((u['id'], s), []).append(o)

    # ids: occurrences of the book's units first, then those of units added from other works (stable ids)
    added = lambda o: fby[o['formation_id']]['source'] != SRC
    occ.sort(key=lambda o: (added(o), o['id']))
    for i, o in enumerate(occ, 1):
        o['id'] = i

    contacts = []

    def add_contact(o, side, typ, pts, neighbour=None, teeth=None, amp=None, pages='', note='', src=SRC):
        contacts.append(dict(id=len(contacts) + 1, occurrence_id=o['id'], side=side, type=typ, points=pts,
                             teeth=teeth, amplitude=amp, neighbour_occurrence_id=neighbour['id'] if neighbour else None,
                             approximate=True, basis=note, source=src, source_pages=pages,
                             sub_order=o['sub_order'], country_iso3=o['country_iso3']))

    def has_contact(o, side):
        return any(c['occurrence_id'] == o['id'] and c['side'] == side for c in contacts)

    def teeth_for(span_ma):
        return max(3, min(14, round(span_ma / 1.2)))

    # ---- diachronous contacts: slope a shared boundary across the sub-columns holding both units
    for d in CON.get('diachronous', []):
        lo, up = fid[(d['iso3'], d['lower'])], fid[(d['iso3'], d['upper'])]
        ss = sorted(s for (fi, s) in occ_at if fi == lo and (up, s) in occ_at)
        if not ss:
            continue
        g0, g1 = ss[0] - 1, ss[-1]
        age = lambda g: d['left_ma'] + (d['right_ma'] - d['left_ma']) * (g - g0) / (g1 - g0)
        for s in ss:
            a = min(occ_at[(lo, s)], key=lambda o: o['top_left_ma'])
            b = max(occ_at[(up, s)], key=lambda o: o['base_left_ma'])
            if (a['x_tl'], a['x_tr']) != (b['x_bl'], b['x_br']):
                continue
            l, r = age(s - 1 + a['x_tl']), age(s - 1 + a['x_tr'])
            a['top_left_ma'], a['top_right_ma'] = l, r
            b['base_left_ma'], b['base_right_ma'] = l, r
            for o in (a, b):
                o['approximate'] = True
                o['basis'] += '; diachronous contact, slope drawn approximately'
            add_contact(a, 'top', d['contact'], [[a['x_tl'], l], [a['x_tr'], r]], b, teeth=None, amp=0.08,
                        pages=d['pages'], note=d['note'])

    # ---- shape overrides
    for sh in CON.get('shapes', []):
        ps = occ_at.get((fid[(sh['iso3'], sh['unit'])], sh['sub']))
        if not ps:
            continue
        o = ps[0] if 'top_ma' not in sh else min(ps, key=lambda p: p['top_left_ma'])
        if 'top_ma' in sh:
            # the unit reaches up to the overlying unit beneath the pinching wedge, which is drawn on top
            o['top_left_ma'] = o['top_right_ma'] = sh['top_ma']
            o['basis'] += '; reaches the overlying unit where the wedge above it has pinched out (the wedge is drawn over it)'
        if sh.get('shape') == 'pinch-right':
            tx, ta = sh['tip']
            o['x_tr'] = o['x_br'] = round(tx / 2, 3)
            o['draw_order'] = max(o['draw_order'], 1)
            add_contact(o, 'right', 'pinch-out', [[o['x_tr'], o['top_right_ma']], [tx, ta], [o['x_br'], o['base_right_ma']]],
                        pages=sh['pages'], note=sh['note'])
        o['approximate'] = True

    def top_of(o):
        return min(o['top_left_ma'], o['top_right_ma'])

    def base_of(o):
        return max(o['base_left_ma'], o['base_right_ma'])

    # ---- lateral links
    link_rows = []
    for l in links:
        a, b = fid[(l['iso3'], l['from'])], fid[(l['iso3'], l['to'])]
        link_rows.append(dict(id=len(link_rows) + 1, country_iso3=l['iso3'], from_formation_id=a, to_formation_id=b,
                              relation=l['relation'], contact_type=l['contact'], source=SRC, source_pages=l['pages'],
                              note=l['note']))
        sa = sorted({s for (fi, s) in occ_at if fi == a})
        sb = sorted({s for (fi, s) in occ_at if fi == b})
        done = False
        for s in sorted(set(sa) & set(sb)):
            PA, PB = occ_at[(a, s)], occ_at[(b, s)]
            lens = next((p for p in PA if p['host'] == b), None) or next((p for p in PB if p['host'] == a), None)
            if lens is not None:
                if l['contact'] != 'pinch-out' or has_contact(lens, 'right') or has_contact(lens, 'left'):
                    done = True
                    continue
                host_f = b if lens['formation_id'] == a else a
                w = lens['x_tr'] - lens['x_tl']
                first = CON['lane_order'].get(l['iso3'], [])[:1]
                left_side = lens['x_tl'] == 0.0 and (fby[lens['formation_id']]['name'] in first or lens['formation_id'] == a)
                mid = (lens['top_left_ma'] + lens['base_left_ma']) / 2
                hostp = next(iter(occ_at[(host_f, s)]))
                if left_side:
                    lens['x_tr'] = lens['x_br'] = lens['x_tl'] + w * 0.45
                    add_contact(lens, 'right', 'pinch-out',
                                [[lens['x_tr'], lens['top_right_ma']], [lens['x_tl'] + w * 0.85, mid], [lens['x_br'], lens['base_right_ma']]],
                                hostp, pages=l['pages'], note=l['note'])
                else:
                    lens['x_tl'] = lens['x_bl'] = lens['x_tr'] - w * 0.45
                    add_contact(lens, 'left', 'pinch-out',
                                [[lens['x_tl'], lens['top_left_ma']], [lens['x_tr'] - w * 0.85, mid], [lens['x_bl'], lens['base_left_ma']]],
                                hostp, pages=l['pages'], note=l['note'])
                lens['basis'] += '; pinches out into ' + fby[host_f]['name']
                done = True
                continue
            # side by side pieces
            here_done = False
            for A in PA:
                for B in PB:
                    ov_top, ov_base = max(top_of(A), top_of(B)), min(base_of(A), base_of(B))
                    if ov_base - ov_top <= 0.05:
                        continue
                    if abs(A['x_tr'] - B['x_tl']) < 1e-6:
                        L, R = A, B
                    elif abs(B['x_tr'] - A['x_tl']) < 1e-6:
                        L, R = B, A
                    else:
                        continue
                    if has_contact(L, 'right'):
                        continue
                    add_contact(L, 'right', l['contact'], [[L['x_tr'], ov_top], [L['x_tr'], ov_base]], R,
                                teeth=teeth_for(ov_base - ov_top), amp=0.12, pages=l['pages'], note=l['note'])
                    done = here_done = True
            if not here_done and l['contact'] == 'curved':
                # stacked: the lower unit's top meets the upper unit's base
                lo_f, up_f = (a, b) if float(fby[a]['top_ma']) >= float(fby[b]['top_ma']) else (b, a)
                if abs(float(fby[lo_f]['top_ma']) - float(fby[up_f]['base_ma'])) <= 0.5:
                    lo = min(occ_at[(lo_f, s)], key=top_of)
                    up = max(occ_at[(up_f, s)], key=base_of)
                    x0, x1 = max(lo['x_tl'], up['x_bl']), min(lo['x_tr'], up['x_br'])
                    if x1 > x0 and not has_contact(lo, 'top'):
                        add_contact(lo, 'top', l['contact'], [[x0, lo['top_left_ma']], [x1, lo['top_right_ma']]], up,
                                    teeth=None, amp=0.1, pages=l['pages'], note=l['note'])
                        done = True
        if done:
            continue
        # neighbouring sub-columns
        for s in sa:
            for t in (s + 1, s - 1):
                if t not in sb or t in sa or s in sb:
                    continue
                for A in occ_at[(a, s)]:
                    for B in occ_at[(b, t)]:
                        L, R = (A, B) if s < t else (B, A)
                        if abs(L['x_tr'] - 1.0) > 1e-6 or abs(R['x_tl']) > 1e-6 or has_contact(L, 'right'):
                            continue
                        ov_top = max(L['top_right_ma'], R['top_left_ma'])
                        ov_base = min(L['base_right_ma'], R['base_left_ma'])
                        if ov_base - ov_top > 1.0:
                            add_contact(L, 'right', l['contact'], [[1.0, ov_top], [1.0, ov_base]], R,
                                        teeth=teeth_for(ov_base - ov_top), amp=0.12, pages=l['pages'], note=l['note'])

    # ---- unconformities stated in the works added for units beyond the book (refs_added.json)
    ref_json = os.path.join(os.path.dirname(os.path.abspath(sub_json)), 'refs_added.json')
    for u in (json.load(open(ref_json, encoding='utf-8')).get('unconformities', []) if os.path.exists(ref_json) else []):
        fi = fid[(u.get('iso3', 'SAU'), u['unit'])]
        for (f_, s_), ps in sorted(occ_at.items()):
            if f_ != fi:
                continue
            o = max(ps, key=base_of)
            if not has_contact(o, 'base'):
                add_contact(o, 'base', 'unconformity', [[o['x_bl'], o['base_left_ma']], [o['x_br'], o['base_right_ma']]],
                            teeth=None, amp=0.05, pages='', note=u['note'], src=u['key'])

    # ---- unconformities: a base resting on a gap that matches a named unconformity (the book's units)
    unc = defaultdict(list)
    for h in H:
        if h['kind'] == 'unconformity':
            unc[h['country_iso3']].append((float(h['top_ma']), float(h['base_ma']), h['name']))
    by_sub = defaultdict(list)
    for o in occ:
        by_sub[(o['country_iso3'], o['sub_order'])].append(o)
    for (iso, s), L in by_sub.items():
        for o in L:
            if o['draw_order'] > 0 or has_contact(o, 'base') or added(o):
                continue
            b = min(o['base_left_ma'], o['base_right_ma'])
            # anything directly below within this sub-column?
            below = [p for p in L if p is not o and p['draw_order'] == 0 and
                     min(p['top_left_ma'], p['top_right_ma']) < b + 0.3 and max(p['base_left_ma'], p['base_right_ma']) > b + 0.3 and
                     p['x_tl'] < o['x_tr'] - 1e-6 and p['x_tr'] > o['x_tl'] + 1e-6]
            if below:
                continue
            for (ht, hb, name) in unc[iso]:
                if ht - 1.0 <= b <= hb:
                    add_contact(o, 'base', 'unconformity', [[o['x_bl'], o['base_left_ma']], [o['x_br'], o['base_right_ma']]],
                                teeth=None, amp=0.05, pages='', note=name)
                    break

    # contacts of the book's units first, then those of added units (stable ids)
    occ_by = {o['id']: o for o in occ}
    contacts.sort(key=lambda c: (added(occ_by[c['occurrence_id']]), c['id']))
    for i, c in enumerate(contacts, 1):
        c['id'] = i

    # chart-space geometry: x across the country column (sub-column order - 1 + x), y = age in Ma
    for c in contacts:
        off = c['sub_order'] - 1
        c['wkt'] = 'LINESTRING(' + ','.join('%g %g' % (off + x, a) for x, a in c['points']) + ')'

    wr(os.path.join(data_dir, 'sub_columns.csv'),
       ['id', 'iso3', 'sub_order', 'code', 'name', 'basis', 'approximate', 'source', 'source_pages', 'wkt'], subs)
    wr(os.path.join(data_dir, 'unit_occurrences.csv'),
       ['id', 'formation_id', 'country_iso3', 'sub_column_id', 'sub_order', 'piece', 'x_tl', 'x_tr', 'x_bl', 'x_br',
        'top_left_ma', 'top_right_ma', 'base_left_ma', 'base_right_ma', 'lith_primary', 'lith_secondary',
        'age_quality', 'draw_order', 'approximate', 'basis', 'source', 'source_pages', 'is_preferred'], occ)
    wr(os.path.join(data_dir, 'contacts.csv'),
       ['id', 'occurrence_id', 'side', 'type', 'points', 'teeth', 'amplitude', 'neighbour_occurrence_id',
        'approximate', 'basis', 'source', 'source_pages', 'wkt'], contacts)
    wr(os.path.join(data_dir, 'lateral_links.csv'),
       ['id', 'country_iso3', 'from_formation_id', 'to_formation_id', 'relation', 'contact_type', 'source',
        'source_pages', 'note'], link_rows)
    wr(os.path.join(data_dir, 'change_history.csv'),
       ['id', 'changed_at', 'editor', 'table_name', 'row_id', 'column_name', 'old_value', 'new_value', 'reason', 'source'], [])
    kinds = defaultdict(int)
    for c in contacts:
        kinds[c['type']] += 1
    split = sum(1 for c in set(o['country_iso3'] for o in occ) if len(SUB[c]['subs']) > 1)
    report = dict(sub_columns=len(subs), countries_split=split, occurrences=len(occ),
                  unit_placements=len(occ_at), stepped_units=sum(1 for v in occ_at.values() if len(v) > 1),
                  occurrences_in_lanes=sum(1 for o in occ if (o['x_tl'], o['x_tr']) != (0.0, 1.0) and o['draw_order'] == 0),
                  lenses=sum(1 for o in occ if o['draw_order'] > 0), sloping=sum(1 for o in occ if o['top_left_ma'] != o['top_right_ma']
                                                                                  or o['base_left_ma'] != o['base_right_ma']),
                  contacts=len(contacts), contacts_by_type=dict(kinds), lateral_links=len(link_rows),
                  links_drawn=len(set((c['occurrence_id'], c['side']) for c in contacts if c['type'] != 'unconformity')))
    print(json.dumps(report))
    json.dump(report, open(os.path.join(data_dir, 'columns_report.json'), 'w'), indent=1)


if __name__ == '__main__':
    main(*sys.argv[1:4])
