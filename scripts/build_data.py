#!/usr/bin/env python3
"""Build the Geoscience Arabia stratigraphy CSV files from the Sharland et al. (2001) text
and the curated formation list, then append units added from other published works (formations_added.txt,
refs_added.json beside the formation list). Usage: build_data.py BOOK_TXT FORMATIONS_SRC OUT_DIR"""
import csv, json, re, sys, os
from collections import defaultdict

book, src, out = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out, exist_ok=True)
lines = open(book, encoding='utf-8', errors='replace').read().split('\n')

# ---------- page map (printed page numbers stand alone on a line) ----------
page_of = [0] * len(lines)
cur = 0
for i, l in enumerate(lines):
    s = l.strip()
    if s.isdigit():
        n = int(s)
        if cur < n <= cur + 3 and n < 400:
            cur = n
    page_of[i] = cur

# ---------- countries ----------
COUNTRIES = [  # iso3, name, display order (column order of the Geoscience Arabia chart), centroid lon, lat
    ('JOR', 'Jordan', 1, 36.5, 31.0), ('SYR', 'Syria', 2, 38.5, 35.0), ('IRQ', 'Iraq', 3, 43.7, 33.2),
    ('IRN', 'Iran', 4, 51.0, 31.0), ('OMN', 'Oman', 5, 57.0, 21.0), ('YEM', 'Yemen', 6, 48.0, 15.6),
    ('ARE', 'United Arab Emirates', 7, 54.3, 23.9), ('QAT', 'Qatar', 8, 51.2, 25.3), ('BHR', 'Bahrain', 9, 50.55, 26.05),
    ('SAU', 'Saudi Arabia', 10, 45.0, 24.0), ('KWT', 'Kuwait', 11, 47.6, 29.3), ('LBN', 'Lebanon', 12, 35.9, 33.9),
    ('TUR', 'Turkey', 13, 41.0, 37.6)]
NOT_COVERED = {'BHR'}  # the source gives no correlation entries for these
CNAME = {c[0]: c[1] for c in COUNTRIES}
LABEL2ISO = {'Saudi Arabia': 'SAU', 'Kuwait': 'KWT', 'Qatar': 'QAT', 'UAE': 'ARE', 'Oman': 'OMN', 'Oman Mtns': 'OMN',
             'Yemen': 'YEM', 'S. Yemen': 'YEM', 'Iraq': 'IRQ', 'N.Iraq': 'IRQ', 'N. Iraq': 'IRQ', 'C.Iraq': 'IRQ',
             'S.Iraq': 'IRQ', 'Iran': 'IRN', 'N.Iran': 'IRN', 'Syria': 'SYR', 'E Syria': 'SYR', 'W Syria': 'SYR',
             'E.Syria': 'SYR', 'W.Syria': 'SYR', 'NE Syria': 'SYR', 'SE Syria': 'SYR', 'SE.Syria': 'SYR',
             'Jordan': 'JOR', 'Lebanon': 'LBN', 'Levant': 'LBN', 'SE Turkey': 'TUR', 'SE.Turkey': 'TUR'}

# ---------- lithology lookup (FGDC-style patterns, own colours) ----------
LITHO = [  # code, name, pale colour (under a pattern), pattern key, description, flat colour (no pattern)
    ('LST', 'Limestone', '#A9CFE6', 'brick', 'Brick pattern', '#8DBFE3'),
    ('DOL', 'Dolomite', '#CDB9DC', 'rhomb', 'Offset slanted bricks', '#B49DDB'),
    ('SST', 'Sandstone', '#F8E3A0', 'dots', 'Dots', '#F3D35B'),
    ('SLT', 'Siltstone', '#E9DCBC', 'dotdash', 'Dots and short dashes', '#D8C58A'),
    ('SH', 'Shale / mudstone', '#C4C4C4', 'dash', 'Horizontal dashes', '#ABABAB'),
    ('MRL', 'Marl', '#BFDDC9', 'marl', 'Dashes between bricks', '#9DCB91'),
    ('CHK', 'Chalk', '#F1F4F6', 'chalk', 'Open bricks', '#E8EDCB'),
    ('ANH', 'Anhydrite / gypsum', '#F5CDDC', 'hatch', 'Diagonal cross-hatch', '#F29BBE'),
    ('HAL', 'Halite / salt', '#FBE6EF', 'cross', 'Crosses', '#D48ACB'),
    ('CGL', 'Conglomerate', '#F1C69A', 'circles', 'Small circles', '#EFA968'),
    ('CHT', 'Chert', '#A9B3BD', 'triangles', 'Triangles', '#67B3A9'),
    ('DMT', 'Diamictite (glacial)', '#D8D5AE', 'diamict', 'Circles and dashes', '#B8916A'),
    ('PHS', 'Phosphorite', '#E4BDB7', 'pellets', 'Filled pellets', '#79AD67'),
    ('VOL', 'Volcanic rocks', '#EAA195', 'vee', 'V marks', '#E36F62'),
    ('MET', 'Metamorphic rocks', '#CDB9D6', 'wavy', 'Wavy lines', '#9787AD'),
]
LCODES = {l[0] for l in LITHO}

# ---------- time scale (Gradstein & Ogg 1996, Harland et al. 1990; nomenclature as Sharland et al. 2001) ----------
# rank, name, parent, base, top, colour (ICS/CGMW standard colours)
TS = []
def add(rank, name, parent, base, top, colour):
    TS.append((rank, name, parent, base, top, colour))
# periods
for n, b, t, c in [('Quaternary', 1.8, 0, '#F9F97F'), ('Neogene', 23.8, 1.8, '#FFE619'), ('Palaeogene', 65.0, 23.8, '#FD9A52'),
                   ('Cretaceous', 144.2, 65.0, '#7FC64E'), ('Jurassic', 205.7, 144.2, '#34B2C9'), ('Triassic', 248.2, 205.7, '#812B92'),
                   ('Permian', 290.0, 248.2, '#F04028'), ('Carboniferous', 354.0, 290.0, '#67A599'), ('Devonian', 417.0, 354.0, '#CB8C37'),
                   ('Silurian', 443.0, 417.0, '#B3E1B6'), ('Ordovician', 495.0, 443.0, '#009270'), ('Cambrian', 545.0, 495.0, '#7FA056'),
                   ('Neoproterozoic', 1000.0, 545.0, '#FEB342')]:
    add('period', n, '', b, t, c)
EPOCHS = [('Holocene', 'Quaternary', 0.01, 0, '#FEF2E0'), ('Pleistocene', 'Quaternary', 1.8, 0.01, '#FFF2AE'),
          ('Pliocene', 'Neogene', 5.3, 1.8, '#FFFF99'), ('Miocene', 'Neogene', 23.8, 5.3, '#FFFF00'),
          ('Oligocene', 'Palaeogene', 33.7, 23.8, '#FEC07A'), ('Eocene', 'Palaeogene', 54.8, 33.7, '#FDB46C'),
          ('Palaeocene', 'Palaeogene', 65.0, 54.8, '#FDA75F'),
          ('Late Cretaceous', 'Cretaceous', 98.9, 65.0, '#A6D84A'), ('Early Cretaceous', 'Cretaceous', 144.2, 98.9, '#8CCD57'),
          ('Late Jurassic', 'Jurassic', 159.4, 144.2, '#B3E3EE'), ('Middle Jurassic', 'Jurassic', 180.1, 159.4, '#80CFD8'),
          ('Early Jurassic', 'Jurassic', 205.7, 180.1, '#42AED0'),
          ('Late Triassic', 'Triassic', 227.4, 205.7, '#BD8CC3'), ('Middle Triassic', 'Triassic', 241.7, 227.4, '#B168B1'),
          ('Early Triassic', 'Triassic', 248.2, 241.7, '#983999'),
          ('Late Permian', 'Permian', 256.1, 248.2, '#FBA794'), ('Early Permian', 'Permian', 290.0, 256.1, '#EF5845'),
          ('Late Carboniferous', 'Carboniferous', 327.0, 290.0, '#99C2B5'), ('Early Carboniferous', 'Carboniferous', 354.0, 327.0, '#678F66'),
          ('Late Devonian', 'Devonian', 370.0, 354.0, '#F1E19D'), ('Middle Devonian', 'Devonian', 391.0, 370.0, '#F1C868'),
          ('Early Devonian', 'Devonian', 417.0, 391.0, '#E5AC4D'),
          ('Late Silurian', 'Silurian', 422.0, 417.0, '#BFE6CF'), ('Early Silurian', 'Silurian', 443.0, 422.0, '#99D7B3'),
          ('Late Ordovician', 'Ordovician', 458.0, 443.0, '#7FCA93'), ('Middle Ordovician', 'Ordovician', 470.0, 458.0, '#4DB47E'),
          ('Early Ordovician', 'Ordovician', 495.0, 470.0, '#1A9D6F'),
          ('Late Cambrian', 'Cambrian', 505.0, 495.0, '#B3E095'), ('Middle Cambrian', 'Cambrian', 518.0, 505.0, '#A6CF86'),
          ('Early Cambrian', 'Cambrian', 545.0, 518.0, '#99C078'),
          ('Vendian', 'Neoproterozoic', 610.0, 545.0, '#FED96A'), ('Pre-Vendian', 'Neoproterozoic', 1000.0, 610.0, '#FECC5C')]
for n, p, b, t, c in EPOCHS:
    add('epoch', n, p, b, t, c)
STAGES = [('Piacenzian', 'Pliocene', 3.58, 1.8, '#FFFFBF'), ('Zanclean', 'Pliocene', 5.3, 3.58, '#FFFFB3'),
          ('Messinian', 'Miocene', 7.1, 5.3, '#FFFF73'), ('Tortonian', 'Miocene', 11.2, 7.1, '#FFFF66'),
          ('Serravallian', 'Miocene', 14.8, 11.2, '#FFFF59'), ('Langhian', 'Miocene', 16.4, 14.8, '#FFFF4D'),
          ('Burdigalian', 'Miocene', 20.5, 16.4, '#FFFF41'), ('Aquitanian', 'Miocene', 23.8, 20.5, '#FFFF33'),
          ('Chattian', 'Oligocene', 28.5, 23.8, '#FEE6AA'), ('Rupelian', 'Oligocene', 33.7, 28.5, '#FED99A'),
          ('Priabonian', 'Eocene', 37.0, 33.7, '#FDCDA1'), ('Bartonian', 'Eocene', 41.3, 37.0, '#FDC091'),
          ('Lutetian', 'Eocene', 49.0, 41.3, '#FCB482'), ('Ypresian', 'Eocene', 54.8, 49.0, '#FCA773'),
          ('Thanetian', 'Palaeocene', 57.9, 54.8, '#FDBF6F'), ('Selandian', 'Palaeocene', 61.0, 57.9, '#FEBF65'),
          ('Danian', 'Palaeocene', 65.0, 61.0, '#FDB462'),
          ('Maastrichtian', 'Late Cretaceous', 71.3, 65.0, '#F2FA8C'), ('Campanian', 'Late Cretaceous', 83.5, 71.3, '#E6F47F'),
          ('Santonian', 'Late Cretaceous', 85.8, 83.5, '#D9EF74'), ('Coniacian', 'Late Cretaceous', 89.0, 85.8, '#CCE968'),
          ('Turonian', 'Late Cretaceous', 93.5, 89.0, '#BFE35D'), ('Cenomanian', 'Late Cretaceous', 98.9, 93.5, '#B3DE53'),
          ('Albian', 'Early Cretaceous', 112.2, 98.9, '#CCEA97'), ('Aptian', 'Early Cretaceous', 121.0, 112.2, '#BFE48A'),
          ('Barremian', 'Early Cretaceous', 127.0, 121.0, '#B3DF7F'), ('Hauterivian', 'Early Cretaceous', 132.0, 127.0, '#A6D975'),
          ('Valanginian', 'Early Cretaceous', 137.0, 132.0, '#99D36A'), ('Berriasian', 'Early Cretaceous', 144.2, 137.0, '#8CCD60'),
          ('Tithonian', 'Late Jurassic', 150.7, 144.2, '#D9F1F7'), ('Kimmeridgian', 'Late Jurassic', 154.1, 150.7, '#CCECF4'),
          ('Oxfordian', 'Late Jurassic', 159.4, 154.1, '#BFE7F1'), ('Callovian', 'Middle Jurassic', 164.4, 159.4, '#BFE7E5'),
          ('Bathonian', 'Middle Jurassic', 169.2, 164.4, '#B3E2E3'), ('Bajocian', 'Middle Jurassic', 176.5, 169.2, '#A6DDE0'),
          ('Aalenian', 'Middle Jurassic', 180.1, 176.5, '#9AD9DD'), ('Toarcian', 'Early Jurassic', 189.6, 180.1, '#99CEE3'),
          ('Pliensbachian', 'Early Jurassic', 195.3, 189.6, '#80C5DD'), ('Sinemurian', 'Early Jurassic', 201.9, 195.3, '#67BCD8'),
          ('Hettangian', 'Early Jurassic', 205.7, 201.9, '#4EB3D3'),
          ('Rhaetian', 'Late Triassic', 209.6, 205.7, '#E3B9DB'), ('Norian', 'Late Triassic', 220.7, 209.6, '#D6AAD3'),
          ('Carnian', 'Late Triassic', 227.4, 220.7, '#C99BCB'), ('Ladinian', 'Middle Triassic', 234.3, 227.4, '#C983BF'),
          ('Anisian', 'Middle Triassic', 241.7, 234.3, '#BC75B7'), ('Scythian', 'Early Triassic', 248.2, 241.7, '#A4469F'),
          ('Tatarian', 'Late Permian', 252.5, 248.2, '#FBB4A2'), ('Kazanian', 'Late Permian', 255.0, 252.5, '#FB9A85'),
          ('Ufimian', 'Late Permian', 256.1, 255.0, '#FB8069'), ('Kungurian', 'Early Permian', 259.7, 256.1, '#E38776'),
          ('Artinskian', 'Early Permian', 268.8, 259.7, '#E37B68'), ('Sakmarian', 'Early Permian', 281.5, 268.8, '#E36F5C'),
          ('Asselian', 'Early Permian', 290.0, 281.5, '#E36350'),
          ('Stephanian', 'Late Carboniferous', 303.0, 290.0, '#CCD4C7'), ('Westphalian', 'Late Carboniferous', 314.5, 303.0, '#C7CBB9'),
          ('Namurian', 'Late Carboniferous', 327.0, 314.5, '#BFBA6C'), ('Visean', 'Early Carboniferous', 342.0, 327.0, '#A6B96C'),
          ('Tournaisian', 'Early Carboniferous', 354.0, 342.0, '#8CB06C'),
          ('Famennian', 'Late Devonian', 364.0, 354.0, '#F2EDC5'), ('Frasnian', 'Late Devonian', 370.0, 364.0, '#F2EDAD'),
          ('Givetian', 'Middle Devonian', 382.0, 370.0, '#F1E185'), ('Eifelian', 'Middle Devonian', 391.0, 382.0, '#F1D576'),
          ('Emsian', 'Early Devonian', 400.0, 391.0, '#E5D075'), ('Pragian', 'Early Devonian', 411.0, 400.0, '#E5C468'),
          ('Lochkovian', 'Early Devonian', 417.0, 411.0, '#E5B75A'),
          ('Pridoli', 'Late Silurian', 419.0, 417.0, '#E6F5E1'), ('Ludlow', 'Late Silurian', 422.0, 419.0, '#BFE6CF'),
          ('Wenlock', 'Early Silurian', 428.0, 422.0, '#B3E1C2'), ('Telychian', 'Early Silurian', 438.0, 428.0, '#BFE6C3'),
          ('Aeronian', 'Early Silurian', 441.0, 438.0, '#B3E1B6'), ('Rhuddanian', 'Early Silurian', 443.0, 441.0, '#A6DCB5'),
          ('Ashgill', 'Late Ordovician', 449.0, 443.0, '#99D69F'), ('Caradoc', 'Late Ordovician', 458.0, 449.0, '#8CD094'),
          ('Llanvirn', 'Middle Ordovician', 470.0, 458.0, '#74C69C'), ('Arenig', 'Early Ordovician', 485.0, 470.0, '#41B087'),
          ('Tremadoc', 'Early Ordovician', 495.0, 485.0, '#33A97E'),
          ('Merioneth', 'Late Cambrian', 505.0, 495.0, '#B3E095'), ("St David's", 'Middle Cambrian', 518.0, 505.0, '#A6CF86'),
          ('Caerfai', 'Early Cambrian', 545.0, 518.0, '#99C078'),
          ('Late Vendian', 'Vendian', 570.0, 545.0, '#FEE57B'), ('Early Vendian', 'Vendian', 610.0, 570.0, '#FED96A'),
          ('Pre-Vendian', 'Pre-Vendian', 1000.0, 610.0, '#FECC5C')]
for n, p, b, t, c in STAGES:
    add('stage', n, p, b, t, c)
ERAS = [('Cenozoic', 65.0, 0, '#F2F91D'), ('Mesozoic', 248.2, 65.0, '#67C5CA'), ('Palaeozoic', 545.0, 248.2, '#99C08D'),
        ('Neoproterozoic', 1000.0, 545.0, '#FEB342')]
for n, b, t, c in ERAS:
    add('era', n, '', b, t, c)
ERA_OF = lambda b, t: next(e[0] for e in ERAS if b <= e[1] + 1e-9 and t >= e[2] - 1e-9)
TS[:] = [(r[0], r[1], ERA_OF(r[3], r[4]), r[3], r[4], r[5]) if r[0] == 'period' else r for r in TS]

# ---------- MFS table (Table 1.5) and megasequences (Table 1.3) ----------
mfs = []
for l in lines[1080:1200]:
    m = re.match(r'^(AP\d+) ([A-Za-z]+\d+) (.+?) ([123]) ([\d.]+) (\??[\d.]+|n/a) (\d+)$', l.strip())
    if m:
        tms, code, agetxt, presv, ma, haq, page = m.groups()
        period, _, stage = agetxt.partition('(')
        mfs.append(dict(code=code, tms=tms, age_text=agetxt.strip(), period_text=period.strip().rstrip(','),
                        stage_text=stage.rstrip(')').strip(), age_ma=float(ma), preservation=int(presv), page=int(page)))
assert len(mfs) == 63, len(mfs)
MFS = {m['code']: m for m in mfs}
tms_rows = []
for l in lines[1080:1095]:
    m = re.match(r'^(AP\d+) (AM|PM|BA|IC) (.+?) ([\d.]+) (.+) (\d+)$', l.strip())
    if m:
        tms_rows.append(dict(code=m.group(1), plate_setting=m.group(2), start_age_text=m.group(3), base_ma=float(m.group(4)),
                             initiating_event=m.group(5), page=int(m.group(6))))
tms_rows.sort(key=lambda r: int(r['code'][2:]))
for i, r in enumerate(tms_rows):
    r['top_ma'] = tms_rows[i + 1]['base_ma'] if i + 1 < len(tms_rows) else 0.0
assert len(tms_rows) == 11
SETTING = {'AM': 'Active margin', 'PM': 'Passive margin', 'BA': 'Back-arc', 'IC': 'Intra-cratonic'}

# ---------- curated formations ----------
forms = []
country = None
for l in open(src, encoding='utf-8'):
    l = l.rstrip('\n')
    if not l.strip() or l.startswith('#'):
        continue
    if l.startswith('@'):
        country = l[1:4]
        continue
    p = l.split('|')
    assert len(p) == 10, l
    name, rank, base, top, l1, l2, region, members, aliases, flag = p
    base, top = float(base), float(top)
    assert base > top, l
    assert l1 in LCODES and (not l2 or l2 in LCODES), l
    forms.append(dict(country=country, name=name, rank=rank, base_ma=base, top_ma=top, lith1=l1, lith2=l2, region=region,
                      members=[m for m in members.split(';') if m], aliases=[a for a in aliases.split(';') if a] or [name.split()[0]],
                      flag=flag))
for i, f in enumerate(forms, 1):
    f['id'] = i

# ---------- MFS correlation tables (Chapter 4 'Plate-wide correlation') ----------
corr = []
i = 0
while i < len(lines):
    m = re.match(r'^MFS ([A-Za-z]+\d+) Plate-wide correlation', lines[i]) or re.match(r'^MFS Plate-wide ([A-Za-z]+\d+) correlation', lines[i])
    if m:
        code = m.group(1)
        j, buf = i + 1, []
        while j < len(lines) and j < i + 80 and not re.match(r'^(MFS [A-Za-z]+\d+\s*$|Table \d|MFS [A-Za-z]+\d+:|GSS |\d+$)', lines[j]):
            buf.append(lines[j]); j += 1
        entries = []
        for b in buf:
            if re.match(r'^[A-Z][A-Za-z .+\-/()]{1,40}:', b):
                entries.append([b.strip(), page_of[j - 1]])
            elif entries:
                entries[-1][0] += ' ' + b.strip()
        for e, pg in entries:
            lab, _, t = e.partition(':')
            t = re.split(r' GSS [A-Za-z]+\d+ Description| Megasequence AP| Figure \d', t)[0]
            corr.append((code, lab.strip(), t.strip(), pg))
        i = j
    else:
        i += 1
codes_found = sorted({c for c, *_ in corr})
missing = [c for c in MFS if c not in codes_found]

def position(t):
    t = t.lower()
    for k, v in [('very base', 'base'), ('basal', 'base'), ('base', 'base'), ('lowermost', 'base'), ('lower', 'lower'),
                 ('middle', 'middle'), ('mid', 'middle'), ('uppermost', 'top'), ('top', 'top'), ('upper', 'upper'),
                 ('near-top', 'top')]:
        if re.search(r'\b' + k + r'\b', t):
            return v
    return 'within'

def status(t):
    tl = t.lower()
    if re.match(r'^(absent|not deposited|probably absent|either eroded|eroded|not identified|not defined|not recognised)', tl) or 'probably not deposited' in tl:
        return 'absent'
    if '?' in t or re.search(r'\b(possibly|probably|uncertain|may|potentially|expected|obscure)\b', tl):
        return 'uncertain'
    return 'present'

byc = defaultdict(list)
for f in forms:
    byc[f['country']].append(f)
DROP = {('K150', 'JOR', 'Wadi As Sir Formation')}
occ = []
unmatched = []
for code, lab, t, pg in corr:
    iso = LABEL2ISO.get(lab)
    if not iso:
        continue
    st = status(t)
    hits = []
    for f in byc[iso]:
        for a in f['aliases']:
            mm = re.search(r'(?<![\w’])' + re.escape(a) + r'(?!\w|-\d|-[A-Z][a-z])', t)
            if mm:
                k = mm.start()
                pre = t[max(0, k - 14):k].lower()
                if re.search(r'(above|over|below|overlying|underlying|overlies)( the)? $', pre):
                    continue
                if (code, iso, f['name']) in DROP:
                    continue
                hits.append((k, f)); break
    hits.sort(key=lambda h: h[0])
    seen = set()
    sub = lab if lab not in ('UAE',) and lab != CNAME[iso] else ''
    if not hits:
        occ.append(dict(mfs=code, country=iso, formation_id='', status=st, position='', area=sub, page=MFS[code]['page']))
        if st != 'absent':
            unmatched.append((code, iso, t[:90]))
    for k, f in hits:
        if f['id'] in seen:
            continue
        seen.add(f['id'])
        occ.append(dict(mfs=code, country=iso, formation_id=f['id'], status=st, position=position(t[max(0, k - 40):k + 5]),
                        area=sub, page=MFS[code]['page']))
# Pg10 has no correlation table in the text; use its identification paragraph
for iso, al in [('SAU', 'Umm Er Radhuma'), ('OMN', 'Umm Er Radhuma'), ('YEM', 'Umm Er Radhuma'), ('IRQ', 'Aaliji'),
                ('IRN', 'Pabdeh'), ('KWT', 'Umm Er Radhuma'), ('QAT', 'Umm Er Radhuma'), ('ARE', 'Umm Er Radhuma')]:
    f = next(f for f in byc[iso] if al in f['aliases'])
    occ.append(dict(mfs='Pg10', country=iso, formation_id=f['id'], status='present' if iso in ('SAU', 'OMN', 'YEM', 'IRQ', 'IRN') else 'uncertain',
                    position='base' if iso != 'IRN' else 'lower', area='', page=MFS['Pg10']['page']))

# uncertain identifications that fall outside the unit's age range keep the occurrence but lose the unit link
for o in occ:
    if o['formation_id'] and o['status'] == 'uncertain':
        f = forms[o['formation_id'] - 1]
        if not (f['top_ma'] <= MFS[o['mfs']]['age_ma'] <= f['base_ma']):
            o['formation_id'] = ''
# ---------- validation: every linked MFS lies inside its formation ----------
problems = []
for o in occ:
    if o['formation_id'] and o['status'] != 'absent':
        f = forms[o['formation_id'] - 1]
        a = MFS[o['mfs']]['age_ma']
        if not (f['top_ma'] <= a <= f['base_ma']):
            problems.append(f"{o['mfs']} {a} not in {f['country']} {f['name']} {f['base_ma']}-{f['top_ma']}")

# ---------- source pages for formations ----------
lo = next(i for i, l in enumerate(lines) if l.startswith('Chapter 3') or 'TMS AP1; late Precambrian' in l and i > 500)
for f in forms:
    pages = sorted({o['page'] for o in occ if o['formation_id'] == f['id']})
    first = None
    for a in f['aliases']:
        for i in range(2400, 21900):
            if a in lines[i]:
                first = page_of[i] if first is None else min(first, page_of[i]); break
    if first:
        pages = sorted(set(pages) | {first})
    f['pages'] = pages
    f['mfs'] = sorted({o['mfs'] for o in occ if o['formation_id'] == f['id'] and o['status'] != 'absent'},
                      key=lambda c: -MFS[c]['age_ma'])
    nm = len(f['mfs'])
    f['age_quality'] = 'uncertain' if f['flag'] == '?' else ('bracketed' if nm >= 2 else ('one-mfs' if nm == 1 else 'estimated'))

# ---------- hiatuses: gaps in each country's coverage ----------
def tms_at(age):
    for r in tms_rows:
        if r['top_ma'] <= age <= r['base_ma']:
            return r['code']
    return ''
NAMED = [(92.0, "Middle Turonian unconformity (AP8/AP9 boundary)"), (63.0, 'Base Palaeogene unconformity (AP9/AP10 boundary)'),
         (34.0, 'Late Eocene to Oligocene unconformity (AP10/AP11 boundary)'), (295.0, "'Hercynian' unconformity (AP4/AP5)"),
         (364.0, "Onset of 'Hercynian' uplift (AP3/AP4)"), (445.0, 'Late Ordovician glacial unconformity'),
         (113.0, 'Late Aptian unconformity'), (182.0, 'Early Jurassic unconformity (AP6/AP7)'),
         (149.0, 'Latest Jurassic unconformity (AP7/AP8)'), (255.0, 'Base Khuff unconformity (AP5/AP6)')]
hiatus = []
for iso, *_ in COUNTRIES:
    iv = sorted([(f['top_ma'], f['base_ma']) for f in byc[iso]])
    merged = []
    for t, b in iv:
        if merged and t <= merged[-1][1] + 1e-9:
            merged[-1][1] = max(merged[-1][1], b)
        else:
            merged.append([t, b])
    for (t1, b1), (t2, b2) in zip(merged, merged[1:]):
        top, base = b1, t2
        if base - top < 0.3:
            continue
        names = [n for a, n in sorted(NAMED, key=lambda x: x[0]) if top <= a <= base]
        name = '; '.join(names) if names else 'Gap in compiled record'
        hiatus.append(dict(country=iso, top_ma=round(top, 2), base_ma=round(base, 2), kind='unconformity' if names else 'gap', name=name,
                           tms=tms_at((top + base) / 2), note='Interval with no unit in this data set'))
    # youngest unit to present
    if merged and merged[0][0] > 0.3:
        hiatus.append(dict(country=iso, top_ma=0.0, base_ma=round(merged[0][0], 2), kind='not-compiled',
                           name='Younger units not compiled', tms='AP11', note='No younger unit compiled from the source'))

# ---------- units added from other published works (Saudi Red Sea coast) ----------
# appended after the book's units so their ids stay the same; their own source and references, no book pages
here = os.path.dirname(os.path.abspath(src))
ADDED = json.load(open(os.path.join(here, 'refs_added.json'), encoding='utf-8'))
WORK = {w['key']: w for w in ADDED['works']}
n_book = len(forms)
country = None
for l in open(os.path.join(here, 'formations_added.txt'), encoding='utf-8'):
    l = l.rstrip('\n')
    if not l.strip() or l.startswith('#'):
        continue
    if l.startswith('@'):
        country = l[1:4]
        continue
    p = l.split('|')
    assert len(p) == 12, l
    name, rank, base, top, l1, l2, region, members, source, refs, mfs_t, basis = p
    base, top = float(base), float(top)
    assert base > top and l1 in LCODES and (not l2 or l2 in LCODES) and source in WORK, l
    f = dict(id=len(forms) + 1, country=country, name=name, rank=rank, base_ma=base, top_ma=top, lith1=l1, lith2=l2, region=region,
             members=[m for m in members.split(';') if m], aliases=[], flag='', pages=[], source=source,
             refs=[r for r in refs.split(';') if r], basis=basis, age_quality='published', mfs=[])
    for t in [t for t in mfs_t.split(';') if t]:
        code, st = t.split('=')
        assert f['top_ma'] <= MFS[code]['age_ma'] <= f['base_ma'], (name, code)
        occ.append(dict(mfs=code, country=country, formation_id=f['id'], status=st, position='within', area='Red Sea', page=MFS[code]['page']))
        f['mfs'].append(code)
    assert all(r in WORK for r in f['refs']), l
    forms.append(f)

# ---------- write CSVs ----------
def w(name, header, rows):
    with open(os.path.join(out, name), 'w', newline='', encoding='utf-8') as fh:
        cw = csv.writer(fh)
        cw.writerow(header)
        cw.writerows(rows)

w('countries.csv', ['iso3', 'name', 'display_order', 'centroid_lon', 'centroid_lat', 'covered_by_source'],
  [(c[0], c[1], c[2], c[3], c[4], 'no' if c[0] in NOT_COVERED else 'yes') for c in COUNTRIES])
w('time_scale.csv', ['id', 'rank', 'name', 'parent', 'base_ma', 'top_ma', 'colour', 'scale'],
  [(i, r[0], r[1], r[2], r[3], r[4], r[5], 'GO1996') for i, r in enumerate(TS, 1)])
w('lithologies.csv', ['code', 'name', 'colour', 'pattern', 'pattern_description', 'flat_colour'], LITHO)
w('megasequences.csv', ['code', 'plate_setting', 'base_ma', 'top_ma', 'start_age_text', 'initiating_event', 'source_page'],
  [(r['code'], SETTING[r['plate_setting']], r['base_ma'], r['top_ma'], r['start_age_text'], r['initiating_event'], r['page']) for r in tms_rows])
w('mfs.csv', ['code', 'tms', 'age_ma', 'age_text', 'period_text', 'stage_text', 'preservation', 'source_page'],
  [(m['code'], m['tms'], m['age_ma'], m['age_text'], m['period_text'], m['stage_text'], m['preservation'], m['page'])
   for m in sorted(mfs, key=lambda m: m['age_ma'])])
w('formations.csv', ['id', 'country_iso3', 'name', 'rank', 'region', 'base_ma', 'top_ma', 'lith_primary', 'lith_secondary',
                     'age_quality', 'tms', 'source_pages', 'source', 'rock_type'],
  [(f['id'], f['country'], f['name'], f['rank'], f['region'], f['base_ma'], f['top_ma'], f['lith1'], f['lith2'],
    f['age_quality'], tms_at((f['base_ma'] + f['top_ma']) / 2), ';'.join(map(str, f['pages'])), f.get('source', 'Sharland2001'),
    'sedimentary') for f in forms])
mid = 0
mrows = []
for f in forms:
    for m in f['members']:
        mid += 1
        mrows.append((mid, f['id'], m, '', ''))
w('members.csv', ['id', 'formation_id', 'name', 'base_ma', 'top_ma'], mrows)
w('mfs_occurrences.csv', ['id', 'mfs_code', 'country_iso3', 'formation_id', 'status', 'position', 'area_label', 'source_page'],
  [(i, o['mfs'], o['country'], o['formation_id'], o['status'], o['position'], o['area'], o['page']) for i, o in enumerate(occ, 1)])
w('hiatuses.csv', ['id', 'country_iso3', 'top_ma', 'base_ma', 'kind', 'name', 'tms', 'note'],
  [(i, h['country'], h['top_ma'], h['base_ma'], h['kind'], h['name'], h['tms'], h['note']) for i, h in enumerate(hiatus, 1)])
w('sources.csv', ['code', 'citation', 'publisher', 'year', 'notes'],
  [('Sharland2001', 'Sharland, P.R., Archer, R., Casey, D.M., Davies, R.B., Hall, S.H., Heward, A.P., Horbury, A.D. and Simmons, M.D. Arabian Plate Sequence Stratigraphy. GeoArabia Special Publication 2.',
    'Gulf PetroLink, Bahrain', 2001, 'Ages on the Gradstein and Ogg (1996) time scale as adopted by the authors.')] +
  [(w['key'], w['reference'], w['publisher'], int(w['year']), w['notes']) for w in ADDED['works'] if not w.get('existing')])

report = dict(countries=len(COUNTRIES), formations=len(forms), added=len(forms) - n_book, members=len(mrows), mfs=len(mfs), occurrences=len(occ),
              occ_linked=sum(1 for o in occ if o['formation_id']), hiatuses=len(hiatus), corr_codes=len(codes_found),
              corr_missing=missing, problems=problems, unmatched=unmatched,
              by_country={c[0]: len(byc[c[0]]) for c in COUNTRIES},
              quality={q: sum(1 for f in forms if f['age_quality'] == q) for q in ('bracketed', 'one-mfs', 'estimated', 'uncertain', 'published')},
              no_pages=[f['name'] + ' ' + f['country'] for f in forms if not f['pages'] and not f.get('source')])
json.dump(report, open(os.path.join(out, '..', 'build_report.json'), 'w'), indent=1, ensure_ascii=False)
print(json.dumps({k: v for k, v in report.items() if k not in ('unmatched',)}, indent=1, ensure_ascii=False))
print('UNMATCHED', len(unmatched))
for u in unmatched:
    print(' ', u)
