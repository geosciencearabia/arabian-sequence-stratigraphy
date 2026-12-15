#!/usr/bin/env python3
"""Build bibliography.csv and formation_citations.csv from the Sharland et al. (2001) text.

bibliography.csv: every work in the book's two reference lists ("Referenced bibliography", the works cited, and
"Other relevant bibliography"), plus the book itself, with a short citation for popups.
formation_citations.csv: a unit is linked to a work when one sentence of the book's text names the unit
and cites the work. When the sentence or its paragraph names countries, only units in those countries are linked.

Usage: build_refs.py BOOK_TXT DATA_DIR
"""
import csv, json, re, sys, os, unicodedata
from collections import defaultdict

book, data = sys.argv[1], sys.argv[2]
lines = open(book, encoding='utf-8', errors='replace').read().split('\n')

# ---------- page map (same rule as build_data.py) ----------
page_of = [0] * len(lines)
cur = 0
for i, l in enumerate(lines):
    s = l.strip()
    if s.isdigit():
        n = int(s)
        if cur < n <= cur + 3 and n < 400:
            cur = n
    page_of[i] = cur

def norm(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z]', '', s.lower())

# ---------- bibliography ----------
start = next(i for i, l in enumerate(lines) if l.strip() == 'REFERENCED BIBLIOGRAPHY')
other = next(i for i in range(start, len(lines)) if lines[i].strip() == 'OTHER RELEVANT BIBLIOGRAPHY')
end = next(i for i in range(other, len(lines)) if lines[i].strip() == 'GLOSSARY')
# in the reference lists the printed page number stands on the line above each "Bibliography" running head
bib_page = {}
pg = 323   # the page that opens with the heading REFERENCED BIBLIOGRAPHY
for i in range(start, end):
    t = lines[i].strip()
    if t.isdigit() and 300 <= int(t) < 400 and i + 1 < len(lines) and lines[i + 1].strip() == 'Bibliography':
        pg = int(t) + 1   # the number closes the page before; the running head opens the next
    bib_page[i] = pg

HEAD = re.compile(r"^(?:(?:de|van|von|le|la|du|der|den|al|el|da) )*(?:[A-Z\u00c0-\u00de][A-Za-z'’\-]+(?: [A-Za-z][A-Za-z'’\-]+){0,3}, (?:[A-Z][a-z]?\.|[A-Z][a-z]+ [A-Z]\.)|[A-Z]{3,}[ ,] ?(?:19|20)\d\d)")
YEAR = re.compile(r"(?:(?<=[ ,.])((?:19|20)\d\d[a-z]?)(?:\)|\.|,| \()|\((in press|in prep)\.?\))")

def is_head(s, prev, nxt=''):
    """A line opens a new entry when the previous entry has ended and the line starts with an author list and a year."""
    if prev is not None and not re.search(r"[.\d)]$", prev['text']):
        return False
    if not YEAR.search(s + ' '):
        if s.endswith('.') or not nxt:
            return False
        s = s + ' ' + nxt
    m = YEAR.search(s + ' ')
    if not m or m.start() > 260 or not s[:1].isalpha() or s.startswith('In '):
        return False
    pre = s[:m.start()]
    if re.search(r"[a-z\u00e0-\u00ff]{2,}\. [A-Z]", pre):   # a sentence break: this is a title, not authors
        return False
    return bool(HEAD.match(s)) or ',' in pre or re.fullmatch(r"[A-Z][A-Za-z ]+(?:\([^)]*\))?", pre.strip()) is not None

entries = []
for lo, hi, lst in ((start + 1, other, 'cited'), (other + 1, end, 'other relevant')):
    cur_e = None
    for i in range(lo, hi):
        s = lines[i].strip()
        if not s or s.isdigit() or s == 'Bibliography':
            continue
        nxt = next((lines[k].strip() for k in range(i + 1, min(hi, i + 6)) if lines[k].strip() and not lines[k].strip().isdigit() and lines[k].strip() != 'Bibliography'), '')
        if is_head(s, cur_e, nxt):
            cur_e = {'text': s, 'page': bib_page.get(i), 'list': lst}
            entries.append(cur_e)
        elif cur_e is not None:
            j = cur_e['text']
            cur_e['text'] = (j[:-1] + s) if j.endswith('-') and not j.endswith(' -') and s[:1].islower() else j + ' ' + s

def split_authors(auth):
    auth = re.sub(r'\s*\((?:Eds?|Compilers?)\.?\)\s*', ' ', auth).strip(' ,')
    parts = re.split(r',\s*|\s*\band\s+|\s*&\s*', re.sub(r'\s*\([^)]*\)', '', auth))
    names = []
    for p in parts:
        p = p.strip()
        if not p:
            continue
        if re.fullmatch(r"(?:[A-Z][a-z]?\.\s*-?)+(?:[A-Z][a-z]?\.)?", p):  # initials of the first author
            continue
        # "C.R. Scotese" -> Scotese ; "Ali A. Jawad" style kept as last word
        p = re.sub(r"^(?:[A-Z][a-z]?\.\s*-?\s*)+", '', p).strip()
        p = re.sub(r"\s+(?:[A-Z]\.\s*-?)+$", '', p).strip()   # "Best J.A." -> "Best"
        if p and p.lower() != 'and':
            names.append(p)
    return names

bib = []
for e in entries:
    t = re.sub(r'\s+', ' ', e['text']).strip()
    m = YEAR.search(t + ' ')
    if not m:
        continue
    auth, year = t[:m.start()].strip(' ,('), m.group(1) or m.group(2)
    names = split_authors(auth)
    if not names:
        continue
    first = names[0]
    n = len(names)
    short = f"{first} ({year})" if n == 1 else f"{first} and {names[1]} ({year})" if n == 2 else f"{first} et al. ({year})"
    # full reference in the same style: Authors (year). Title...
    g = 1 if m.group(1) else 2
    rest = t[m.end(g):]
    if g == 2 or rest.startswith(')'):
        rest = rest.lstrip(').').lstrip()
        rest = '. ' + rest if rest else '.'
    styled = f"{auth} ({year}){rest}"
    bib.append(dict(authors=auth, year=year, names=names, first=first, short=short, full=styled, orig=t, page=e['page'], list=e['list']))

# the book itself
bib.insert(0, dict(authors='Sharland, P.R., R. Archer, D.M. Casey, R.B. Davies, S.H. Hall, A.P. Heward, A.D. Horbury and M.D. Simmons',
                   year='2001', names=['Sharland'], first='Sharland', short='Sharland et al. (2001)',
                   orig='', full='Sharland, P.R., R. Archer, D.M. Casey, R.B. Davies, S.H. Hall, A.P. Heward, A.D. Horbury and M.D. Simmons (2001). '
                        'Arabian Plate Sequence Stratigraphy. GeoArabia Special Publication 2, Gulf PetroLink, Bahrain, 371 p.',
                   page='', list='source'))

# dedupe identical full text, give ids in alphabetical order
seen, uniq = set(), []
for b in bib:
    k = norm(b['full'])
    if k in seen:
        continue
    seen.add(k)
    uniq.append(b)
uniq.sort(key=lambda b: (norm(b['first']), b['year'], norm(b['full'])))
for i, b in enumerate(uniq, 1):
    b['id'] = i

# index for in-text matching: (first surname, year) -> entries
idx = defaultdict(list)
for b in uniq:
    idx[(norm(b['first']), b['year'])].append(b)
    nf = norm(b['first'])
    for pre in ('al', 'el'):  # the text often drops Al-/El- (Husseini for Al-Husseini)
        if nf.startswith(pre) and len(nf) > len(pre) + 3:
            idx[(nf[len(pre):], b['year'])].append(b)

def resolve(first, second, etal, year):
    c = idx.get((norm(first), year), [])
    if not c:
        return None
    if len(c) == 1:
        return c[0]
    def fits(b):
        n = len(b['names'])
        if etal:
            return n >= 3
        if second:
            return n == 2 and norm(b['names'][1]) == norm(second)
        return n == 1
    f = [b for b in c if fits(b)]
    return f[0] if len(f) == 1 else (f[0] if f else None)

# ---------- in-text citations ----------
NAME = r"(?:[A-Z][a-z]*[-’']?)?[A-Z][A-Za-z’'\-]+(?: (?:van|de|der|von) [A-Z][A-Za-z\-]+)?"
CITE = re.compile(rf"({NAME})(?:,? (et al\.)|(?:,)? (?:and|&) ({NAME}))?,? \(?((?:19|20)\d\d[a-z]?)(?![\d])")

formations_all = list(csv.DictReader(open(os.path.join(data, 'formations.csv'), encoding='utf-8')))
# units added from other works are not matched in the book's text; their references come from formations_added.txt
formations = [f for f in formations_all if f['source'] == 'Sharland2001']
countries = list(csv.DictReader(open(os.path.join(data, 'countries.csv'), encoding='utf-8')))
CNAME = {c['iso3']: [c['name']] for c in countries}
CNAME.update({'ARE': ['United Arab Emirates', 'UAE', 'Abu Dhabi', 'Dubai', 'Sharjah', 'Emirates'], 'SAU': ['Saudi Arabia', 'Saudi'],
              'OMN': ['Oman'], 'IRN': ['Iran', 'Zagros', 'Fars', 'Lurestan', 'Khuzestan'], 'IRQ': ['Iraq'], 'KWT': ['Kuwait'],
              'QAT': ['Qatar'], 'BHR': ['Bahrain'], 'YEM': ['Yemen'], 'JOR': ['Jordan'], 'SYR': ['Syria'],
              'LBN': ['Lebanon'], 'TUR': ['Turkey']})
STOP = {'Group', 'Formation', 'Member', 'Supergroup', 'Series', 'Complex', 'Beds', 'Unit', 'Limestone', 'Sandstone', 'Shale', 'Dolomite'}
by_base = defaultdict(list)
for f in formations:
    base = ' '.join(w for w in f['name'].split() if w not in STOP).strip()
    if len(base) >= 3:
        by_base[base].append(f)
# longest names first so "Upper Fars" wins over "Fars"
bases = sorted(by_base, key=len, reverse=True)
BASE_RE = re.compile(r"(?<![A-Za-z])(" + '|'.join(re.escape(b) for b in bases) + r")(?![A-Za-z])")

ALLNAMES = sorted({n for ns in CNAME.values() for n in ns}, key=len, reverse=True)
LABEL = re.compile(r"^(?:(?:[NSEW]{1,2}|North|South|East|West|Central|central|Northern|Southern|Eastern|Western|NE|NW|SE|SW|Intra)\.? )?(?:"
                   + '|'.join(re.escape(n) for n in ALLNAMES) + r")[^:.]{0,40}:")

# paragraphs from the body text (before the bibliography), keeping the line of each character
body_end = start
paras, buf, buf_line = [], [], 0
for i in range(body_end):
    s = lines[i].strip()
    if not s or s.isdigit():
        if buf:
            paras.append((' '.join(buf), buf_line)); buf = []
        continue
    if not buf:
        buf_line = i
    if buf and LABEL.match(s):   # "Saudi Arabia: ..." lines in the MFS and TMS entries start a new statement
        buf.append('\n')
    buf.append(s)
if buf:
    paras.append((' '.join(buf), buf_line))

links = {}
for text, li in paras:
    if not CITE.search(text):
        continue
    para_iso = {iso for iso, ns in CNAME.items() for n in ns if re.search(rf"(?<![A-Za-z]){re.escape(n)}(?![A-Za-z])", text)}
    for sent in re.split(r'(?<=[.;])\s+(?=[A-Z(])|\s*\n\s*', text):
        cites = []
        for m in CITE.finditer(sent):
            b = resolve(m.group(1), m.group(3), bool(m.group(2)), m.group(4))
            if b:
                cites.append(b)
        if not cites:
            continue
        units = set(BASE_RE.findall(re.sub(r"United Arab Emirates|Arab Emirates|Arab (?:Petroleum|Republic|States|[Cc]ountries|Gulf|World|Shield|Plate)", ' ', sent)))
        if not units or len(units) > 5:   # a long list of units is a summary, too loose to tie a work to one unit
            continue
        s_iso = {iso for iso, ns in CNAME.items() for n in ns if re.search(rf"(?<![A-Za-z]){re.escape(n)}(?![A-Za-z])", sent)}
        isos = s_iso or (para_iso if len(para_iso) <= 2 else set())
        for u in units:
            fs = by_base[u]
            if isos:
                fs = [f for f in fs if f['country_iso3'] in isos]
            for f in fs:
                for b in cites:
                    k = (int(f['id']), b['id'])
                    if k not in links:
                        links[k] = page_of[li]

def w(name, head, rows):
    with open(os.path.join(data, name), 'w', newline='', encoding='utf-8') as fh:
        wr = csv.writer(fh)
        wr.writerow(head)
        wr.writerows(rows)

# DOIs found in Crossref by journal, volume, first page and year (scripts/dois.csv, keyed by the full reference)
DOI = {}
dp = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'dois.csv')
if os.path.exists(dp):
    with open(dp, encoding='utf-8') as fh:
        DOI = {r['reference']: r['doi'] for r in csv.DictReader(fh)}
# ---------- works added for units beyond the book (refs_added.json), appended so the book's ids stay the same ----------
here = os.path.dirname(os.path.abspath(__file__))
ADDED = json.load(open(os.path.join(here, 'refs_added.json'), encoding='utf-8'))
key_id, extra = {}, []
for wk in ADDED['works']:
    if wk.get('existing'):
        key_id[wk['key']] = next(b['id'] for b in uniq if b['short'] == wk['short'])
    else:
        bid = len(uniq) + len(extra) + 1
        key_id[wk['key']] = bid
        extra.append((bid, wk['short'], wk['authors'], wk['year'], wk['reference'], wk.get('doi', ''), 'added', wk['key'], ''))
fid_of = {(f['country_iso3'], f['name']): int(f['id']) for f in formations_all}
src_of = {int(f['id']): f['source'] for f in formations_all}
added_links = []
country = None
for l in open(os.path.join(here, 'formations_added.txt'), encoding='utf-8'):
    l = l.rstrip('\n')
    if not l.strip() or l.startswith('#'):
        continue
    if l.startswith('@'):
        country = l[1:4]
        continue
    p = l.split('|')
    fi = fid_of[(country, p[0])]
    for r in [r for r in p[9].split(';') if r]:
        added_links.append((fi, key_id[r]))

w('bibliography.csv', ['id', 'short_citation', 'authors', 'pub_year', 'reference', 'doi', 'list', 'source', 'source_page'],
  [(b['id'], b['short'], b['authors'], b['year'], b['full'], DOI.get(b['full']) or DOI.get(b['orig'], ''), b['list'], 'Sharland2001', b['page']) for b in uniq] + extra)
w('formation_citations.csv', ['id', 'formation_id', 'bibliography_id', 'source', 'source_page', 'basis'],
  [(i, f, r, 'Sharland2001', p, 'Unit named in the same sentence as the citation')
   for i, ((f, r), p) in enumerate(sorted(links.items()), 1)] +
  [(len(links) + i, f, r, src_of[f], '', 'Unit described in this work') for i, (f, r) in enumerate(added_links, 1)])

cited = len({r for f, r in links})
print(f"bibliography {len(uniq)} ({sum(b['list']=='cited' for b in uniq)} cited list, {sum(b['list']=='other relevant' for b in uniq)} other)",
      f"links {len(links)} units {len({f for f, r in links})} works {cited}")
