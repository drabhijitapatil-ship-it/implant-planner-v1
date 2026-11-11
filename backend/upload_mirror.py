"""Persistent mirror for legacy pod-local uploads (consent forms, CBCT/IOS,
IOPA/OPG, signatures, checklist files, forum/chat attachments, ...).

Production pods have ephemeral disks, so every file written under UPLOADS_DIR
is copied to Emergent object storage and tracked in `upload_mirror`
{rel, obj_path, size, mtime_ns, deleted}. Local disk acts as a cache:
  * mirror(path)      — upload right after a write (called at write sites)
  * ensure_local(path) — download on demand before reading/serving
  * sync loop          — periodic safety net: uploads anything new/changed and
                         pulls files other pods uploaded.
case_photos/ has its own object-storage logic and scan_tmp/ is transient.
"""
import asyncio
import logging
from pathlib import Path

from starlette.concurrency import run_in_threadpool

logger = logging.getLogger("upload_mirror")

_EXCLUDE_TOP = {"case_photos", "scan_tmp"}
_SYNC_EVERY_S = 30

_db = None
_root: Path = None
_known: dict = {}  # rel -> (size, mtime_ns) already mirrored by this pod


def init(db, root: Path):
    global _db, _root
    _db, _root = db, Path(root)


def _rel(path: Path):
    try:
        rel = Path(path).resolve().relative_to(_root.resolve()).as_posix()
    except ValueError:
        return None
    if not rel or rel.split("/", 1)[0] in _EXCLUDE_TOP:
        return None
    return rel


def _obj_path(rel: str) -> str:
    from lab_files import APP_NAME
    return f"{APP_NAME}/uploads/{rel}"


def _upload(path: Path, obj_path: str):
    from lab_files import put_object_file
    with open(path, "rb") as fh:
        put_object_file(obj_path, fh, "application/octet-stream")


def _download(obj_path: str, dest: Path) -> bool:
    from lab_files import open_object_stream
    resp = open_object_stream(obj_path)
    if resp.status_code != 200:
        resp.close()
        return False
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".part")
    with open(tmp, "wb") as fh:
        for chunk in resp.iter_content(1 << 16):
            fh.write(chunk)
    resp.close()
    tmp.replace(dest)
    return True


async def mirror(path) -> bool:
    """Copy one local upload to object storage. Never raises."""
    path = Path(path)
    rel = _rel(path)
    if _db is None or rel is None or not path.is_file():
        return False
    st = path.stat()
    obj = _obj_path(rel)
    try:
        await run_in_threadpool(_upload, path, obj)
    except Exception as e:  # noqa: BLE001
        logger.warning("mirror upload failed for %s: %s", rel, e)
        return False
    _known[rel] = (st.st_size, st.st_mtime_ns)
    await _db.upload_mirror.update_one(
        {"rel": rel},
        {"$set": {"rel": rel, "obj_path": obj, "size": st.st_size, "mtime_ns": st.st_mtime_ns, "deleted": False}},
        upsert=True,
    )
    return True


async def forget(path):
    """Mark a deleted upload so it is never restored."""
    rel = _rel(Path(path))
    if _db is None or rel is None:
        return
    _known.pop(rel, None)
    await _db.upload_mirror.update_one({"rel": rel}, {"$set": {"deleted": True}})


async def ensure_local(path) -> bool:
    """True if the file exists locally (restoring it from object storage if needed)."""
    path = Path(path)
    if path.is_file():
        return True
    rel = _rel(path)
    if _db is None or rel is None:
        return False
    doc = await _db.upload_mirror.find_one({"rel": rel, "deleted": {"$ne": True}})
    if not doc:
        return False
    try:
        ok = await run_in_threadpool(_download, doc["obj_path"], path)
    except Exception as e:  # noqa: BLE001
        logger.warning("mirror restore failed for %s: %s", rel, e)
        return False
    if ok:
        st = path.stat()
        _known[rel] = (st.st_size, st.st_mtime_ns)
    return ok


async def sync_once() -> dict:
    uploaded = restored = 0
    remote = {}
    async for d in _db.upload_mirror.find({}, {"rel": 1, "deleted": 1, "obj_path": 1, "size": 1}):
        remote[d["rel"]] = d
    # push local files that are new or changed
    for p in _root.rglob("*"):
        if not p.is_file() or p.name.endswith(".part"):
            continue
        rel = _rel(p)
        if rel is None:
            continue
        r = remote.get(rel)
        if r and r.get("deleted"):
            continue
        st = p.stat()
        if _known.get(rel) == (st.st_size, st.st_mtime_ns):
            continue
        if r and rel not in _known and r.get("size") == st.st_size:
            # already mirrored (e.g. by a previous run); just remember it
            _known[rel] = (st.st_size, st.st_mtime_ns)
            continue
        if await mirror(p):
            uploaded += 1
    # pull files uploaded by other pods / before a restart
    for rel, r in remote.items():
        if r.get("deleted"):
            continue
        dest = _root / rel
        if not dest.is_file() and await ensure_local(dest):
            restored += 1
    return {"uploaded": uploaded, "restored": restored}


async def run_forever():
    while True:
        try:
            res = await sync_once()
            if res["uploaded"] or res["restored"]:
                logger.info("upload mirror sync: %s", res)
        except Exception as e:  # noqa: BLE001
            logger.warning("upload mirror sync error: %s", e)
        await asyncio.sleep(_SYNC_EVERY_S)
