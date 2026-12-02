#!/usr/bin/env python3
"""Reproduce the pinned SGIS 2025 Q2 travel assets without project dependencies.

Requires Python 3, Node.js and npx. mapshaper@0.8.17 runs from the npm cache.
Usage: python3 scripts/prepare-travel-data.py --archive /tmp/sgis-2025q2.zip
The official archive is 269 MB; without --archive it is downloaded to a temp dir.
"""

import argparse
import collections
import hashlib
import json
import math
import pathlib
import struct
import subprocess
import tempfile
import urllib.request
import zipfile

VERSION = 'sgis-2025q2-v1'
ARCHIVE_SHA256 = 'f1cf0f9de453ac7eaacb273f39cee52851183372b9ddfda428a967c3a670b2c6'
DOWNLOAD = 'https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000003681593&fileDetailSn=1'
PORTAL = 'https://www.data.go.kr/data/15129688/fileData.do'
SOURCE = {
    'name': '국가데이터처 SGIS 행정구역 경계 (2025년 2분기)',
    'url': PORTAL,
    'date': '2025-06-30',
    'license': '공공데이터포털 이용허락범위 제한 없음 · 출처: 국가데이터처 SGIS',
}
LAYERS = {
    'provinces': ('bnd_sido_00_2025_2Q', 'SIDO_CD', 'SIDO_NM', 'province', 2),
    'districts': ('bnd_sigungu_00_2025_2Q', 'SIGUNGU_CD', 'SIGUNGU_NM', 'district', 5),
    'towns': ('bnd_dong_00_2025_2Q', 'ADM_CD', 'ADM_NM', 'town', 8),
}


def read_dbf(path):
    data = path.read_bytes()
    count = struct.unpack('<I', data[4:8])[0]
    header, row_size = struct.unpack('<HH', data[8:12])
    fields = []
    pos = 32
    while data[pos] != 13:
        fields.append((data[pos:pos + 11].split(b'\0')[0].decode(), data[pos + 16]))
        pos += 32
    rows = []
    for index in range(count):
        row = data[header + index * row_size:header + (index + 1) * row_size]
        if row[0] == 42:
            continue
        offset, result = 1, {}
        for name, length in fields:
            result[name] = row[offset:offset + length].decode('utf-8').strip()
            offset += length
        assert result['BASE_DATE'] == '20250630'
        rows.append(result)
    return rows


def points(geometry):
    assert geometry['type'] in ('Polygon', 'MultiPolygon')
    polygons = geometry['coordinates'] if geometry['type'] == 'MultiPolygon' else [geometry['coordinates']]
    assert polygons
    for polygon in polygons:
        assert polygon
        for ring in polygon:
            assert len(ring) >= 4 and ring[0] == ring[-1]
            assert len(set(tuple(point) for point in ring)) >= 3
            area = sum(ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1] for i in range(len(ring) - 1))
            assert area != 0
            for lng, lat in ring:
                assert math.isfinite(lng) and math.isfinite(lat)
                assert 120 < lng < 133 and 31 < lat < 40
                yield lng, lat


def bounds(geometry):
    coords = list(points(geometry))
    return [min(p[0] for p in coords), min(p[1] for p in coords), max(p[0] for p in coords), max(p[1] for p in coords)]


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n')


def prepare(archive, work, output, converted=None):
    assert hashlib.sha256(archive.read_bytes()).hexdigest() == ARCHIVE_SHA256, 'Official archive changed: review its vintage and terms before updating the pin.'
    raw = work / 'raw'
    raw.mkdir()
    with zipfile.ZipFile(archive) as z:
        for name in z.namelist():
            if '/2. 경계/' in name and name.endswith(('.shp', '.shx', '.dbf', '.prj', '.cpg')):
                (raw / pathlib.Path(name).name).write_bytes(z.read(name))
    names = {}
    for _, (stem, code, name, _, _) in LAYERS.items():
        rows = read_dbf(raw / (stem + '.dbf'))
        names[code] = {row[code]: row[name] for row in rows}
        assert len(names[code]) == len(rows)

    if converted is None:
        converted = work / 'converted'
        converted.mkdir()
        # Explode first: keep-shapes protects every disconnected island component,
        # not just the largest part of each administrative town. All parent
        # geometries are dissolved from these SAME simplified child arcs.
        subprocess.run([
            'npx', '--yes', '--package=mapshaper@0.8.17', 'mapshaper',
            '-i', str(raw / 'bnd_dong_00_2025_2Q.shp'), 'encoding=utf8', 'name=towns',
            '-clean', 'gap-width=1m', 'rewind', '-explode', '-proj', 'wgs84',
            '-each', 'district=ADM_CD.slice(0,5),province=ADM_CD.slice(0,2)',
            '-simplify', '2%', 'keep-shapes', '-clean', 'gap-width=1m', 'rewind',
            '-dissolve', 'ADM_CD', 'copy-fields=ADM_NM,BASE_DATE,district,province', 'name=towns',
            '-dissolve', 'district', '+', 'target=towns', 'name=districts',
            '-dissolve', 'province', '+', 'target=towns', 'name=provinces',
            '-o', 'target=*', 'precision=0.00001', 'format=geojson', str(converted) + '/',
        ], check=True)

    nodes, groups = [], collections.defaultdict(list)
    for layer, (_, code, _, level, length) in LAYERS.items():
        features = json.loads((converted / (layer + '.json')).read_text())['features']
        property_name = {'province': 'province', 'district': 'district', 'town': 'ADM_CD'}[level]
        ids = [feature['properties'][property_name] for feature in features]
        assert set(ids) == set(names[code]) and len(ids) == len(names[code])
        for feature in features:
            region_id = feature['properties'][property_name]
            assert region_id.isdigit() and len(region_id) == length
            parent_id = region_id[:2] if level == 'district' else region_id[:5] if level == 'town' else None
            node = {'id': region_id, 'name': names[code][region_id], 'parentId': parent_id, 'level': level, 'bounds': bounds(feature['geometry'])}
            nodes.append(node)
            groups[parent_id or 'korea'].append({'type': 'Feature', 'properties': {'id': region_id}, 'geometry': feature['geometry']})
    nodes.sort(key=lambda node: node['id'])
    by_id = {node['id']: node for node in nodes}
    assert len(by_id) == len(nodes)
    assert collections.Counter(node['level'] for node in nodes) == {'province': 17, 'district': 252, 'town': 3559}
    for node in nodes:
        if node['parentId'] is None:
            continue
        parent = by_id[node['parentId']]
        assert parent['level'] == ('province' if node['level'] == 'district' else 'district')
        west, south, east, north = node['bounds']
        pw, ps, pe, pn = parent['bounds']
        assert west >= pw - 0.00002 and east <= pe + 0.00002 and south >= ps - 0.00002 and north <= pn + 0.00002
    for parent, features in groups.items():
        write_json(output / 'geometry' / (parent + '.json'), {'type': 'FeatureCollection', 'features': sorted(features, key=lambda feature: feature['properties']['id'])})
    write_json(output / 'index.json', {'version': 1, 'boundaryVersion': VERSION, 'source': SOURCE, 'nodes': nodes})
    print(json.dumps({'counts': collections.Counter(node['level'] for node in nodes), 'geometryFiles': len(groups), 'assetBytes': sum(path.stat().st_size for path in output.rglob('*.json'))}, ensure_ascii=False))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', type=pathlib.Path)
    parser.add_argument('--converted', type=pathlib.Path, help='Reuse the verified mapshaper output when iterating on packaging.')
    args = parser.parse_args()
    project = pathlib.Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory(prefix='baro-travel-build-') as temporary:
        work = pathlib.Path(temporary)
        archive = args.archive
        if archive is None:
            archive = work / 'sgis-2025q2.zip'
            urllib.request.urlretrieve(DOWNLOAD, archive)
        prepare(archive, work, project / 'public' / 'travel', args.converted)
