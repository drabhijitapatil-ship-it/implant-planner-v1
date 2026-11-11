# Iter 463 — concurrent restore from object storage (thumb+display fired together after local disk loss)
import io
import os
import glob
from concurrent.futures import ThreadPoolExecutor
import requests
from PIL import Image
from bson import ObjectId
from tests.test_iter463_photo_storage_crop import BASE_URL, PID, DB, _jpeg, _upload, token, hdr, created  # noqa: F401


def test_concurrent_restore(hdr, token, created):
    r = _upload(hdr, _jpeg(1200, 900, (220, 30, 140)))
    assert r.status_code == 200, r.text
    pid = r.json()['photo']['id']
    created.append(pid)
    doc = DB.case_photos.find_one({"_id": ObjectId(pid)})
    os.remove(f"/app/backend/{doc['path_rel']}")
    for f in glob.glob(f"/app/backend/uploads/case_photos/derived/{pid}_*"):
        os.remove(f)

    def get(v):
        g = requests.get(f"{BASE_URL}/api/case-photos/{pid}/file", params={"variant": v, "token": token}, timeout=60)
        ok = g.status_code == 200
        if ok:
            try:
                Image.open(io.BytesIO(g.content)).load()
            except Exception:
                ok = False
        return v, g.status_code, ok

    with ThreadPoolExecutor(8) as ex:
        res = list(ex.map(get, ["thumb", "display", "rendered", "thumb", "display", "thumb", "display", "rendered"]))
    print(res)
    assert all(ok for _, _, ok in res), res
