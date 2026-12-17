"""Optional OSM catalogue rebuild. Requires osmium and python-dotenv."""
from pathlib import Path
import json
import os
import sys
import osmium as osm
from dotenv import load_dotenv

load_dotenv()
city = json.loads(Path(__file__).with_name("city.json").read_text())
south, west, north, east = map(float, (os.getenv("MAP_BOUNDS") or city["MAP_BOUNDS"]).split(","))
source, destination = map(Path, sys.argv[1:3])


def inside(point):
    return point.valid() and south <= point.lat <= north and west <= point.lon <= east


with destination.open("w", encoding="utf8") as output:
    nodes = osm.FileProcessor(source, osm.osm.NODE).with_filter(
        osm.filter.KeyFilter("name", "name:en", "junction", "highway"))
    for node in nodes:
        if inside(node.location):
            print(json.dumps(["node", node.id, dict(node.tags), [[node.location.lat, node.location.lon]]]), file=output)
    ways = osm.FileProcessor(source).with_locations().with_filter(
        osm.filter.EntityFilter(osm.osm.WAY)).with_filter(
        osm.filter.KeyFilter("name", "name:en", "highway", "junction", "amenity"))
    for way in ways:
        if len(way.nodes) and inside(way.nodes[0].location):
            points = [[n.lat, n.lon] for n in way.nodes if n.location.valid()]
            print(json.dumps(["way", way.id, dict(way.tags), points]), file=output)

