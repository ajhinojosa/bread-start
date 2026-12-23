"""Makes addresses.txt.gz: every known address within 100 miles of the kitchen, for the order page's address box.

Run after make-zones.js if the kitchen moves, or once a year for new houses:
  uv run --no-project --with duckdb --with numpy python scripts/make-addresses.py [overture-release]
Source: US National Address Database (public domain), published by Overture Maps.
One line per street, town and zone: street|town|state|zip|d<minutes> or m<miles>|numbers, each number written as the gap from the one before.
"""
import collections, gzip, json, math, pathlib, re, sys
import duckdb
import numpy as np

RELEASE = sys.argv[1] if len(sys.argv) > 1 else '2026-12-16.0'
ROOT = pathlib.Path(__file__).resolve().parent.parent
ZONES = json.loads((ROOT / 'delivery-zones.json').read_text())['zones']
RADIUS = 100

ring = max((r for p in ZONES[0]['parts'] for r in p), key=len)  # the middle of the 5-minute zone stands in for the kitchen
LON, LAT = (sum(p[i] for p in ring) / len(ring) for i in (0, 1))
KX, KY = 69.17 * math.cos(math.radians(LAT)), 69.0
far = [max(abs(p[i] - c) for z in ZONES for part in z['parts'] for r in part for p in r) + 0.01 for i, c in ((0, LON), (1, LAT))]


def zone(x, y):  # smallest zone holding each point, or 0: the even-odd rule from delivery.js, for many points at once
    out = np.zeros(len(x), int)
    for z in ZONES:
        for rings in z['parts']:
            odd = np.zeros(len(x), bool)
            for r in rings:
                for (xi, yi), (xj, yj) in zip(r, [r[-1], *r[:-1]]):
                    if yi == yj:
                        continue
                    lo, hi = np.searchsorted(y, (min(yi, yj), max(yi, yj)))  # y is sorted, so only points level with this edge matter
                    odd[lo:hi] ^= x[lo:hi] < (xj - xi) * (y[lo:hi] - yi) / (yj - yi) + xi
            out[odd & (out == 0)] = z['minutes']
    return out


def minutes(points):
    pts = np.array(sorted(points, key=lambda p: p[1]))
    x, y = pts[:, 0], pts[:, 1]
    got = zone(x, y)
    near = np.array([zone(x + 0.0043 * math.cos(i * math.pi / 4), y + 0.0036 * math.sin(i * math.pi / 4)) for i in range(8)])
    near = np.where(near == 0, 999, near).min(axis=0)
    got = np.where(got == 0, near, got)
    return {(px, py): int(m) for px, py, m in zip(x.tolist(), y.tolist(), got) if m != 999}


def title(s):
    out = []
    for w in re.sub(r'[|\s]+', ' ', s or '').strip().split(' '):
        u = w.upper()
        if u in ('US', 'FM', 'CR', 'SH', 'NW', 'NE', 'SW', 'SE'):
            out.append(u)
        elif re.match(r'^MC[A-Z]{3,}$', u):
            out.append('Mc' + u[2:].capitalize())
        else:
            out.append(re.sub(r"[A-Za-z']+", lambda m: m[0].capitalize(), w) if not w[:1].isdigit() else w.lower())
    return ' '.join(out)


db = duckdb.connect()
db.execute("install httpfs; load httpfs; set s3_region='us-west-2'")
dx, dy = RADIUS / KX, RADIUS / KY
rows = db.execute(f"""
  select distinct number, street, postal_city, address_levels[1].value, address_levels[2].value, postcode,
    round((bbox.xmin+bbox.xmax)/2,5), round((bbox.ymin+bbox.ymax)/2,5)
  from read_parquet('s3://overturemaps-us-west-2/release/{RELEASE}/theme=addresses/type=address/*', hive_partitioning=1)
  where country='US' and street is not null and bbox.xmin between {LON - dx} and {LON + dx} and bbox.ymin between {LAT - dy} and {LAT + dy}""").fetchall()

towns = collections.defaultdict(collections.Counter)
for _, _, city, _, _, zip_, _, _ in rows:
    if city and zip_ and not city.isdigit():
        towns[zip_][title(city)] += 1
reach = minutes({(r[6], r[7]) for r in rows if abs(r[6] - LON) < far[0] and abs(r[7] - LAT) < far[1]})
groups = {}
for number, street, city, level, state, zip_, x, y in ((r[0], r[1], r[2], r[4], r[3], r[5], r[6], r[7]) for r in rows):
    m = re.match(r'^(\d{1,6})\b', number or '')
    miles = math.hypot((x - LON) * KX, (y - LAT) * KY)
    if not m or not int(m[1]) or miles > RADIUS:
        continue
    zip_ = zip_ if zip_ and re.match(r'^\d{5}$', zip_) else ''
    town = title(city) if city and not city.isdigit() else ''
    if not town and towns.get(zip_):
        town = towns[zip_].most_common(1)[0][0]
    if not town and level and 'COUNTY' not in level.upper():
        town = title(level)
    if not town and not zip_:
        continue
    d = reach.get((x, y))
    key = (title(street), town, state, zip_)
    n, best = int(m[1]), groups.setdefault(key, {})
    rank = (0, d) if d else (1, int(miles) // 5 * 5)
    best[n] = min(best.get(n, (2, 0)), rank)  # one answer per address, the nearer one

lines = []
for key, numbers in groups.items():
    split = collections.defaultdict(list)
    for n, rank in numbers.items():
        split[rank].append(n)
    for (is_far, d), ns in split.items():
        ns.sort()
        lines.append('|'.join([*key, f"{'m' if is_far else 'd'}{d}", ' '.join(str(b - a) for a, b in zip([0, *ns], ns))]))
lines.sort()
with open(ROOT / 'addresses.txt.gz', 'wb') as f:
    f.write(gzip.compress('\n'.join(lines).encode(), 9, mtime=0))
print(len(rows), 'records', len(lines), 'lines', sum(l.split('|')[4][0] == 'd' for l in lines), 'in delivery range', (ROOT / 'addresses.txt.gz').stat().st_size, 'bytes')
