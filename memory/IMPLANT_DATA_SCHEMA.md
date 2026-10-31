# Implant System Data — Schema Notes & Authoring Guidelines

How implant system data is mapped and stored: implant sizes, drilling protocols and prosthetic components. This file was written from the live code and DB in June 2026.

---

## 1. Three layers, one join key

| Layer | Where it lives | Grain | Join key |
|---|---|---|---|
| **Implant configurations** (SKU sizes) | Mongo `implant_library` | 1 doc per (brand, system, Ø, length) | `brand` + `system` |
| **System profile + prosthetic components** | Mongo `implant_catalog` | 1 doc per system | `key = "Brand|System"` |
| **Drilling protocols** | Python only: the `DRILLING_PROTOCOLS` dict in `server.py` plus per-brand `*_data.py` generators. **Not stored in Mongo.** | 1 entry per system, with steps worked out at request time | `"Brand|System"` |
| Indications | Python `IMPLANT_INDICATIONS` (server.py) + per-brand `INDICATIONS` dicts. A copy is placed into `implant_catalog.indications` | 1 per system | `"Brand|System"` |

**Golden rule:** the `"Brand|System"` string must match exactly (case, spaces, ® symbols and hyphens) across all layers. Example: `"Straumann|BLX Roxolid SLActive - RB Platform"`. If the strings differ, the system drops out of the planner, the protocol lookup returns a 404, or it shows up as a stub in the catalog.

Current live counts: `implant_library` 1,175 rows; `implant_catalog` 68 docs (1 stub).

---

## 2. `implant_library` (implant configurations)

```json
{
  "brand": "Straumann",                         // required
  "system": "BLX Roxolid SLActive - RB Platform", // required
  "diameter": 3.5,                              // float, mm, implant-body Ø
  "length": 10.0,                               // float, mm, apex to platform
  "implant_type": "conventional",               // conventional | short | narrow | zygomatic | pterygoid | ...
  "material": "Roxolid",                        // optional
  "part_number": "...", "kit_sku": "...",       // optional
  "indication": "...",                          // optional (e.g. pterygoid retag)
  "source": "straumann_blx_seed"                // missing => treated as admin-added
}
```
- The unique identity is (brand, system, diameter, length). Every seeder upserts on this tuple, so re-running a seeder never creates duplicates.
- `diameter` and `length` are **always floats** (`3.5`, `10.0`). A query with an int or string won't match.
- If `implant_type` is missing, a backfill at startup sets it to `conventional`.
- Used by: `/implant-library/systems`, `/suggest`, `/suggest-auto`, `/calculate-risk` and `/evaluate-narrow-ridge`, which drive the Phase 1 planner.

## 3. `implant_catalog` (system profile + components)

```json
{
  "key": "Straumann|BLX Roxolid SLActive - RB Platform",  // PRIMARY lookup
  "brand": "Straumann", "name": "BLX Roxolid SLActive - RB Platform",
  "connection": "TorcFit" | {"type":"conical","subtype":"morse_taper","indexing":[...]},
  "platform": "RB", "prosthetic_platform": "RB", "platform_switching": true,
  "surface": "SLActive", "material": "Roxolid",
  "implant_category": "Bone Level", "implant_type": "Tapered",
  "features": ["..."], "indications": ["Single Conventional Implant", ...],
  "compatibility_notes": "...",
  "implant": {
    "diameters_mm": [3.5, 4.0, 4.5],
    "lengths_mm": [6, 8, 10, 12, 14, 16, 18],
    "lengths_by_diameter_mm": {"3.5": [6, 8, ...]},   // keys are STRINGS
    "bone_types": ["D1","D2","D3","D4"],
    "healing_modes": ["one_stage","two_stage"]
  },
  "components": [ <component>, ... ],
  "drilling_protocol_family": "straumann_blx",        // informational pointer
  "drills": [...], "drivers": [...], "kits": [...],   // optional surgical-kit info
  "attachments": [ {id, filename, ...} ],             // brochures (files in object storage, metadata also in `catalog_attachments`)
  "is_stub": false,                                   // true = "Pending data" badge
  "updated_at": "ISO", "updated_by": "seed-name or user"
}
```
Other optional keys that exist in the DB: `body_design`, `thread_design`, `connection_angle`, `surgical_kit`, `torque_reference`, `size_grid`, `clinical_indications`, `accessories`, `notes`, `system_id`, `is_shared_instruments_doc`. The schema is permissive on purpose, so add new keys only when a brochure supports them.

### 3a. Component object (`components[]`)
```json
{
  "type": "healing_abutment",            // REQUIRED, snake_case, from the shared vocabulary below
  "subtype": "RB Healing Abutment, conical", // human label shown in the UI
  "platform": "RB" | "WB" | "SRA" | "NC" | "RC",
  "diameter_mm": 4.5 | "diameters_mm": [..],   // prosthetic-platform Ø
  "gingival_heights_mm": [1.5, 2.5, 3.5],      // = GH = cuff height ONLY
  "abutment_height_mm": 5.5,                   // total/post height (separate from GH)
  "angulation_deg": 17 | "angulations": [0,17,30],
  "material": ["titanium","TAN","PEEK"],       // always a list
  "retention": ["screw","cement"],             // always a list
  "torque_ncm": 35,
  "catalog_code": "025.2244" | "part_numbers": [..],
  "cad_cam": true,
  "indication": "...", "notes": "..."
}
```
**Shared `type` vocabulary** (use existing values; `/implant-catalog/component-types` lists them live): `cover_screw`/`closure_screw`, `healing_abutment`, `temporary_abutment`, `anatomic_abutment_titanium`, `variobase_crown`, `variobase_crown_as`, `screw_retained_abutment`, `sra_coping`, `novaloc`, `impression_post`, `scan_body`, `implant_analog`, `protective_cap`, `lab_auxiliary`, etc.

### 3b. Measurement conventions (enforced: `implanr_conventions.py`, also injected into every AI prompt)
1. GH = Cuff height = Gingival collar height. These go **only** in `gingival_heights_mm` and never hold total height.
2. Component Ø is the **prosthetic-platform Ø**, not the implant-body Ø.
3. Implant length is body length (apex to platform), in mm.
4. Angulation is degrees off-axis. Straight and angled variants share the same `type`.
5. **Never fabricate a value.** If the brochure doesn't state it, leave the field out.

## 4. Drilling protocols (code, not DB)

**Lookup:** `POST /api/drilling-protocols/generate` with `{brand, system, diameter, length, bone_density: D1-D4, tooth}`
1. `DRILLING_PROTOCOLS["Brand|System"]`: if missing, the endpoint returns 404.
2. Branches on `protocol_family` to call a generator (`straumann_blx`, `straumann_blt`, `adin`, `global_d`, `ankylos`, `mis_lance`, `osstem`, `bredent_sky`, `cowellmedi`, `tsx`, `refirm`, `alpha_bio_*`, `conical_rbt`, `helix/drive/titamax`, `bb_dental`...). If there's no family, the generic `_generate_pro_protocol` is used.
3. Adds `protocol_type` (bone label), the insertion-torque note and an optional `alt_protocol` (TSX Driva, Adin Tri-Step).

**Two authoring styles:**
- *Inline table* (older brands): `pilot`, `soft_drills[]`, `dense_drills[]`, `crestal_drills[]`, `dense_protocol_map{"Ø":[drill Øs]}`, `lengths`, `size_database`.
- *Module + generator* (preferred, e.g. `straumann_blx_data.py`): drill constants `(label, Ø, ref)`, `WORKFLOWS[implant Ø][Soft|Medium|Hard] = [(drill, "full"|"cortical"|"passive")]`, `_BONE_MAP` (D1→Hard, D2→Medium, D3/D4→Soft), and a `generate_<family>_protocol()` function. The registry entry is a thin stub: `{system_name, protocol_family, ...}`.

**Step output contract** (`DrillingProtocol` UI depends on this; every generator must emit it):
```json
{"step":1, "drill_type":"Pilot Drill|Short Pilot Drill|Soft Bone Drill|Dense Bone Drill|Crestal Bone Drill|Alignment Pin|Implant Placement",
 "code":"Drill 2 (ref 066.0512)", "diameter":2.8, "depth":10.0 | "text",
 "rpm":"800", "irrigation":true, "cortical_only":false, "cortical_depth_mm":6, "note":"..."}
```
`drill_type` must come from the palette above, because the UI badge colours are keyed on it.

## 5. How a case stores the chosen implant (`procedures`)
- `implant_plans[]` (per implant, index-aligned): `{position/tooth, brand, system, diameter(str), length(str), insertion_torque_ncm, isq, lot_number, ...}`. Phase 2 has its own copy at `phase2_data.implant_plans`, with Phase 1 as the fallback.
- `implants[]`: the same data flattened, where `system` = `"Brand — System"` (em dash).
- Prosthetic choice: `phase2_data.prosthetic_component` (case-level string) or `prosthetic_components[]` (per implant), plus `healing_abutment_cuff_height[i]`.
- The case stores **copied strings, not foreign keys**. Renaming a system in the catalog doesn't rewrite old cases, so keep names stable.
- `gtin_map`: barcode GTIN → `{brand, system, label}`. It learns from the first scan.

## 6. Adding or updating a system (checklist)
1. Create `<brand>_data.py` with `BRAND`, `SYSTEM_SIZES` (Ø → lengths), `SYSTEM_META`, `INDICATIONS`, the drill constants/`WORKFLOWS` and `generate_<family>_protocol()`.
2. Create `<brand>_components_expanded.py` with the per-SKU `components` list (follow §3a and §3b).
3. Add an idempotent seeder `_seed_<brand>.py` that upserts the `implant_library` tuples and the `implant_catalog` doc by `key`. Add `_seed_<brand>_components.py` with a `seed_if_thin()` gate that only writes when the live component count is below the target.
4. Register the seeders in the startup block of `server.py` (~line 24790).
5. Register `DRILLING_PROTOCOLS["Brand|System"] = {system_name, protocol_family}` and add an `elif` branch to the generate dispatcher, the protocol-type label and the insertion-torque note.
6. Add the indication to `IMPLANT_INDICATIONS` if the planner should filter by procedure or bone type.
7. Check: `/implant-library/systems` lists the system, `/implant-catalog/by-key?key=...` shows `is_stub:false`, and `/drilling-protocols/generate` works for every Ø × D1–D4.

## 7. Guardrails
- Source of truth = the manufacturer surgical guide or catalogue. Cite the document ID and section in the module docstring (e.g. BLX 702115-D-03-en §5.2).
- Only change data through an upsert or an idempotent seeder. Never use a destructive `delete_many` on startup.
- Edits made by admins or in-charges through `PUT /implant-catalog/by-key` replace the fields they send. The `seed_if_thin` gates exist so later restarts don't overwrite those edits.
- When there's no published workflow for an Ø, map it explicitly to the closest published one and add a code comment (e.g. BLX Ø6.0 → Ø6.5 workflow).
