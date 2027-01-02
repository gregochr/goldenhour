"""Anonymous reads of the three public buckets over plain HTTPS (no credentials, no API hosts)."""
from __future__ import annotations

import html
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request

HOSTS = {
    "openmeteo": "openmeteo.s3.amazonaws.com",
    "noaa-ghcnh-pds": "noaa-ghcnh-pds.s3.amazonaws.com",
    "met-office-atmospheric-model-data": "met-office-atmospheric-model-data.s3.eu-west-2.amazonaws.com",
}


def url(bucket: str, key: str) -> str:
    return f"https://{HOSTS[bucket]}/{urllib.parse.quote(key)}"


def get(address: str, tries: int = 5) -> bytes:
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(address, timeout=60) as response:
                return response.read()
        except urllib.error.HTTPError as err:
            if err.code == 404 or attempt == tries - 1:
                raise
        except OSError:
            if attempt == tries - 1:
                raise
        time.sleep(2 ** attempt)


def download(bucket: str, key: str, path: str) -> None:
    data = get(url(bucket, key))
    with open(path + ".tmp", "wb") as fh:
        fh.write(data)
    os.replace(path + ".tmp", path)


def list_objects(bucket: str, prefix: str):
    """All (key, last_modified, size) under ``prefix``."""
    token, out = None, []
    while True:
        query = {"list-type": "2", "prefix": prefix}
        if token:
            query["continuation-token"] = token
        text = get(f"https://{HOSTS[bucket]}/?{urllib.parse.urlencode(query)}").decode()
        out += re.findall(r"<Key>([^<]+)</Key><LastModified>([^<]+)</LastModified>.*?<Size>(\d+)</Size>", text)
        found = re.search(r"<NextContinuationToken>([^<]+)</NextContinuationToken>", text)
        if not found:
            return out
        token = html.unescape(found.group(1))
