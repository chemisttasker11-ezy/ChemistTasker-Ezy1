import gzip
import json
from pathlib import Path
import re
import sys

dist = Path(sys.argv[1])
record = {"route_independent_html_boot": {}, "largest_emitted_javascript": []}

def measure(file):
    data = file.read_bytes()
    return dict(bytes=len(data), gzip9=len(gzip.compress(data, compresslevel=9, mtime=0)))

for page in sorted(path.name for path in dist.glob("*.html")):
    content = (dist / page).read_text()
    names = sorted(set(re.findall(r'["\'](/(?:js|dashboard-assets|assets)/[^"\']+\.(?:js|css))["\']', content)))
    sizes = {name: measure(dist / name.lstrip("/")) for name in names}
    record["route_independent_html_boot"][page] = dict(
        assets=sizes, raw=sum(i["bytes"] for i in sizes.values()), gzip9=sum(i["gzip9"] for i in sizes.values())
    )

for asset in sorted(dist.rglob("*.js"), key=lambda f: -f.stat().st_size)[:10]:
    record["largest_emitted_javascript"].append(dict(file=asset.name, **measure(asset)))
print(json.dumps(record, indent=2))
