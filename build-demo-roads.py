"""Build offline demonstration paths from OSM. These paths are unsuitable for navigation."""
import json
import math
import sys
from pathlib import Path
import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import cKDTree

catalogue = json.loads(Path("indore.json").read_text(encoding="utf8"))
places = {r["name"]: r["point"] for k in ("junctions", "hospitals", "roads") for r in catalogue[k]}
points = {}
edges = {}
# Relative time, low exposure to major roads and short distance preferences.
costs = {"motorway": (.52,2.5), "trunk": (.56,1.9), "primary": (.62,1.6),
         "secondary": (.76,1.15), "tertiary": (.86,1), "unclassified": (1.3,1.2),
         "residential": (1.5,1.3), "service": (2,2)}
for line in Path(sys.argv[1]).open(encoding="utf8"):
    kind, _, tags, path = json.loads(line)
    road = tags.get("highway", "").removesuffix("_link")
    if kind != "way" or road not in costs or tags.get("access") in ("private", "no"):
        continue
    for a, b in zip(path, path[1:]):
        i, j = [points.setdefault(tuple(p), len(points)) for p in (a, b)]
        if i == j:
            continue
        d = 111.2 * math.hypot(a[0]-b[0], (a[1]-b[1])*math.cos(math.radians(a[0])))
        edges[min(i,j),max(i,j)] = (d*costs[road][0],d*costs[road][1],d)
xy = np.array(list(points))
rows, cols = np.array(list(edges)).T
weights = np.array(list(edges.values()))
def graph(k):
    return csr_matrix((weights[:,k], (rows,cols)),shape=(len(points),len(points)))

_, labels = connected_components(graph(0), directed=False)
component = np.where(labels==np.bincount(labels).argmax())[0]
starts = component[cKDTree(xy[component]).query(list(places.values()))[1]]
paths = {}
used = {}
names = list(places)
for k in range(3):
    prev = dijkstra(graph(k), directed=False, indices=starts, return_predecessors=True)[1]
    for i, start in enumerate(starts):
        for j in range(i+1,len(starts)):
            cur = starts[j]
            ids = [cur]
            km = 0
            while cur != start:
                p = prev[i,cur]
                km += edges[min(cur,p),max(cur,p)][2]
                ids.append(p)
                cur = p
            refs = [used.setdefault(v,len(used)) for v in reversed(ids)]
            paths.setdefault(str(i)+"-"+str(j),[]).append([round(km,3),refs])
result = {"names":names, "points":xy[list(used)].tolist(), "paths":paths}
Path("demo-roads.json").write_text(json.dumps(result,separators=(",",":")),encoding="utf8")
print(len(paths), "pairs,", len(used), "OSM vertices")

