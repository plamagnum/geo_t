// Карти вікторини «Вгадай на карті» (перенесено з geo_q): GeoJSON → готові SVG-шляхи в полотні 1000×680.
// Обчислюються один раз і кешуються в пам'яті. Назви регіонів клієнт отримує лише після відповіді
// (див. services/geoquiz/runs.js), тож у коді сторінки їх не підглянути.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  geoMercator,
  geoAlbersUsa,
  geoConicEqualArea,
  geoAzimuthalEqualArea,
  geoNaturalEarth1,
  geoPath,
  geoArea
} from 'd3-geo';
import { MAPS_CONFIG } from './config.js';
import { translateCountry, translateRegion, translatePhysical } from './translations.js';

const MAPS_DIR = process.env.GEOQUIZ_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../data/geoquiz');
const cache = new Map();

const CRIMEA_NAME_RE = /crimea|krym|sevastopol|крим|крым|севастопол|UA-43|UA-40|RU-CR/i;

export function clearMapCache() {
  cache.clear();
}

function getRingBounds(ring) {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of ring) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return { minLon, maxLon, minLat, maxLat };
}

function isPolygonInCrimea(polyCoords) {
  const outerRing = polyCoords?.[0];
  if (!outerRing?.length) return false;
  const { minLon, maxLon, minLat, maxLat } = getRingBounds(outerRing);
  return minLon >= 32.0 && maxLon <= 36.8 && minLat >= 44.1 && maxLat <= 46.4;
}

function isFeatureInCrimea(feature) {
  const p = feature.properties || {};
  const textFields = [p.name, p.NAME, p.NAME_1, p.shapeName, p.shapeISO, p.iso_3166_2, p.id].filter(Boolean);
  if (textFields.some((val) => CRIMEA_NAME_RE.test(String(val)))) {
    return true;
  }

  const geom = feature.geometry;
  if (!geom) return false;
  if (geom.type === 'Polygon') {
    return isPolygonInCrimea(geom.coordinates);
  }
  if (geom.type === 'MultiPolygon') {
    return geom.coordinates.length > 0 && geom.coordinates.every(isPolygonInCrimea);
  }
  return false;
}

function reassignCrimeaToUkraine(features) {
  const russia = features.find((f) => {
    const p = f.properties || {};
    const iso = (p.ISO_A2 && p.ISO_A2 !== '-99') ? p.ISO_A2 : (p.ISO_A2_EH || p.iso_a2 || '');
    const name = p.ADMIN || p.NAME || p.name || '';
    return iso === 'RU' || /^Russia/i.test(name);
  });

  const ukraine = features.find((f) => {
    const p = f.properties || {};
    const iso = (p.ISO_A2 && p.ISO_A2 !== '-99') ? p.ISO_A2 : (p.ISO_A2_EH || p.iso_a2 || '');
    const name = p.ADMIN || p.NAME || p.name || '';
    return iso === 'UA' || /^Ukraine$/i.test(name);
  });

  if (!russia || !ukraine || russia.geometry?.type !== 'MultiPolygon') {
    return features;
  }

  const crimeaPolys = [];
  const russiaPolys = [];

  for (const poly of russia.geometry.coordinates) {
    if (isPolygonInCrimea(poly)) {
      crimeaPolys.push(poly);
    } else {
      russiaPolys.push(poly);
    }
  }

  if (crimeaPolys.length === 0) return features;

  russia.geometry = {
    type: 'MultiPolygon',
    coordinates: russiaPolys
  };

  if (ukraine.geometry.type === 'Polygon') {
    ukraine.geometry = {
      type: 'MultiPolygon',
      coordinates: [ukraine.geometry.coordinates, ...crimeaPolys]
    };
  } else if (ukraine.geometry.type === 'MultiPolygon') {
    ukraine.geometry = {
      type: 'MultiPolygon',
      coordinates: [...ukraine.geometry.coordinates, ...crimeaPolys]
    };
  }

  return features;
}

function fixWindingOrder(geometry) {
  if (!geometry) return geometry;

  const fixPolygon = (rings) =>
    rings.map((ring, idx) => {
      const area = geoArea({ type: 'Polygon', coordinates: [ring] });
      const isHole = idx > 0;
      const shouldReverse = isHole ? area < 2 * Math.PI : area > 2 * Math.PI;
      return shouldReverse ? [...ring].reverse() : ring;
    });

  if (geometry.type === 'Polygon') {
    return { ...geometry, coordinates: fixPolygon(geometry.coordinates) };
  }
  if (geometry.type === 'MultiPolygon') {
    return { ...geometry, coordinates: geometry.coordinates.map(fixPolygon) };
  }
  return geometry;
}

function buildFitObject(config, featureCollection) {
  if (config.fitPoints?.length) {
    return { type: 'MultiPoint', coordinates: config.fitPoints };
  }

  if (config.fitBounds) {
    const [[minLon, minLat], [maxLon, maxLat]] = config.fitBounds;
    const coords = [];
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const lon = minLon + (maxLon - minLon) * t;
      const lat = minLat + (maxLat - minLat) * t;
      coords.push([lon, minLat], [lon, maxLat], [minLon, lat], [maxLon, lat]);
    }
    return { type: 'MultiPoint', coordinates: coords };
  }

  return featureCollection;
}

function createProjection(config, featureCollection) {
  let projection;
  if (config.projection === 'albersUsa') {
    projection = geoAlbersUsa();
  } else if (config.projection === 'naturalEarth1') {
    projection = geoNaturalEarth1();
  } else if (config.projection === 'azimuthalEqualArea') {
    projection = geoAzimuthalEqualArea().clipAngle(90);
    if (config.rotate) projection.rotate(config.rotate);
  } else if (config.projection === 'conicEqualArea') {
    projection = geoConicEqualArea();
    if (config.rotate) projection.rotate(config.rotate);
    if (config.parallels) projection.parallels(config.parallels);
  } else {
    projection = geoMercator();
    if (config.rotate) projection.rotate(config.rotate);
  }

  const fitTarget = buildFitObject(config, featureCollection);
  projection.fitExtent([[24, 24], [976, 656]], fitTarget);

  if (config.clipExtent) {
    projection.clipExtent([[0, 0], [1000, 680]]);
  }

  return projection;
}

function pruneMicroIslands(feature, pathGenerator, minArea) {
  if (feature.geometry?.type !== 'MultiPolygon' || feature.geometry.coordinates.length <= 1) {
    return feature;
  }

  const scored = feature.geometry.coordinates.map((polyCoords) => {
    const sub = { type: 'Polygon', coordinates: polyCoords };
    const area = pathGenerator.area(sub);
    return { polyCoords, area: Number.isFinite(area) ? area : 0 };
  });

  let maxIdx = 0;
  for (let i = 1; i < scored.length; i++) {
    if (scored[i].area > scored[maxIdx].area) maxIdx = i;
  }

  const kept = scored
    .filter((item, idx) => idx === maxIdx || item.area >= minArea)
    .map((item) => item.polyCoords);

  return {
    ...feature,
    geometry: {
      type: 'MultiPolygon',
      coordinates: kept
    }
  };
}

function getBestLabelPosition(feature, pathGenerator) {
  let target = feature;

  if (feature.geometry?.type === 'MultiPolygon' && feature.geometry.coordinates.length > 1) {
    let maxArea = -1;
    for (const polyCoords of feature.geometry.coordinates) {
      const sub = { type: 'Polygon', coordinates: polyCoords };
      const area = pathGenerator.area(sub);
      if (Number.isFinite(area) && area > maxArea) {
        maxArea = area;
        target = sub;
      }
    }
  } else if (feature.geometry?.type === 'MultiLineString' && feature.geometry.coordinates.length > 1) {
    let maxLen = -1;
    for (const lineCoords of feature.geometry.coordinates) {
      const sub = { type: 'LineString', coordinates: lineCoords };
      const len = pathGenerator.measure(sub);
      if (Number.isFinite(len) && len > maxLen) {
        maxLen = len;
        target = sub;
      }
    }
  }

  let [labelX, labelY] = pathGenerator.centroid(target);
  if (!Number.isFinite(labelX) || !Number.isFinite(labelY)) {
    const [[x0, y0], [x1, y1]] = pathGenerator.bounds(feature);
    labelX = (x0 + x1) / 2;
    labelY = (y0 + y1) / 2;
  }

  return [Math.round(labelX), Math.round(labelY)];
}

function buildBackgroundPaths(config, pathGenerator) {
  if (!config.backgroundFile) return [];
  const bgPath = path.join(MAPS_DIR, config.backgroundFile);
  if (!fs.existsSync(bgPath)) return [];

  const raw = JSON.parse(fs.readFileSync(bgPath, 'utf8'));
  let features = (raw.features || []).filter((f) => {
    const p = f.properties || {};
    const cont = p.CONTINENT || p.continent || '';
    return cont.toLowerCase() !== 'antarctica';
  });

  if (config.backgroundEuropeFix) {
    features = reassignCrimeaToUkraine(features);
  }

  const paths = [];
  for (const f of features) {
    const fixed = { ...f, geometry: fixWindingOrder(f.geometry) };
    const pruned = pruneMicroIslands(fixed, pathGenerator, 1.5);
    const d = pathGenerator(pruned);
    if (d) paths.push(d);
  }
  return paths;
}

function loadPhysicalRegions(config, fixedFeatures, pathGenerator) {
  const claRe = config.featureclaRegex ? new RegExp(config.featureclaRegex, 'i') : null;
  const isLine = config.geometryType === 'line';
  const grouped = new Map();

  for (const feature of fixedFeatures) {
    const p = feature.properties || {};
    const featurecla = String(p.featurecla || p.FEATURECLA || '');
    if (claRe && !claRe.test(featurecla)) continue;

    const rawName = String(p.name || p.NAME || p.name_en || p.NAME_EN || '').trim();
    if (!rawName) continue;

    const srRaw = p.scalerank ?? p.SCALERANK;
    const scalerank = srRaw !== undefined && srRaw !== null && srRaw !== '' ? Number(srRaw) : 5;
    if (config.maxScalerank !== undefined && scalerank > config.maxScalerank) continue;

    const prepared = isLine ? feature : pruneMicroIslands(feature, pathGenerator, 1.0);
    const d = pathGenerator(prepared);
    if (!d) continue;

    const metric = isLine ? pathGenerator.measure(prepared) : pathGenerator.area(prepared);
    if (!Number.isFinite(metric) || metric <= 0) continue;

    const neUk = p.name_uk || p.NAME_UK || '';
    const displayName = translatePhysical(config.mapStyle, rawName, neUk);
    const [labelX, labelY] = getBestLabelPosition(prepared, pathGenerator);

    const existing = grouped.get(displayName);
    if (!existing) {
      grouped.set(displayName, {
        name: displayName,
        paths: [d],
        totalMetric: metric,
        bestMetric: metric,
        scalerank,
        labelX,
        labelY
      });
    } else {
      existing.paths.push(d);
      existing.totalMetric += metric;
      existing.scalerank = Math.min(existing.scalerank, scalerank);
      if (metric > existing.bestMetric) {
        existing.bestMetric = metric;
        existing.labelX = labelX;
        existing.labelY = labelY;
      }
    }
  }

  const minMetric = isLine ? (config.minPixelLength || 20) : (config.minPixelArea || 5);

  let items = [...grouped.values()].filter((item) => item.totalMetric >= minMetric);

  // Відбираємо найвідоміші / найбільші обʼєкти в межах maxItems
  items.sort((a, b) => a.scalerank - b.scalerank || b.totalMetric - a.totalMetric);
  if (config.maxItems && items.length > config.maxItems) {
    items = items.slice(0, config.maxItems);
  }

  // Для полігонів: спочатку більші (знизу), потім менші (зверху), щоб усі клікалися
  if (!isLine) {
    items.sort((a, b) => b.totalMetric - a.totalMetric);
  }

  return items.map((item, idx) => ({
    id: `r${idx}`,
    name: item.name,
    shortName: item.name.replace(/^Озеро\s+/i, ''),
    d: item.paths.join(' '),
    labelX: item.labelX,
    labelY: item.labelY
  }));
}

function resolveFilePath(config) {
  const directPath = path.join(MAPS_DIR, config.file);
  if (fs.existsSync(directPath)) {
    return { filePath: directPath, isWorldFallback: false };
  }
  if (config.fallbackWorldFile) {
    const worldPath = path.join(MAPS_DIR, config.fallbackWorldFile);
    if (fs.existsSync(worldPath)) {
      return { filePath: worldPath, isWorldFallback: true };
    }
  }
  return null;
}

export function isMapAvailable(mapId) {
  const config = MAPS_CONFIG[mapId];
  return Boolean(config && resolveFilePath(config));
}

export function loadMapRegions(mapId) {
  if (cache.has(mapId)) {
    return cache.get(mapId);
  }

  const config = MAPS_CONFIG[mapId];
  if (!config) return null;

  const resolved = resolveFilePath(config);
  if (!resolved) {
    return { missing: true, expectedFile: config.file, fallbackFile: config.fallbackWorldFile };
  }

  const raw = JSON.parse(fs.readFileSync(resolved.filePath, 'utf8'));
  let features = raw.features || [];

  if (resolved.isWorldFallback && config.continentFilter) {
    features = features.filter((f) => {
      const props = f.properties || {};
      const cont = props.CONTINENT || props.continent || props.REGION_UN || '';
      return cont.toLowerCase() === config.continentFilter.toLowerCase();
    });
  }

  if (mapId === 'europe') {
    features = reassignCrimeaToUkraine(features);
  }

  if (mapId === 'russia') {
    features = features.filter((f) => !isFeatureInCrimea(f));
  }

  if (config.excludeNames?.length) {
    features = features.filter((f) => {
      const p = f.properties || {};
      const checks = [p.name, p.shapeName, p.shapeISO, p.iso_3166_2, p.id].filter(Boolean);
      return !checks.some((val) => config.excludeNames.includes(val));
    });
  }

  const fixedFeatures = features.map((f) => ({
    ...f,
    geometry: fixWindingOrder(f.geometry)
  }));

  const featureCollection = { type: 'FeatureCollection', features: fixedFeatures };
  const projection = createProjection(config, featureCollection);
  const pathGenerator = geoPath(projection);
  if (typeof pathGenerator.digits === 'function') {
    pathGenerator.digits(1);
  }

  if (config.category === 'physical') {
    const backgroundPaths = buildBackgroundPaths(config, pathGenerator);
    const regions = loadPhysicalRegions(config, fixedFeatures, pathGenerator);
    const payload = { missing: false, meta: config, regions, backgroundPaths };
    cache.set(mapId, payload);
    return payload;
  }

  const minIslandArea = config.category === 'continent' ? 0.6 : 2.5;
  const regions = [];

  for (let i = 0; i < fixedFeatures.length; i++) {
    const pruned = pruneMicroIslands(fixedFeatures[i], pathGenerator, minIslandArea);
    const d = pathGenerator(pruned);
    if (!d) continue;

    const p = pruned.properties || {};
    const rawName = p.name || p.NAME || p.NAME_1 || p.shapeName || p.ADMIN || `Region ${i + 1}`;
    const rawIso2 = (p.ISO_A2 && p.ISO_A2 !== '-99') ? p.ISO_A2 : (p.ISO_A2_EH || p.iso_a2 || '');
    const rawIso = p.shapeISO || p.iso_3166_2 || rawIso2 || p.id || '';
    const normalizedIso = String(rawIso).replace(/^UA(\d{2})$/, 'UA-$1').replace('.', '-');

    const name =
      config.category === 'continent'
        ? translateCountry(rawIso2 || p.id, rawName)
        : translateRegion(mapId, rawName, normalizedIso);

    const [labelX, labelY] = getBestLabelPosition(pruned, pathGenerator);

    // Кілька частин з однаковою назвою (напр. острівні території) — один регіон.
    const same = regions.find((r) => r.name === name);
    if (same) {
      same.d += ` ${d}`;
      continue;
    }
    regions.push({
      id: `r${regions.length}`,
      name,
      shortName: name.replace(' область', ''),
      d,
      labelX,
      labelY
    });
  }

  const payload = { missing: false, meta: config, regions, backgroundPaths: [] };
  cache.set(mapId, payload);
  return payload;
}
