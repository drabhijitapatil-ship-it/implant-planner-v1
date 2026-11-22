"""Implanr standard photo protocol v1.0 (spec §14.1) + legacy mapping tables.

Tabs: occ (Occlusal), lat (Lateral/Frontal), eo (Extra-oral / Face), rad (Radiographs).
Sequence steps of 10 so institution items can be placed between.
"""

TABS = ["occ", "lat", "eo", "rad"]
TAB_DEFAULTS = {
    "occ": {"display_name": "Tab 1 - Occlusal View", "order": 1,
            "allowed_views": ["OCC_ARCH", "OCC_OPPOSING", "OCC_SITE"], "default_view": "OCC_SITE"},
    "lat": {"display_name": "Tab 2 - Lateral/Frontal View", "order": 2,
            "allowed_views": ["LAT_FRONTAL", "LAT_SIDE", "LAT_SITE_BUCCAL"], "default_view": "LAT_SITE_BUCCAL"},
    "eo": {"display_name": "Tab 3 - Extra-oral / Face", "order": 3,
           "allowed_views": ["EO_REST", "EO_SMILE", "EO_PROFILE"], "default_view": "EO_SMILE"},
    "rad": {"display_name": "Tab 4 - Radiographs", "order": 4,
            "allowed_views": ["RAD_OPG", "RAD_IOPA", "RAD_CBCT"], "default_view": "RAD_IOPA"},
}
SECTION_TITLE = "Patient Photograph"

VIEW_LABELS = {
    "OCC_ARCH": "Occlusal · full arch", "OCC_OPPOSING": "Occlusal · opposing arch", "OCC_SITE": "Occlusal · implant site",
    "LAT_FRONTAL": "Frontal (retracted)", "LAT_SIDE": "Lateral · implant side", "LAT_SITE_BUCCAL": "Buccal · implant site",
    "EO_REST": "Face · at rest", "EO_SMILE": "Face · smile", "EO_PROFILE": "Face · profile",
    "RAD_OPG": "Radiograph · OPG", "RAD_IOPA": "Radiograph · IOPA", "RAD_CBCT": "Radiograph · CBCT",
}

# (phase, tab, seq, key, label, view, required, per_visit, hint, synonyms)
IMPLANR_PROTOCOL_V1 = [
    (1, "occ", 10, "p1_occ_full_arch", "Pre-op occlusal – full arch", "OCC_ARCH", True, False, "Occlusal mirror; full implant arch",
     ["occlusal view", "maxillary occlusal view", "mandibular occlusal view", "pre op occlusal"]),
    (1, "occ", 20, "p1_occ_site", "Pre-op occlusal – implant site", "OCC_SITE", True, False, "Close-up; ridge width visible",
     ["implant site close up", "implant site"]),
    (1, "occ", 30, "p1_occ_opposing", "Opposing arch – occlusal", "OCC_OPPOSING", False, False, "", ["opposing arch"]),
    (1, "occ", 40, "p1_occ_guide", "Surgical guide try-in – occlusal", "OCC_SITE", False, False, "", ["surgical guide", "guide try in"]),
    (1, "lat", 10, "p1_lat_frontal", "Pre-op frontal (retracted)", "LAT_FRONTAL", True, False, "Cheek retractors; occlusal plane horizontal",
     ["lateral view frontal view", "frontal view", "frontal intraoral view", "frontal"]),
    (1, "lat", 20, "p1_lat_side", "Pre-op lateral – implant side", "LAT_SIDE", True, False, "Lateral retractor; perpendicular to the buccal segment",
     ["lateral view", "right buccal view", "left buccal view", "buccal view"]),
    (1, "lat", 30, "p1_lat_site", "Pre-op buccal – implant site", "LAT_SITE_BUCCAL", False, False, "Close-up", []),
    (1, "eo", 10, "p1_eo_smile", "Pre-op smile", "EO_SMILE", True, False, "Full face, natural smile, Frankfort plane horizontal", ["full face smile", "smile"]),
    (1, "eo", 20, "p1_eo_rest", "Pre-op face at rest", "EO_REST", False, False, "", ["full face at rest", "face at rest"]),
    (1, "eo", 30, "p1_eo_profile", "Pre-op profile", "EO_PROFILE", False, False, "Right profile, Frankfort plane horizontal", ["profile view", "profile"]),
    (1, "rad", 10, "p1_rad_opg", "Pre-op OPG", "RAD_OPG", True, False, "", ["opg", "opg radiograph"]),
    (1, "rad", 20, "p1_rad_iopa", "Pre-op IOPA", "RAD_IOPA", False, False, "Paralleling technique", ["iopa"]),
    (1, "rad", 30, "p1_rad_cbct", "CBCT cross-section – implant site", "RAD_CBCT", True, False, "Cross-section at the planned implant axis, with measurements",
     ["cbct", "cbct cross section", "cbct screenshot"]),
    (2, "occ", 10, "p2_occ_flap", "Incision & flap reflection", "OCC_SITE", False, False, "", ["flap reflection", "crestal incision", "incision"]),
    (2, "occ", 20, "p2_occ_drilling", "Osteotomy – guided drilling", "OCC_SITE", False, False, "", ["osteotomy preparation", "osteotomy"]),
    (2, "occ", 30, "p2_occ_implant", "Implant placed – occlusal", "OCC_SITE", True, False, "Buccal bone thickness at the platform visible", ["implant placement", "implant placed"]),
    (2, "occ", 40, "p2_occ_graft", "Bone graft / membrane – occlusal", "OCC_SITE", False, False, "", ["bone graft", "membrane"]),
    (2, "occ", 50, "p2_occ_sutures", "Closure – sutures", "OCC_SITE", False, False, "", ["suturing", "sutures", "closure"]),
    (2, "lat", 10, "p2_lat_indicator", "Direction indicator – buccal", "LAT_SITE_BUCCAL", True, False, "Shows mesiodistal angulation to adjacent teeth",
     ["direction indicator", "implant position verification"]),
    (2, "lat", 20, "p2_lat_implant", "Implant placed – buccal", "LAT_SITE_BUCCAL", False, False, "Platform level to crest", []),
    (2, "lat", 30, "p2_lat_closure", "Closure – buccal", "LAT_SITE_BUCCAL", False, False, "", ["immediate postoperative"]),
    (2, "rad", 10, "p2_rad_postop", "Post-op IOPA", "RAD_IOPA", True, False, "Paralleling; full implant length and platform visible", ["post op iopa", "iopa"]),
    (3, "occ", 10, "p3_occ_suture_removal", "Suture removal – occlusal", "OCC_SITE", False, False, "", ["suture removal"]),
    (3, "occ", 20, "p3_occ_ha", "Healing abutment – occlusal", "OCC_SITE", True, False, "", ["healing abutment placement", "healing abutment", "healing abt"]),
    (3, "occ", 30, "p3_occ_emergence", "Emergence profile", "OCC_SITE", True, False, "Immediately after healing abutment removal", ["emergence"]),
    (3, "lat", 10, "p3_lat_uncovering", "Uncovering – buccal", "LAT_SITE_BUCCAL", False, False, "", ["implant exposure", "uncovering"]),
    (3, "lat", 20, "p3_lat_ha", "Healing abutment – buccal", "LAT_SITE_BUCCAL", True, False, "", ["healing abt buccal"]),
    (3, "rad", 10, "p3_rad_second_stage", "IOPA at second stage", "RAD_IOPA", False, False, "", ["iopa", "second stage iopa"]),
    (4, "occ", 10, "p4_occ_scanbody", "Scan body – occlusal", "OCC_SITE", False, False, "", ["scan body placement", "scan body"]),
    (4, "occ", 20, "p4_occ_final", "Final crown – occlusal", "OCC_SITE", True, False, "Screw-access channel visible if screw-retained",
     ["final crown occlusal", "occlusal view", "occlusal view final", "final occlusal"]),
    (4, "occ", 30, "p4_occ_full_arch", "Final occlusal – full arch", "OCC_ARCH", False, False, "", []),
    (4, "lat", 10, "p4_lat_scanbody", "Scan body – buccal", "LAT_SITE_BUCCAL", False, False, "", []),
    (4, "lat", 20, "p4_lat_tryin", "Crown try-in – buccal", "LAT_SITE_BUCCAL", False, False, "", ["crown bridge try in", "try in", "crown try in"]),
    (4, "lat", 30, "p4_lat_final", "Final crown – buccal", "LAT_SITE_BUCCAL", True, False, "Same angle as the pre-op buccal implant-site photo", ["final crown buccal", "final crown"]),
    (4, "lat", 40, "p4_lat_side", "Final lateral – implant side", "LAT_SIDE", True, False, "Same framing as the pre-op lateral photo",
     ["right lateral occlusion final", "left lateral occlusion final", "lateral view"]),
    (4, "lat", 50, "p4_lat_frontal", "Final frontal (retracted)", "LAT_FRONTAL", True, False, "Same framing as the pre-op frontal photo",
     ["frontal view", "frontal intraoral final", "final frontal", "frontal"]),
    (4, "eo", 10, "p4_eo_smile", "Final smile", "EO_SMILE", True, False, "Same framing as the pre-op smile", ["final smile", "smile"]),
    (4, "eo", 20, "p4_eo_profile", "Final profile", "EO_PROFILE", False, False, "", ["profile"]),
    (4, "rad", 10, "p4_rad_delivery", "IOPA at crown delivery", "RAD_IOPA", True, False, "Baseline for marginal bone level", ["iopa", "iopa at delivery"]),
    (5, "occ", 10, "p5_occ_recall", "Recall – occlusal", "OCC_SITE", True, True, "Same angle as the final crown occlusal photo", ["recall occlusal"]),
    (5, "lat", 10, "p5_lat_recall", "Recall – buccal", "LAT_SITE_BUCCAL", True, True, "Same angle as the final crown buccal photo", ["recall buccal"]),
    (5, "lat", 20, "p5_lat_frontal", "Recall – frontal", "LAT_FRONTAL", False, False, "", ["recall frontal"]),
    (5, "lat", 30, "p5_lat_probing", "Peri-implant probing – buccal", "LAT_SITE_BUCCAL", False, False, "", ["probing"]),
    (5, "eo", 10, "p5_eo_smile", "Recall smile", "EO_SMILE", False, False, "", []),
    (5, "rad", 10, "p5_rad_recall", "Recall IOPA", "RAD_IOPA", True, True, "Paralleling; compare with the IOPA at crown delivery", ["recall iopa", "iopa"]),
]

# Legacy ImplantLens step_id → (phase, tab, protocol_key or None). None key ⇒ own label (step label kept).
IMPLANTLENS_STEP_MAP = {
    "p1_extraoral_rest": (1, "eo", "p1_eo_rest"), "p1_extraoral_smile": (1, "eo", "p1_eo_smile"),
    "p1_extraoral_profile": (1, "eo", "p1_eo_profile"), "p1_intraoral_frontal": (1, "lat", "p1_lat_frontal"),
    "p1_intraoral_right": (1, "lat", "p1_lat_side"), "p1_intraoral_left": (1, "lat", "p1_lat_side"),
    "p1_intraoral_maxillary": (1, "occ", "p1_occ_full_arch"), "p1_intraoral_mandibular": (1, "occ", "p1_occ_full_arch"),
    "p1_implant_site": (1, "occ", "p1_occ_site"), "p1_diag_opg": (1, "rad", "p1_rad_opg"),
    "p1_diag_cbct": (1, "rad", "p1_rad_cbct"), "p1_diag_cbct_cross": (1, "rad", "p1_rad_cbct"),
    "p1_diag_planning": (1, "rad", None), "p1_diag_guide": (1, "occ", "p1_occ_guide"),
    "p2_pre_tray": (2, "occ", None), "p2_pre_kit": (2, "occ", None), "p2_pre_asepsis": (2, "occ", None),
    "p2_ridge": (2, "occ", None), "p2_incision": (2, "occ", "p2_occ_flap"), "p2_flap": (2, "occ", "p2_occ_flap"),
    "p2_osteotomy": (2, "occ", "p2_occ_drilling"), "p2_placement": (2, "occ", "p2_occ_implant"),
    "p2_verification": (2, "lat", "p2_lat_indicator"), "p2_cover_screw": (2, "occ", None),
    "p2_suturing": (2, "occ", "p2_occ_sutures"), "p2_postop": (2, "lat", "p2_lat_closure"),
    "p3_before_uncover": (3, "occ", None), "p3_exposure": (3, "lat", "p3_lat_uncovering"),
    "p3_healing_abutment": (3, "occ", "p3_occ_ha"), "p3_soft_tissue": (3, "occ", None),
    "p3_scan_body": (4, "occ", "p4_occ_scanbody"), "p3_digital_scan": (4, "occ", None), "p3_temp_prosthesis": (3, "lat", None),
    "p4_abutment": (4, "occ", None), "p4_framework": (4, "lat", None), "p4_jig_trial": (4, "lat", None),
    "p4_tryin": (4, "lat", "p4_lat_tryin"), "p4_occlusion": (4, "lat", None), "p4_cementation": (4, "occ", None),
    "p4_final_frontal": (4, "lat", "p4_lat_frontal"), "p4_final_right": (4, "lat", "p4_lat_side"),
    "p4_final_left": (4, "lat", "p4_lat_side"), "p4_final_occlusal": (4, "occ", "p4_occ_final"), "p4_final_smile": (4, "eo", "p4_eo_smile"),
}
