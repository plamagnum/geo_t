# Висоти поверхні з моделі ICON-EU (DWD Open Data) → регулярна сітка lon/lat у JSON.
# ICON-EU лежить на нерегулярній (трикутній) сітці: значення комірок усереднюються в клітинки step × step.
#
# Потрібно: pip install eccodes numpy
# Файли (будь-який час прогнозу, поле постійне): https://opendata.dwd.de/weather/nwp/v1/m/icon-eu/p/<ПОЛЕ>/r/<час>/s/PT000H00M.grib2
#   HSURF — висота поверхні, CLAT і CLON — координати комірок. Збережіть їх як HSURF.grib2, CLAT.grib2, CLON.grib2.
# Використання: python3 tools/icon-grid.py <тека з grib2> <вихідний.json> [крок, °]
import json
import sys
import warnings

import eccodes
import numpy as np

BBOX = (17.0, 41.0, 45.0, 56.0)  # захід, південь, схід, північ


def read(path):
    with open(path, "rb") as f:
        handle = eccodes.codes_grib_new_from_file(f)
        values = np.array(eccodes.codes_get_values(handle))
        eccodes.codes_release(handle)
    return values


def main():
    folder, out = sys.argv[1], sys.argv[2]
    step = float(sys.argv[3]) if len(sys.argv) > 3 else 0.05
    lat, lon = read(f"{folder}/CLAT.grib2"), read(f"{folder}/CLON.grib2")
    if np.abs(lat).max() < 3.2:  # радіани
        lat, lon = np.degrees(lat), np.degrees(lon)
    west, south, east, north = BBOX
    nx, ny = int(round((east - west) / step)) + 1, int(round((north - south) / step)) + 1
    height = read(f"{folder}/HSURF.grib2")
    inside = (lon >= west - step) & (lon <= east + step) & (lat >= south - step) & (lat <= north + step)
    ix = np.clip(np.round((lon[inside] - west) / step).astype(int), 0, nx - 1)
    iy = np.clip(np.round((lat[inside] - south) / step).astype(int), 0, ny - 1)
    total, count = np.zeros((ny, nx)), np.zeros((ny, nx))
    np.add.at(total, (iy, ix), height[inside])
    np.add.at(count, (iy, ix), 1)
    grid = np.where(count > 0, total / np.maximum(count, 1), np.nan)
    # Порожні клітинки (крок сітки дрібніший за комірки моделі) — середнє сусідів.
    for _ in range(20):
        if not np.isnan(grid).any():
            break
        padded = np.pad(grid, 1, constant_values=np.nan)
        near = np.stack([padded[:-2, 1:-1], padded[2:, 1:-1], padded[1:-1, :-2], padded[1:-1, 2:]])
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            grid = np.where(np.isnan(grid), np.nanmean(near, axis=0), grid)
    grid = np.nan_to_num(grid, nan=0.0)
    result = {"lon0": west, "lat0": south, "dx": step, "dy": step, "nx": nx, "ny": ny,
              "HSURF": [[round(float(v), 1) for v in row] for row in grid]}
    with open(out, "w") as f:
        json.dump(result, f)
    print(f"{nx}×{ny}, висоти {grid.min():.0f}…{grid.max():.0f} м", file=sys.stderr)


if __name__ == "__main__":
    main()
