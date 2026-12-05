"""Implanr procedure- and site-specific photo protocol (spec v1.6 Appendix A) + resolver.

Item tuple: (phase, tab, req, label_template, capture_hint, rules)
  req   : "R" required · "O" optional · "RA" required when an anterior tooth is selected
  rules : space-separated flags — per_site · not_flapless · not_socket · not_provisional
          · lateral_only · crestal_only · flapless_only · every_visit · annual
Synonyms (v1.4 labels) are kept so photos labelled with the earlier protocol auto-match.
"""
import re
from typing import Any, Dict, List, Optional, Tuple

TAB_NUM = {"1": "occ", "2": "lat", "3": "eo", "4": "rad"}
ANTERIOR = {11, 12, 13, 21, 22, 23, 31, 32, 33, 41, 42, 43}
POSTERIOR = {14, 15, 16, 17, 24, 25, 26, 27, 34, 35, 36, 37, 44, 45, 46, 47}

TOOTH_NAMES = {}
for q, (arch, side) in {1: ("maxillary", "right"), 2: ("maxillary", "left"), 3: ("mandibular", "left"), 4: ("mandibular", "right")}.items():
    for n, name in enumerate(["central incisor", "lateral incisor", "canine", "first premolar", "second premolar", "first molar", "second molar", "third molar"], 1):
        TOOTH_NAMES[q * 10 + n] = f"{arch} {side} {name}"

NOT_AVAILABLE_REASONS = ["Not taken at the time", "Patient declined", "Not applicable to this case", "Image lost or unusable"]

MODULES: Dict[str, Tuple[str, List[tuple]]] = {
    "CORE": ("Core – segmental implant", [
        (1, "3", "R", "Pre-op smile", "Full face, natural smile, Frankfort plane horizontal", ""),
        (1, "3", "O", "Pre-op face at rest", "Lips relaxed; incisal display at rest", ""),
        (1, "2", "R", "Pre-op frontal (retracted)", "Cheek retractors; teeth slightly apart; occlusal plane horizontal", ""),
        (1, "2", "R", "Pre-op {face} close-up – {site}", "Lens perpendicular to the site; both adjacent teeth in frame", ""),
        (1, "1", "R", "Pre-op occlusal – {arch} arch", "Occlusal mirror, full arch; flip the mirror image", ""),
        (1, "1", "R", "Pre-op occlusal close-up – {site}", "Ridge width and buccal concavity visible", ""),
        (1, "1", "O", "Opposing arch – occlusal", "", ""),
        (1, "4", "R", "Pre-op OPG", "", ""),
        (1, "4", "R", "Pre-op IOPA – {site}", "Paralleling technique; adjacent roots visible", "per_site"),
        (1, "4", "R", "CBCT cross-section – {site}", "At the planned implant axis; width and height measured", "per_site"),
        (2, "1", "R", "Incision & flap reflection – occlusal", "", "not_flapless"),
        (2, "1", "R", "Osteotomy with direction indicator – occlusal", "Bucco-lingual position relative to the arch form", ""),
        (2, "2", "R", "Direction indicator – {face}", "Mesio-distal angulation relative to adjacent teeth", ""),
        (2, "1", "R", "Implant placed – occlusal – {site}", "Platform position; remaining buccal bone (target ≥ 1.5–2 mm)", "not_socket"),
        (2, "2", "O", "Implant placed – {face}", "Platform depth relative to the crest", ""),
        (2, "1", "R", "Closure – sutures – occlusal", "", "not_flapless"),
        (2, "4", "R", "Post-op IOPA – {site}", "Full implant length and platform visible", "per_site"),
        (3, "1", "O", "Suture removal – occlusal", "", "not_flapless"),
        (3, "2", "O", "Uncovering – {face}", "", "not_provisional"),
        (3, "1", "O", "ISQ reading – device display", "", ""),
        (3, "4", "O", "IOPA at second stage – {site}", "", "per_site"),
        (3, "1", "R", "Healing abutment – occlusal", "", "not_provisional"),
        (3, "2", "R", "Healing abutment – {face}", "", "not_provisional"),
        (3, "1", "R", "Emergence profile – {site}", "Immediately after removing the healing abutment or provisional; sulcus shape and tissue health", ""),
        (4, "1", "R", "Scan body / impression coping – occlusal", "Fully seated; confirm radiographically if subgingival", ""),
        (4, "2", "O", "Scan body – {face}", "", ""),
        (4, "2", "O", "Restoration try-in – {face}", "", ""),
        (4, "1", "R", "Final restoration – occlusal", "Screw-access channel position if screw-retained", ""),
        (4, "2", "R", "Final restoration – {face} close-up", "Same angle and framing as the Phase 1 close-up", ""),
        (4, "2", "R", "Final frontal (retracted)", "Same framing as Phase 1", ""),
        (4, "3", "R", "Final smile", "Same framing as Phase 1", ""),
        (4, "4", "R", "IOPA at delivery – {site}", "Baseline marginal bone level; paralleling, reproducible", "per_site"),
        (5, "2", "R", "Recall – {face} close-up", "Same angle as the final close-up", "every_visit"),
        (5, "1", "R", "Recall – occlusal", "", "every_visit"),
        (5, "2", "O", "Peri-implant probing – {face}", "Plastic probe; bleeding and suppuration visible", "every_visit"),
        (5, "4", "R", "Recall IOPA – {site}", "Same projection as the delivery IOPA", "per_site annual"),
        (5, "3", "O", "Recall smile", "", "annual"),
    ]),
    "ANT": ("Anterior aesthetic zone", [
        (1, "3", "R", "Pre-op face at rest", "Incisal display at rest", ""),
        (1, "3", "R", "Pre-op smile close-up – lip line", "Maximal smile; record high / average / low lip line and gingival display", ""),
        (1, "3", "O", "Pre-op profile", "Right profile, Frankfort plane horizontal", ""),
        (1, "2", "R", "Gingival phenotype – probe transparency – {site}", "Probe in the mid-facial sulcus; visible outline = thin phenotype", ""),
        (1, "2", "O", "Pre-op frontal with contralateral tooth – {site}", "Frame the site and its contralateral tooth for symmetry", ""),
        (2, "2", "R", "Implant placed – {face}", "Labial bone thickness and platform depth (3–4 mm below the planned mucosal margin)", ""),
        (3, "2", "O", "Provisional restoration – {face}", "Soft-tissue conditioning", ""),
        (3, "1", "O", "Soft-tissue contour with provisional – occlusal", "", ""),
        (4, "2", "R", "Shade selection – shade tab with reference – {site}", "Tab edge-to-edge with the adjacent tooth; cross-polarised if available", ""),
        (4, "1", "O", "Customised impression coping – emergence transfer", "", ""),
        (4, "2", "R", "Final – contralateral comparison – {site}", "Papilla fill and mid-facial mucosal level vs contralateral (pink esthetic score)", ""),
        (4, "3", "R", "Final smile close-up – lip line", "Same framing as Phase 1", ""),
        (4, "3", "R", "Final face at rest", "", ""),
        (5, "2", "R", "Recall frontal (retracted)", "", "annual"),
        (5, "3", "R", "Recall smile", "", "annual"),
        (5, "2", "R", "Recall – mid-facial mucosa vs contralateral – {site}", "Recession tracking", "annual"),
    ]),
    "POST": ("Posterior segment", [
        (1, "2", "R", "Pre-op lateral – {side} side", "Lateral retractor and mirror; buccal segment in occlusion", ""),
        (1, "2", "O", "Inter-arch space – {face} in occlusion", "Restorative space at the site", ""),
        (4, "2", "R", "Final lateral – {side} side", "Same framing as Phase 1", ""),
        (4, "1", "R", "Final occlusal contacts – articulating paper", "Light centric contacts; no excursive contacts on the implant crown", ""),
        (5, "2", "O", "Recall lateral – {side} side", "", "annual"),
    ]),
    "MULTI": ("Multiple implants", [
        (1, "2", "RA", "Diagnostic wax-up / mock-up – frontal", "", ""),
        (2, "1", "R", "Direction indicators – parallelism – occlusal", "All indicators in place; inter-implant distance ≥ 3 mm, ≥ 1.5 mm to teeth", ""),
        (2, "2", "R", "Direction indicators – parallelism – {face}", "Parallel to each other and to the path of insertion", ""),
        (4, "1", "O", "Splinted framework / multi-unit try-in – occlusal", "", ""),
        (4, "2", "O", "Hygiene access – embrasures – {face}", "Interdental brush passes through", ""),
        (5, "2", "O", "Interdental cleaning access – {face}", "", "annual"),
    ]),
    "T_IAN": ("Site anatomy – inferior alveolar canal", [(1, "4", "R", "CBCT – distance to inferior alveolar canal – {site}", "Crest to canal; keep ≥ 2 mm safety margin", "per_site")]),
    "T_MF": ("Site anatomy – mental foramen", [(1, "4", "R", "CBCT – mental foramen and anterior loop", "Premolar sites", "")]),
    "T_SIN": ("Site anatomy – maxillary sinus", [(1, "4", "R", "CBCT – sinus floor and residual bone height – {site}", "", "per_site")]),
    "T_NPC": ("Site anatomy – nasopalatine canal", [(1, "4", "R", "CBCT – nasopalatine canal", "Central incisor sites; canal width and proximity", "")]),
    "T_LING": ("Site anatomy – mandibular lingual cortex", [(1, "4", "R", "CBCT – lingual cortex and lingual foramina", "Mandibular anterior; perforation risk", "")]),
    "IMM_ANT": ("Immediate – anterior", [
        (1, "2", "R", "Pre-op {face} close-up – {site}", "Before extraction: gingival margin, papillae and root prominence", ""),
        (1, "4", "R", "CBCT – labial plate thickness and socket type – {site}", "Root position in the alveolus; Elian socket type", "per_site"),
        (2, "2", "O", "Extracted tooth – root intact", "", ""),
        (2, "1", "R", "Extraction socket – occlusal – {site}", "Labial wall intact on probing", ""),
        (2, "1", "R", "Implant in socket – occlusal, labial gap – {site}", "Palatal position; gap ≥ 2 mm to the labial plate", ""),
        (2, "1", "R", "Gap graft – occlusal", "", ""),
        (2, "2", "R", "Immediate provisional / customised healing abutment – {face}", "Out of occlusion in all excursions", ""),
        (3, "2", "R", "Soft tissue with provisional – {face}", "", ""),
        (3, "1", "R", "Soft-tissue contour with provisional – occlusal", "Ridge contour preserved", ""),
        (4, "1", "R", "Customised impression coping – emergence transfer", "", ""),
    ]),
    "IMM_POST": ("Immediate – posterior", [
        (1, "2", "R", "Pre-op {face} close-up – {site}", "Before extraction: tooth, gingival margin and furcation status", ""),
        (1, "1", "R", "Pre-op occlusal close-up – {site}", "Before extraction", ""),
        (1, "4", "R", "CBCT – inter-radicular septum and socket – {site}", "Septum width and height for molar sites", "per_site"),
        (2, "1", "R", "Extraction socket – occlusal, septum preserved – {site}", "Roots sectioned; septum intact", ""),
        (2, "1", "R", "Implant in septum / socket – occlusal – {site}", "", ""),
        (2, "1", "O", "Gap graft / socket seal – occlusal", "", ""),
        (2, "1", "O", "Customised healing abutment – occlusal", "", ""),
    ]),
    "SINUS": ("Sinus lift", [
        (1, "4", "R", "CBCT – sinus septa, membrane thickness and ostium (coronal)", "Mucosal thickening, septa, ostium patency", ""),
        (2, "2", "R", "Lateral window – outline – {side}", "Window position relative to the sinus floor", "lateral_only"),
        (2, "2", "R", "Schneiderian membrane elevated – window", "Membrane intact (record any perforation in notes)", "lateral_only"),
        (2, "2", "R", "Graft packed – window", "", "lateral_only"),
        (2, "2", "O", "Membrane over the window", "", "lateral_only"),
        (2, "1", "O", "Crestal osteotome / sinus kit – depth stop", "", "crestal_only"),
        (2, "4", "O", "Intra-op IOPA – membrane tenting", "", "crestal_only"),
        (2, "4", "R", "Post-op OPG – graft dome", "Graft above the implant apex", ""),
        (2, "4", "O", "Post-op CBCT – graft volume", "", ""),
        (3, "4", "R", "IOPA / CBCT – graft maturation before loading – {site}", "", "per_site"),
        (5, "4", "O", "Recall OPG – graft height around the apex", "", "annual"),
    ]),
    "PET": ("Partial extraction therapy (socket shield)", [
        (1, "2", "R", "Pre-op {face} close-up – {site}", "Gingival architecture to be preserved by the shield", ""),
        (1, "4", "R", "CBCT – root position and labial plate – {site}", "Socket-shield planning", "per_site"),
        (2, "1", "R", "Root decoronated at the crest – occlusal – {site}", "", ""),
        (2, "1", "R", "Root sectioned, palatal fragment removed – occlusal", "", ""),
        (2, "1", "R", "Shield prepared – occlusal – {site}", "C-shape, 1–1.5 mm thick, coronal edge at the bone crest and bevelled", ""),
        (2, "1", "R", "Implant placed palatal to the shield – occlusal", "", ""),
        (2, "1", "O", "Gap graft – occlusal", "", ""),
        (2, "2", "R", "Immediate provisional – {face}", "Out of occlusion", ""),
        (3, "2", "R", "Soft tissue with provisional – {face}", "", ""),
        (3, "1", "R", "Emergence profile – shield coronal edge", "Shield not exposed", ""),
        (5, "1", "R", "Recall occlusal – shield exposure check", "", "every_visit"),
        (5, "2", "R", "Recall – mid-facial mucosa vs contralateral – {site}", "", "annual"),
    ]),
    "GBR": ("Guided bone regeneration", [
        (1, "4", "R", "CBCT – defect morphology – {site}", "Horizontal / vertical deficiency classified", "per_site"),
        (2, "2", "R", "Defect after flap – {face}", "Dehiscence / fenestration measured with a probe", ""),
        (2, "1", "R", "Defect after flap – occlusal", "", ""),
        (2, "2", "R", "Implant placed – exposed threads – {face}", "", ""),
        (2, "2", "R", "Graft placed – {face}", "Particulate graft over the exposed threads, contour over-built", ""),
        (2, "2", "R", "Membrane fixed – pins / sutures – {face}", "", ""),
        (2, "2", "O", "Periosteal releasing incision", "", ""),
        (2, "1", "R", "Tension-free primary closure – occlusal", "", ""),
        (2, "4", "O", "Post-op CBCT – augmented contour", "", ""),
        (3, "1", "R", "Wound healing – exposure check (2 weeks)", "Membrane exposure noted", ""),
        (3, "2", "O", "Re-entry – regenerated bone – {face}", "If re-entry is performed", ""),
        (5, "1", "R", "Recall occlusal – buccal contour", "", "annual"),
    ]),
    "GUIDED": ("Guided surgery", [
        (1, "2", "O", "Intraoral scan / model – {face}", "", ""),
        (1, "4", "R", "Virtual plan – implant in CBCT cross-section – {site}", "Planned position, length and diameter", "per_site"),
        (1, "4", "O", "Virtual plan – 3D view with guide", "", ""),
        (1, "1", "R", "Surgical guide try-in – fit and inspection windows", "Fully seated and stable, no rocking", ""),
        (2, "1", "R", "Guide seated – occlusal", "", ""),
        (2, "1", "R", "Tissue punch – occlusal", "", "flapless_only"),
        (2, "1", "O", "Guided drilling through the sleeve", "", ""),
        (2, "1", "R", "Implant placed through the guide – occlusal", "", ""),
        (2, "4", "O", "Post-op CBCT – deviation from plan", "Entry, apex and angular deviation", ""),
    ]),
    "OD": ("Implant overdenture", [
        (1, "3", "R", "Face at rest with existing denture", "", ""), (1, "3", "R", "Smile with existing denture", "", ""),
        (1, "3", "R", "Profile with existing denture", "Lip support", ""), (1, "2", "R", "Existing denture in occlusion – frontal", "", ""),
        (1, "1", "O", "Existing denture – intaglio", "", ""), (1, "1", "R", "Edentulous {arch} arch – occlusal", "", ""),
        (1, "1", "R", "Opposing arch – occlusal", "", ""), (1, "4", "R", "Pre-op OPG", "", ""),
        (1, "4", "R", "CBCT cross-section – {site}", "", "per_site"),
        (2, "1", "R", "Crestal incision / flap – occlusal", "", ""), (2, "1", "R", "Direction indicators – parallelism – occlusal", "", ""),
        (2, "2", "R", "Direction indicators – frontal", "Parallel to each other and to the denture path of insertion", ""),
        (2, "1", "R", "Implants placed – occlusal", "", ""), (2, "1", "R", "Closure – sutures – occlusal", "", ""), (2, "4", "R", "Post-op OPG", "", ""),
        (3, "1", "R", "Healing abutments – occlusal", "", ""), (3, "1", "O", "Denture relieved / soft reline – intaglio", "", ""),
        (4, "1", "R", "Attachments in place (locator / ball / bar) – occlusal", "", ""), (4, "2", "R", "Attachments – frontal (height above mucosa)", "", ""),
        (4, "1", "R", "Housings picked up – denture intaglio", "", ""), (4, "2", "R", "Final overdenture in occlusion – frontal", "", ""),
        (4, "3", "R", "Final face at rest", "", ""), (4, "3", "R", "Final smile", "", ""), (4, "3", "R", "Final profile", "", ""),
        (4, "4", "R", "OPG at delivery", "", ""), (4, "4", "O", "IOPA at delivery – {site}", "", "per_site"),
        (5, "1", "R", "Recall attachments – occlusal", "Attachment wear and peri-implant mucosa", "every_visit"),
        (5, "1", "O", "Recall intaglio – insert wear", "", "every_visit"), (5, "2", "O", "Recall overdenture in occlusion – frontal", "", "annual"),
        (5, "4", "R", "Recall OPG", "", "annual"),
    ]),
    "FA": ("Full-arch fixed", [
        (1, "3", "R", "Pre-op face at rest", "Incisal display at rest", ""), (1, "3", "R", "Pre-op smile", "", ""),
        (1, "3", "R", "Pre-op maximal smile – transition line", "The prosthesis–gingiva junction must stay hidden behind the lip", ""),
        (1, "3", "R", "Pre-op profile", "Lip support and lower facial height", ""), (1, "2", "R", "Pre-op frontal (retracted)", "", ""),
        (1, "2", "R", "Pre-op lateral – right", "", ""), (1, "2", "R", "Pre-op lateral – left", "", ""), (1, "2", "O", "Existing prosthesis – frontal", "", ""),
        (1, "1", "R", "Pre-op occlusal – {arch} arch", "", ""), (1, "1", "R", "Opposing arch – occlusal", "", ""), (1, "4", "R", "Pre-op OPG", "", ""),
        (1, "4", "R", "CBCT – panoramic reconstruction", "", ""), (1, "4", "R", "CBCT cross-sections – planned implant sites", "", ""),
        (1, "4", "R", "Virtual plan – AP spread and cantilever", "Cantilever within 1.5–2 × the AP spread", ""),
        (2, "1", "O", "Extractions – occlusal", "", ""), (2, "1", "R", "Alveoloplasty / bone reduction – occlusal", "Prosthetic space ≥ 12–15 mm for a hybrid (FP-3) prosthesis", ""),
        (2, "2", "O", "Bone reduction – frontal (reduction guide)", "", ""), (2, "1", "R", "Direction indicators – occlusal", "", ""),
        (2, "1", "R", "Implants placed – occlusal", "Distribution and distal tilt", ""), (2, "1", "R", "Multi-unit abutments placed – occlusal", "", ""),
        (2, "2", "O", "Multi-unit abutments – frontal", "", ""), (2, "1", "R", "Closure around multi-unit abutments – occlusal", "", ""),
        (2, "2", "R", "Immediate prosthesis delivered – frontal (retracted)", "", ""), (2, "1", "R", "Immediate prosthesis – occlusal (screw access)", "", ""),
        (2, "1", "O", "Immediate prosthesis – intaglio", "", ""), (2, "3", "R", "Immediate prosthesis – smile", "", ""), (2, "4", "R", "Post-op OPG", "Seating of abutments and prosthesis", ""),
        (3, "2", "R", "Provisional at review – frontal (retracted)", "", ""), (3, "1", "R", "Prosthesis removed – peri-implant mucosa – occlusal", "", ""),
        (3, "4", "O", "OPG before definitive impression", "", ""),
        (4, "1", "R", "Splinted impression copings on multi-units – occlusal", "", ""), (4, "1", "R", "Verification jig – occlusal", "One-screw (Sheffield) test", ""),
        (4, "4", "O", "Verification jig seating – OPG / IOPA", "", ""), (4, "2", "O", "Jaw relation record – frontal", "", ""),
        (4, "2", "R", "Try-in (wax / printed) – frontal", "", ""), (4, "3", "R", "Try-in – smile", "Midline, smile line, lip support", ""),
        (4, "1", "O", "Framework try-in – occlusal", "Passive fit", ""), (4, "1", "R", "Final prosthesis – intaglio", "Convex, cleansable intaglio", ""),
        (4, "2", "R", "Final prosthesis – frontal (retracted)", "", ""), (4, "2", "R", "Final prosthesis – right lateral", "", ""),
        (4, "2", "R", "Final prosthesis – left lateral", "", ""), (4, "1", "R", "Final prosthesis – occlusal", "", ""),
        (4, "3", "R", "Final face at rest", "", ""), (4, "3", "R", "Final smile", "", ""), (4, "3", "R", "Final profile", "", ""),
        (4, "4", "R", "OPG at delivery", "", ""), (4, "4", "O", "IOPA at delivery – each implant", "Baseline bone levels", ""),
        (5, "2", "R", "Recall frontal (retracted)", "", "every_visit"), (5, "1", "O", "Recall occlusal – prosthesis", "", "every_visit"),
        (5, "1", "R", "Prosthesis removed – peri-implant mucosa – occlusal", "", "annual"), (5, "1", "R", "Prosthesis removed – intaglio (hygiene)", "", "annual"),
        (5, "3", "R", "Recall smile", "", "annual"), (5, "4", "R", "Recall OPG", "", "annual"),
    ]),
    "FA_MAX": ("Full-arch anatomy – maxilla", [(1, "4", "R", "CBCT – sinus anterior walls and nasal floor", "Limits for the distal and anterior implants", "")]),
    "FA_MAND": ("Full-arch anatomy – mandible", [(1, "4", "R", "CBCT – mental foramina and anterior loops", "Distal implants mesial to the loop", "")]),
    "AO4": ("All-on-4 specifics", [(1, "4", "R", "Virtual plan – distal implants tilted up to 45°", "Emergence near the second-premolar position", "")]),
    "ZYG": ("Zygomatic implants", [
        (1, "4", "R", "CBCT – zygoma path and ZAGA type – each side", "Classify ZAGA 0–4", ""), (1, "4", "R", "CBCT – maxillary sinus health (coronal)", "", ""),
        (1, "4", "R", "Virtual plan – zygoma trajectory", "", ""),
        (2, "2", "R", "Zygomatic buttress and body exposed – {side}", "Infra-orbital nerve and orbital rim identified", ""),
        (2, "2", "R", "Zygoma osteotomy path / sinus window – {side}", "", ""), (2, "1", "R", "Zygoma implant head emergence – occlusal", "Crestal or slightly palatal emergence", ""),
        (2, "4", "R", "Post-op CBCT – zygoma implant position", "Apex in the zygoma body; orbit and infratemporal fossa clear", ""),
        (2, "3", "O", "Post-op face – swelling / haematoma", "", ""), (3, "1", "R", "Soft tissue around zygoma heads – occlusal", "Dehiscence, palatal bulk", ""),
        (5, "1", "R", "Recall – soft tissue at zygoma heads (prosthesis removed)", "", "annual"), (5, "4", "O", "Recall CBCT – sinus", "At 1 year", "annual"),
    ]),
    "PTG": ("Pterygoid implants", [
        (1, "4", "R", "CBCT – pterygomaxillary junction – each side", "Tuberosity to pterygoid plate path", ""),
        (2, "1", "R", "Tuberosity osteotomy – occlusal", "", ""), (2, "1", "R", "Pterygoid implant placed – occlusal", "", ""),
        (2, "2", "O", "Pterygoid implant – lateral", "", ""), (5, "1", "R", "Recall – pterygoid site (prosthesis removed)", "Distal hygiene access", "annual"),
    ]),
}

# v1.4 labels → new label templates (site-agnostic), so earlier photos keep matching.
V14_SYNONYMS = {
    "Pre-op occlusal – full arch": "Pre-op occlusal – {arch} arch", "Pre-op occlusal – implant site": "Pre-op occlusal close-up – {site}",
    "Pre-op lateral – implant side": "Pre-op lateral – {side} side", "Pre-op buccal – implant site": "Pre-op {face} close-up – {site}",
    "Surgical guide try-in – occlusal": "Surgical guide try-in – fit and inspection windows",
    "Incision & flap reflection": "Incision & flap reflection – occlusal", "Osteotomy – guided drilling": "Osteotomy with direction indicator – occlusal",
    "Implant placed – occlusal": "Implant placed – occlusal – {site}", "Closure – sutures": "Closure – sutures – occlusal",
    "Direction indicator – buccal": "Direction indicator – {face}", "Implant placed – buccal": "Implant placed – {face}",
    "Post-op IOPA": "Post-op IOPA – {site}", "Healing abutment – buccal": "Healing abutment – {face}", "Emergence profile": "Emergence profile – {site}",
    "Uncovering – buccal": "Uncovering – {face}", "IOPA at second stage": "IOPA at second stage – {site}",
    "Scan body – occlusal": "Scan body / impression coping – occlusal", "Final crown – occlusal": "Final restoration – occlusal",
    "Scan body – buccal": "Scan body – {face}", "Crown try-in – buccal": "Restoration try-in – {face}",
    "Final crown – buccal": "Final restoration – {face} close-up", "Final lateral – implant side": "Final lateral – {side} side",
    "IOPA at crown delivery": "IOPA at delivery – {site}", "Recall – buccal": "Recall – {face} close-up",
    "Recall – frontal": "Recall frontal (retracted)", "Peri-implant probing – buccal": "Peri-implant probing – {face}",
    "Pre-op IOPA": "Pre-op IOPA – {site}", "CBCT cross-section – implant site": "CBCT cross-section – {site}",
    "Final occlusal – full arch": "Final restoration – occlusal", "Pre-op frontal (retracted)": "Pre-op frontal (retracted)",
    "Recall IOPA": "Recall IOPA – {site}", "Recall – occlusal": "Recall – occlusal", "Opposing arch – occlusal": "Opposing arch – occlusal",
}

PROCEDURE_MAP = {  # app procedure name → (site_mode, base modules, options)
    "Single Conventional Implant": ("teeth", ["CORE"], {}), "Conventional Single Implant": ("teeth", ["CORE"], {}),
    "Multiple Conventional Implants": ("teeth", ["CORE", "MULTI"], {}),
    "Multiple Implants": ("teeth", ["CORE", "MULTI"], {}),
    "Immediate Implant": ("teeth", ["CORE"], {"flapless": True, "provisional": True, "socket": True}),
    "Sinus Lift": ("teeth", ["CORE", "POST", "SINUS", "T_SIN"], {"approach": "lateral"}),
    "Partial Extraction Therapy": ("teeth", ["CORE", "ANT", "PET"], {"flapless": True, "provisional": True, "socket": True}),
    "Implant Placement with Guided Bone Regeneration": ("teeth", ["CORE", "GBR"], {}),
    "Guided Surgery": ("teeth", ["CORE", "GUIDED"], {"flapless": False}),
    "Implant Overdenture": ("arch", ["OD"], {}),
    "All on 4": ("arch", ["FA", "AO4"], {}), "All on 6": ("arch", ["FA"], {}), "All on X": ("arch", ["FA"], {}),
    "Quad Zygoma Implants": ("maxilla", ["FA", "ZYG"], {}), "Quad Zygoma": ("maxilla", ["FA", "ZYG"], {}),
    "Zygoma and Pterygoid Implants": ("maxilla", ["FA", "ZYG", "PTG"], {}),
    "Pterygoid and Conventional Implants": ("maxilla", ["FA", "PTG"], {}),
    "Zygoma and Conventional Implants": ("maxilla", ["FA", "ZYG"], {}),
    "Zygoma, Pterygoid and Conventional Implants": ("maxilla", ["FA", "ZYG", "PTG"], {}),
}


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")[:48]


def parse_teeth(proc: Dict[str, Any]) -> List[int]:
    raw: List[str] = []
    for k in ("implant_site", "edentulous_site"):
        if proc.get(k):
            raw += re.split(r"[,\s/;]+", str(proc[k]))
    for k in ("edentulous_sites", "implant_sites", "teeth"):
        if isinstance(proc.get(k), list):
            raw += [str(x) for x in proc[k]]
    for imp in proc.get("implants") or []:
        if isinstance(imp, dict) and imp.get("tooth_number"):
            raw.append(str(imp["tooth_number"]))
    out = []
    for r in raw:
        m = re.fullmatch(r"\d{2}", r.strip())
        if m and int(r) in TOOTH_NAMES and int(r) not in out:
            out.append(int(r))
    return sorted(out)


def case_arch(proc: Dict[str, Any], teeth: List[int], site_mode: str) -> str:
    if site_mode == "maxilla":
        return "maxillary"
    a = (proc.get("arch") or "").lower()
    if "max" in a or "upper" in a:
        return "maxillary"
    if "mand" in a or "lower" in a:
        return "mandibular"
    if teeth:
        return "maxillary" if teeth[0] < 30 else "mandibular"
    return "maxillary"


def site_text(teeth: List[int]) -> str:
    if not teeth:
        return "implant site"
    runs, start, prev = [], teeth[0], teeth[0]
    for t in teeth[1:]:
        if t == prev + 1 and t // 10 == prev // 10:
            prev = t
            continue
        runs.append(f"{start}–{prev}" if start != prev else str(start))
        start = prev = t
    runs.append(f"{start}–{prev}" if start != prev else str(start))
    return " · ".join(runs)


def default_options(proc: Dict[str, Any]) -> Dict[str, Any]:
    _, _, opts = PROCEDURE_MAP.get(proc.get("implant_procedure_type") or "", ("teeth", ["CORE"], {}))
    return {"flapless": bool(opts.get("flapless", False)), "approach": opts.get("approach", "lateral"),
            "provisional": bool(opts.get("provisional", False)), "socket": bool(opts.get("socket", False))}


def resolve_case_protocol(proc: Dict[str, Any], options: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Appendix A resolver → rendered items for this case (all phases)."""
    ptype = proc.get("implant_procedure_type") or ""
    site_mode, modules, _ = PROCEDURE_MAP.get(ptype, ("teeth", ["CORE"], {}))
    modules = list(modules)
    opts = {**default_options(proc), **(options or {})}
    teeth = parse_teeth(proc)
    arch = case_arch(proc, teeth, site_mode)
    ant = [t for t in teeth if t in ANTERIOR]
    post = [t for t in teeth if t in POSTERIOR]
    if site_mode == "teeth":
        if ant and "ANT" not in modules and ptype not in ("Sinus Lift",):
            modules.append("ANT")
        if post and "POST" not in modules:
            modules.append("POST")
        if len(teeth) > 1 and "MULTI" not in modules:
            modules.append("MULTI")
        if ptype == "Immediate Implant":
            modules.append("IMM_ANT" if ant and not post else "IMM_POST")
        elif ptype in ("Multiple Implants", "Multiple Conventional Implants"):
            # Dec 2026: per-site plan — add the immediate-placement module for
            # the extraction sites of a mixed multiple-implant case.
            ext = []
            for t, e in (proc.get("site_plan") or {}).items():
                if (e or {}).get("site_type") in ("immediate", "pet"):
                    try:
                        ext.append(int(t))
                    except (TypeError, ValueError):
                        pass
            if ext:
                ext_ant = [t for t in ext if t in ANTERIOR]
                ext_post = [t for t in ext if t in POSTERIOR]
                modules.append("IMM_ANT" if ext_ant and not ext_post else "IMM_POST")
        if any(t in {34, 35, 36, 37, 44, 45, 46, 47} for t in teeth):
            modules.append("T_IAN")
        if any(t in {34, 35, 44, 45} for t in teeth):
            modules.append("T_MF")
        if any(t in {14, 15, 16, 17, 24, 25, 26, 27} for t in teeth) and "T_SIN" not in modules:
            modules.append("T_SIN")
        if any(t in {11, 21} for t in teeth):
            modules.append("T_NPC")
        if any(t in {31, 32, 33, 41, 42, 43} for t in teeth):
            modules.append("T_LING")
    else:
        modules.append("FA_MAX" if arch == "maxillary" else "FA_MAND")
    face = "labial" if ant and not post else ("buccal" if post and not ant else "buccal/labial")
    sides = sorted({"right" if t // 10 in (1, 4) else "left" for t in teeth})
    side = " and ".join(sides) if sides else "implant"
    ctx = {"site": site_text(teeth), "face": face, "arch": arch, "side": side}

    items: Dict[Tuple[int, str, str], Dict[str, Any]] = {}
    seq_counter: Dict[Tuple[int, str], int] = {}
    for mod in modules:
        title, rows = MODULES[mod]
        for (phase, tabn, req, tmpl, hint, rules) in rows:
            rl = rules.split()
            if "not_flapless" in rl and opts["flapless"]:
                continue
            if "flapless_only" in rl and not opts["flapless"]:
                continue
            if "not_socket" in rl and opts["socket"]:
                continue
            if "not_provisional" in rl and opts["provisional"]:
                continue
            if "lateral_only" in rl and opts["approach"] != "lateral":
                continue
            if "crestal_only" in rl and opts["approach"] != "crestal":
                continue
            tab = TAB_NUM[tabn]
            required = req == "R" or (req == "RA" and bool(ant))
            per_site = "per_site" in rl and len(teeth) > 1 and "{site}" in tmpl
            sites = [[t] for t in teeth] if per_site else [teeth]
            for st in sites:
                label = tmpl.format(**{**ctx, "site": site_text(st) if st else ctx["site"]})
                k = (phase, tab, label.casefold())
                key = slug(f"{tmpl}") + (f"_{st[0]}" if per_site else "")
                base_key = slug(tmpl)
                if k in items:
                    items[k]["required"] = items[k]["required"] or required
                    continue
                seq_counter[(phase, tab)] = seq_counter.get((phase, tab), 0) + 10
                items[k] = {"key": f"ip_{key}", "base_key": f"ip_{base_key}", "scope": "implanr", "phase": phase, "tab": tab,
                            "sequence": seq_counter[(phase, tab)], "label": label, "template": tmpl, "view": infer_view(tab, label),
                            "required": required, "module": mod, "module_title": title, "per_visit": phase == 5,
                            "visit_rule": "annual" if "annual" in rl else ("every_visit" if phase == 5 else None),
                            "capture_hint": hint, "synonyms": [s for s, t in V14_SYNONYMS.items() if t == tmpl], "site": st}
    out = sorted(items.values(), key=lambda i: (i["phase"], i["tab"], i["sequence"]))
    return {"items": out, "modules": modules, "teeth": teeth, "arch": arch, "options": opts, "context": ctx,
            "tooth_names": {str(t): TOOTH_NAMES[t] for t in teeth}, "procedure_type": ptype, "site_mode": site_mode}


def infer_view(tab: str, label: str) -> str:
    l = label.lower()
    if tab == "occ":
        return "OCC_OPPOSING" if "opposing" in l else ("OCC_ARCH" if "arch" in l and "close" not in l else "OCC_SITE")
    if tab == "lat":
        return "LAT_FRONTAL" if "frontal" in l else ("LAT_SIDE" if "lateral" in l else "LAT_SITE_BUCCAL")
    if tab == "eo":
        return "EO_PROFILE" if "profile" in l else ("EO_REST" if "rest" in l else "EO_SMILE")
    return "RAD_CBCT" if "cbct" in l or "virtual plan" in l else ("RAD_OPG" if "opg" in l else "RAD_IOPA")


def admin_catalogue() -> List[Dict[str, Any]]:
    """Unrendered module items for the institution admin screen."""
    out = []
    for mod, (title, rows) in MODULES.items():
        for (phase, tabn, req, tmpl, hint, rules) in rows:
            out.append({"key": f"ip_{slug(tmpl)}", "phase": phase, "tab": TAB_NUM[tabn], "label": tmpl, "req": req, "module": mod,
                        "module_title": title, "capture_hint": hint, "rules": rules, "scope": "implanr", "implanr_required": req == "R",
                        "required": req == "R", "view": infer_view(TAB_NUM[tabn], tmpl)})
    return out
