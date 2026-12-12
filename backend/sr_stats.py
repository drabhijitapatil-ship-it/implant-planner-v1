"""Systematic Review & Meta-analysis — statistics engine (pure Python + numpy).

Effect sizes, data conversions, pooling (common-effect and random-effects),
heterogeneity, prediction intervals, subgroup analysis, meta-regression,
leave-one-out, cumulative analysis and Egger's test.

Defaults follow Cochrane Handbook ch. 10 (2024 update) / RevMan 2025:
random-effects with REML for tau^2, Q-profile CI for tau^2, I^2 from tau^2,
HKSJ CI available, t-based prediction interval (k-2 df).

The formulas mirror R `metafor` (escalc / rma.uni) so results can be
re-checked with the generated R script (sr_engine.r_script).
"""
from __future__ import annotations

import math
from typing import Any, Callable, Optional, Sequence

import numpy as np

# --------------------------------------------------------------------------
# Special functions (no scipy dependency in production)
# --------------------------------------------------------------------------


def norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def norm_ppf(p: float) -> float:
    """Inverse standard normal CDF (Acklam's algorithm, refined by one Halley step)."""
    if not 0.0 < p < 1.0:
        raise ValueError("p must be in (0, 1)")
    a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00]
    b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01]
    c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00]
    d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00]
    plow, phigh = 0.02425, 1 - 0.02425
    if p < plow:
        q = math.sqrt(-2 * math.log(p))
        x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    elif p <= phigh:
        q = p - 0.5
        r = q * q
        x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    else:
        q = math.sqrt(-2 * math.log(1 - p))
        x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    e = norm_cdf(x) - p
    u = e * math.sqrt(2 * math.pi) * math.exp(x * x / 2)
    return x - u / (1 + x * u / 2)


def _betacf(a: float, b: float, x: float) -> float:
    maxit, eps, fpmin = 300, 3e-16, 1e-300
    qab, qap, qam = a + b, a + 1.0, a - 1.0
    c, d = 1.0, 1.0 - qab * x / qap
    if abs(d) < fpmin:
        d = fpmin
    d = 1.0 / d
    h = d
    for m in range(1, maxit + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        de = d * c
        h *= de
        if abs(de - 1.0) < eps:
            break
    return h


def betainc(a: float, b: float, x: float) -> float:
    """Regularised incomplete beta I_x(a, b)."""
    if x <= 0:
        return 0.0
    if x >= 1:
        return 1.0
    lbeta = math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1 - x)
    if x < (a + 1) / (a + b + 2):
        return math.exp(lbeta) * _betacf(a, b, x) / a
    return 1.0 - math.exp(lbeta) * _betacf(b, a, 1 - x) / b


def t_cdf(t: float, df: float) -> float:
    if df <= 0:
        raise ValueError("df must be > 0")
    x = df / (df + t * t)
    tail = 0.5 * betainc(df / 2.0, 0.5, x)
    return 1.0 - tail if t > 0 else tail


def t_ppf(p: float, df: float) -> float:
    if not 0.0 < p < 1.0:
        raise ValueError("p must be in (0, 1)")
    lo, hi = -1e3, 1e3
    for _ in range(200):
        mid = (lo + hi) / 2
        if t_cdf(mid, df) < p:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def _gammainc_lower_reg(s: float, x: float) -> float:
    if x <= 0:
        return 0.0
    if x < s + 1:
        term = 1.0 / s
        total = term
        n = s
        for _ in range(1000):
            n += 1
            term *= x / n
            total += term
            if abs(term) < abs(total) * 1e-15:
                break
        return total * math.exp(-x + s * math.log(x) - math.lgamma(s))
    # continued fraction for the upper tail
    b = x + 1 - s
    c = 1e300
    d = 1 / b
    h = d
    for i in range(1, 1000):
        an = -i * (i - s)
        b += 2
        d = an * d + b
        if abs(d) < 1e-300:
            d = 1e-300
        c = b + an / c
        if abs(c) < 1e-300:
            c = 1e-300
        d = 1 / d
        de = d * c
        h *= de
        if abs(de - 1) < 1e-15:
            break
    return 1.0 - math.exp(-x + s * math.log(x) - math.lgamma(s)) * h


def chi2_cdf(x: float, df: float) -> float:
    return _gammainc_lower_reg(df / 2.0, x / 2.0)


def chi2_sf(x: float, df: float) -> float:
    return max(0.0, 1.0 - chi2_cdf(x, df))


def chi2_ppf(p: float, df: float) -> float:
    lo, hi = 0.0, max(10.0, df * 10 + 100)
    for _ in range(300):
        mid = (lo + hi) / 2
        if chi2_cdf(mid, df) < p:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


# --------------------------------------------------------------------------
# Data conversions (Cochrane Handbook 6.5; Wan 2014; Luo 2018)
# --------------------------------------------------------------------------


class ConversionError(ValueError):
    pass


def _pos(v: Any, name: str) -> float:
    try:
        f = float(v)
    except (TypeError, ValueError):
        raise ConversionError(f"{name} must be a number")
    if not math.isfinite(f):
        raise ConversionError(f"{name} must be finite")
    return f


def sd_from_se(se: float, n: float) -> float:
    se, n = _pos(se, "SE"), _pos(n, "n")
    if se < 0 or n < 1:
        raise ConversionError("SE must be ≥0 and n ≥1")
    return se * math.sqrt(n)


def sd_from_ci(lower: float, upper: float, n: float) -> float:
    """SD of one group from the 95% CI of its mean (t-based when n < 60, Cochrane 6.5.2.2)."""
    lower, upper, n = _pos(lower, "lower"), _pos(upper, "upper"), _pos(n, "n")
    if upper <= lower or n < 2:
        raise ConversionError("Upper must exceed lower, and n must be ≥2")
    q = t_ppf(0.975, n - 1) if n < 60 else 1.96
    return math.sqrt(n) * (upper - lower) / (2 * q)


def se_from_ci(lower: float, upper: float, ratio: bool = False, level: float = 0.95) -> float:
    lower, upper = _pos(lower, "lower"), _pos(upper, "upper")
    if ratio:
        if lower <= 0 or upper <= 0:
            raise ConversionError("Ratio CIs must be > 0")
        lower, upper = math.log(lower), math.log(upper)
    if upper <= lower:
        raise ConversionError("Upper must exceed lower")
    z = norm_ppf(0.5 + level / 2)
    return (upper - lower) / (2 * z)


def mean_sd_from_median(n: float, median: float, q1: Optional[float] = None, q3: Optional[float] = None,
                        minimum: Optional[float] = None, maximum: Optional[float] = None) -> dict:
    """Estimate mean (Luo 2018) and SD (Wan 2014) from median with IQR and/or range."""
    n = _pos(n, "n")
    m = _pos(median, "median")
    has_iqr = q1 is not None and q3 is not None
    has_rng = minimum is not None and maximum is not None
    if n < 3:
        raise ConversionError("n must be ≥3")
    xi = norm_ppf((n - 0.375) / (n + 0.25))
    eta = norm_ppf((0.75 * n - 0.125) / (n + 0.25))
    if has_iqr and has_rng:
        a, b, q1f, q3f = _pos(minimum, "min"), _pos(maximum, "max"), _pos(q1, "q1"), _pos(q3, "q3")
        w1 = 2.2 / (2.2 + n ** 0.75)
        w2 = 0.7 - 0.72 / n ** 0.55
        mean = w1 * (a + b) / 2 + w2 * (q1f + q3f) / 2 + (1 - w1 - w2) * m
        sd = (b - a) / (4 * xi) + (q3f - q1f) / (4 * eta)
        scenario = "S2: min, Q1, median, Q3, max"
    elif has_iqr:
        q1f, q3f = _pos(q1, "q1"), _pos(q3, "q3")
        mean = (0.7 + 0.39 / n) * (q1f + q3f) / 2 + (0.3 - 0.39 / n) * m
        sd = (q3f - q1f) / (2 * eta)
        scenario = "S3: Q1, median, Q3"
    elif has_rng:
        a, b = _pos(minimum, "min"), _pos(maximum, "max")
        w = 4 / (4 + n ** 0.75)
        mean = w * (a + b) / 2 + (1 - w) * m
        sd = (b - a) / (2 * xi)
        scenario = "S1: min, median, max"
    else:
        raise ConversionError("Give Q1 and Q3, or minimum and maximum (or both)")
    if sd < 0:
        raise ConversionError("Quartiles or range are out of order")
    return {"mean": mean, "sd": sd, "scenario": scenario, "methods": "Mean: Luo et al. 2018; SD: Wan et al. 2014"}


def combine_groups(groups: Sequence[dict]) -> dict:
    """Combine arms into one (Cochrane Handbook table 6.5.a). groups: [{n, mean, sd}]."""
    if len(groups) < 2:
        raise ConversionError("Need at least two groups to combine")
    n, mean, sd = _pos(groups[0]["n"], "n"), _pos(groups[0]["mean"], "mean"), _pos(groups[0]["sd"], "sd")
    for g in groups[1:]:
        n2, m2, s2 = _pos(g["n"], "n"), _pos(g["mean"], "mean"), _pos(g["sd"], "sd")
        tot = n + n2
        new_mean = (n * mean + n2 * m2) / tot
        var = ((n - 1) * sd ** 2 + (n2 - 1) * s2 ** 2 + n * n2 / tot * (mean - m2) ** 2) / (tot - 1)
        n, mean, sd = tot, new_mean, math.sqrt(var)
    return {"n": n, "mean": mean, "sd": sd}


def design_effect(mean_cluster_size: float, icc: float) -> float:
    m, rho = _pos(mean_cluster_size, "cluster size"), _pos(icc, "ICC")
    if m < 1 or not 0 <= rho <= 1:
        raise ConversionError("Cluster size must be ≥1 and ICC between 0 and 1")
    return 1 + (m - 1) * rho


# --------------------------------------------------------------------------
# Effect sizes (escalc equivalents)
# --------------------------------------------------------------------------

MEASURES = {
    "MD": {"label": "Mean difference", "kind": "continuous", "ratio": False},
    "SMD": {"label": "Standardised mean difference (Hedges' g)", "kind": "continuous", "ratio": False},
    "MD_PAIRED": {"label": "Mean difference, paired / split-mouth", "kind": "continuous", "ratio": False},
    "RR": {"label": "Risk ratio", "kind": "binary", "ratio": True},
    "OR": {"label": "Odds ratio", "kind": "binary", "ratio": True},
    "RD": {"label": "Risk difference", "kind": "binary", "ratio": False},
    "PLO": {"label": "Proportion (logit)", "kind": "proportion", "ratio": False},
    "PFT": {"label": "Proportion (Freeman–Tukey double arcsine)", "kind": "proportion", "ratio": False},
    "PR": {"label": "Proportion (raw)", "kind": "proportion", "ratio": False},
    "IRLN": {"label": "Incidence rate (log), e.g. failures per 100 implant-years", "kind": "rate", "ratio": True},
    "MN": {"label": "Single mean (e.g. MBL at 12 months)", "kind": "mean", "ratio": False},
    "GEN": {"label": "Generic effect with its SE", "kind": "generic", "ratio": False},
    "GEN_RATIO": {"label": "Generic ratio (HR, RR, OR) with its CI", "kind": "generic", "ratio": True},
}


class EffectError(ValueError):
    pass


def _f(v, name):
    try:
        f = float(v)
    except (TypeError, ValueError):
        raise EffectError(f"{name} is missing or not a number")
    if not math.isfinite(f):
        raise EffectError(f"{name} is not finite")
    return f


def effect_size(measure: str, d: dict, cc: float = 0.5, de: float = 1.0) -> dict:
    """Return {'yi','vi', 'ni', 'note'} for one study. `de` = design effect applied to the variance
    (continuous) or to the counts (binary/proportion), used for implant-in-patient clustering."""
    note = ""
    if measure in ("MD", "SMD"):
        m1, s1, n1 = _f(d.get("m1"), "Mean (intervention)"), _f(d.get("sd1"), "SD (intervention)"), _f(d.get("n1"), "n (intervention)")
        m2, s2, n2 = _f(d.get("m2"), "Mean (comparator)"), _f(d.get("sd2"), "SD (comparator)"), _f(d.get("n2"), "n (comparator)")
        if n1 < 1 or n2 < 1 or s1 < 0 or s2 < 0:
            raise EffectError("n must be ≥1 and SD ≥0")
        if measure == "MD":
            yi = m1 - m2
            vi = s1 ** 2 / n1 + s2 ** 2 / n2
        else:
            if n1 + n2 < 3:
                raise EffectError("SMD needs at least 3 participants")
            sp = math.sqrt(((n1 - 1) * s1 ** 2 + (n2 - 1) * s2 ** 2) / (n1 + n2 - 2))
            if sp == 0:
                raise EffectError("Pooled SD is zero")
            mi = n1 + n2 - 2
            j = math.exp(math.lgamma(mi / 2) - math.log(math.sqrt(mi / 2)) - math.lgamma((mi - 1) / 2))
            yi = j * (m1 - m2) / sp
            vi = 1 / n1 + 1 / n2 + yi ** 2 / (2 * (n1 + n2))
        vi *= de
        return {"yi": yi, "vi": vi, "ni": n1 + n2, "note": note}
    if measure == "MD_PAIRED":
        m1, s1 = _f(d.get("m1"), "Mean (test side)"), _f(d.get("sd1"), "SD (test side)")
        m2, s2 = _f(d.get("m2"), "Mean (control side)"), _f(d.get("sd2"), "SD (control side)")
        n = _f(d.get("n"), "n pairs")
        r = d.get("r")
        if d.get("sd_diff") not in (None, ""):
            sdd = _f(d.get("sd_diff"), "SD of differences")
            vi = sdd ** 2 / n
            note = "SD of within-patient differences reported"
        else:
            r = _f(0.5 if r in (None, "") else r, "Correlation r")
            if not -1 < r < 1:
                raise EffectError("r must be between -1 and 1")
            vi = (s1 ** 2 + s2 ** 2 - 2 * r * s1 * s2) / n
            note = f"Within-patient correlation r = {r:g} (imputed unless reported)"
        return {"yi": m1 - m2, "vi": vi * de, "ni": n, "note": note}
    if measure in ("RR", "OR", "RD"):
        a, n1 = _f(d.get("e1"), "Events (intervention)"), _f(d.get("n1"), "Total (intervention)")
        c, n2 = _f(d.get("e2"), "Events (comparator)"), _f(d.get("n2"), "Total (comparator)")
        if de != 1.0:
            a, n1, c, n2 = a / de, n1 / de, c / de, n2 / de
            note = f"Counts divided by design effect {de:.3g}"
        b, dd = n1 - a, n2 - c
        if min(a, b, c, dd) < 0 or n1 <= 0 or n2 <= 0:
            raise EffectError("Events must be between 0 and the group total")
        if measure == "RD":
            p1, p2 = a / n1, c / n2
            return {"yi": p1 - p2, "vi": p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2, "ni": n1 + n2, "note": note}
        if (a == 0 and c == 0) or (b == 0 and dd == 0):
            raise EffectError("No events (or all events) in both groups: ratio not estimable; study is excluded from this analysis")
        if min(a, b, c, dd) == 0:
            a, b, c, dd = a + cc, b + cc, c + cc, dd + cc
            note = (note + "; " if note else "") + f"continuity correction {cc:g} added"
        if measure == "RR":
            yi = math.log((a / (a + b)) / (c / (c + dd)))
            vi = 1 / a - 1 / (a + b) + 1 / c - 1 / (c + dd)
        else:
            yi = math.log((a * dd) / (b * c))
            vi = 1 / a + 1 / b + 1 / c + 1 / dd
        return {"yi": yi, "vi": vi, "ni": n1 + n2, "note": note}
    if measure in ("PLO", "PFT", "PR"):
        x, n = _f(d.get("events"), "Events"), _f(d.get("n"), "Total")
        if de != 1.0:
            x, n = x / de, n / de
            note = f"Counts divided by design effect {de:.3g}"
        if n <= 0 or x < 0 or x > n:
            raise EffectError("Events must be between 0 and n")
        if measure == "PR":
            p = x / n
            return {"yi": p, "vi": p * (1 - p) / n, "ni": n, "note": note}
        if measure == "PFT":
            yi = 0.5 * (math.asin(math.sqrt(x / (n + 1))) + math.asin(math.sqrt((x + 1) / (n + 1))))
            return {"yi": yi, "vi": 1 / (4 * n + 2), "ni": n, "note": note}
        if x == 0 or x == n:
            x, n = x + cc, n + 2 * cc
            note = (note + "; " if note else "") + f"continuity correction {cc:g} added"
        p = x / n
        return {"yi": math.log(p / (1 - p)), "vi": 1 / (n * p) + 1 / (n * (1 - p)), "ni": n, "note": note}
    if measure == "IRLN":
        x, t = _f(d.get("events"), "Events"), _f(d.get("exposure"), "Exposure (e.g. implant-years)")
        if t <= 0 or x < 0:
            raise EffectError("Exposure must be > 0 and events ≥ 0")
        if x == 0:
            x += cc
            note = f"continuity correction {cc:g} added"
        return {"yi": math.log(x / t), "vi": 1 / x, "ni": t, "note": note}
    if measure == "MN":
        m, s, n = _f(d.get("mean"), "Mean"), _f(d.get("sd"), "SD"), _f(d.get("n"), "n")
        if n < 1 or s < 0:
            raise EffectError("n must be ≥1 and SD ≥0")
        return {"yi": m, "vi": s ** 2 / n * de, "ni": n, "note": note}
    if measure == "GEN":
        yi = _f(d.get("estimate"), "Estimate")
        if d.get("se") not in (None, ""):
            se = _f(d.get("se"), "SE")
        else:
            se = se_from_ci(_f(d.get("lower"), "Lower CI"), _f(d.get("upper"), "Upper CI"))
            note = "SE derived from the 95% CI"
        if se <= 0:
            raise EffectError("SE must be > 0")
        return {"yi": yi, "vi": se ** 2 * de, "ni": d.get("n"), "note": note}
    if measure == "GEN_RATIO":
        est = _f(d.get("estimate"), "Ratio")
        if est <= 0:
            raise EffectError("Ratio must be > 0")
        se = se_from_ci(_f(d.get("lower"), "Lower CI"), _f(d.get("upper"), "Upper CI"), ratio=True)
        return {"yi": math.log(est), "vi": se ** 2 * de, "ni": d.get("n"), "note": "log scale; SE derived from the 95% CI"}
    raise EffectError(f"Unknown effect measure {measure}")


def back_transform(measure: str, y: float, harmonic_n: Optional[float] = None) -> float:
    if measure in ("RR", "OR", "IRLN", "GEN_RATIO"):
        return math.exp(y)
    if measure == "PLO":
        return 1 / (1 + math.exp(-y))
    if measure == "PFT":
        # Miller (1978) inversion using the harmonic mean of n
        n = harmonic_n or 1.0
        s = math.sin(2 * y)
        inner = 1 - (s + (s - 1 / s) / n) ** 2 if s != 0 else 0
        val = 0.5 * (1 - math.copysign(math.sqrt(max(inner, 0.0)), math.cos(2 * y)))
        return min(1.0, max(0.0, val))
    return y


# --------------------------------------------------------------------------
# Pooling
# --------------------------------------------------------------------------

TAU2_METHODS = ("REML", "DL", "PM", "HE", "ML")
CI_METHODS = ("wald", "hksj")


class MAError(ValueError):
    pass


def _fe(y: np.ndarray, v: np.ndarray):
    w = 1 / v
    mu = float(np.sum(w * y) / np.sum(w))
    se = math.sqrt(1 / np.sum(w))
    q = float(np.sum(w * (y - mu) ** 2))
    return mu, se, q, w


def _tau2_dl(y, v):
    k = len(y)
    mu, _, q, w = _fe(y, v)
    c = float(np.sum(w) - np.sum(w ** 2) / np.sum(w))
    return max(0.0, (q - (k - 1)) / c) if c > 0 else 0.0


def _tau2_he(y, v):
    k = len(y)
    ybar = float(np.mean(y))
    return max(0.0, float(np.sum((y - ybar) ** 2)) / (k - 1) - float(np.mean(v)))


def _tau2_pm(y, v):
    k = len(y)

    def gq(t2):
        w = 1 / (v + t2)
        mu = np.sum(w * y) / np.sum(w)
        return float(np.sum(w * (y - mu) ** 2)) - (k - 1)

    if gq(0.0) <= 0:
        return 0.0
    lo, hi = 0.0, max(1.0, float(np.var(y)) * 10 + 1)
    while gq(hi) > 0:
        hi *= 2
        if hi > 1e8:
            break
    for _ in range(200):
        mid = (lo + hi) / 2
        if gq(mid) > 0:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def _tau2_reml(y, v, X=None, ml=False, maxiter=200, tol=1e-10):
    """Fisher scoring as in metafor (step halving); X = design matrix (default intercept only)."""
    k = len(y)
    X = np.ones((k, 1)) if X is None else X
    t2 = max(_tau2_dl(y, v) if X.shape[1] == 1 else 0.01, 0.0)
    for _ in range(maxiter):
        W = np.diag(1 / (v + t2))
        XtWX = X.T @ W @ X
        try:
            inv = np.linalg.inv(XtWX)
        except np.linalg.LinAlgError:
            raise MAError("Model matrix is not of full rank (too few studies per moderator level)")
        P = W - W @ X @ inv @ X.T @ W
        if ml:
            Wv = np.diag(W)
            b = inv @ X.T @ W @ y
            r = y - X @ b
            score = 0.5 * (float(np.sum((Wv * r) ** 2)) - float(np.sum(Wv)))
            info = 0.5 * float(np.sum(Wv ** 2))
        else:
            Py = P @ y
            score = 0.5 * (float(Py @ Py) - float(np.trace(P)))
            info = 0.5 * float(np.trace(P @ P))
        if info <= 0:
            break
        step = score / info
        new = t2 + step
        while new < 0:
            step /= 2
            new = t2 + step
            if abs(step) < tol:
                new = 0.0
                break
        if abs(new - t2) < tol:
            t2 = new
            break
        t2 = new
    return max(0.0, t2)


def tau2_estimate(method: str, y, v) -> float:
    method = method.upper()
    if len(y) < 2:
        return 0.0
    if method == "DL":
        return _tau2_dl(y, v)
    if method == "HE":
        return _tau2_he(y, v)
    if method == "PM":
        return _tau2_pm(y, v)
    if method == "ML":
        return _tau2_reml(y, v, ml=True)
    if method == "REML":
        return _tau2_reml(y, v)
    raise MAError(f"Unknown tau² estimator {method}")


def _gen_q(y, v, t2):
    w = 1 / (v + t2)
    mu = np.sum(w * y) / np.sum(w)
    return float(np.sum(w * (y - mu) ** 2))


def tau2_ci_qprofile(y, v, level: float = 0.95) -> tuple[float, float]:
    """Q-profile CI for tau^2 (Viechtbauer 2007)."""
    k = len(y)
    if k < 2:
        return (0.0, 0.0)
    df = k - 1
    lo_crit = chi2_ppf(1 - (1 - level) / 2, df)   # upper chi2 quantile → lower tau2 bound
    hi_crit = chi2_ppf((1 - level) / 2, df)       # lower chi2 quantile → upper tau2 bound

    def solve(crit):
        if _gen_q(y, v, 0.0) <= crit:
            return 0.0
        lo, hi = 0.0, max(1.0, float(np.var(y)) * 100 + 1)
        while _gen_q(y, v, hi) > crit and hi < 1e9:
            hi *= 2
        for _ in range(200):
            mid = (lo + hi) / 2
            if _gen_q(y, v, mid) > crit:
                lo = mid
            else:
                hi = mid
        return (lo + hi) / 2

    return (solve(lo_crit), solve(hi_crit))


def pool(yi: Sequence[float], vi: Sequence[float], model: str = "random", tau2_method: str = "REML",
         ci_method: str = "wald", pi_method: str = "t", level: float = 0.95, hksj_truncate: bool = False) -> dict:
    """Pool k effects. Returns estimate, SE, CI, z/t, p, heterogeneity, prediction interval and weights."""
    y = np.asarray([float(a) for a in yi])
    v = np.asarray([float(a) for a in vi])
    k = len(y)
    if k == 0:
        raise MAError("No studies to pool")
    if np.any(v <= 0):
        raise MAError("Every study needs a variance > 0")
    alpha = 1 - level
    mu_fe, se_fe, q, w_fe = _fe(y, v)
    df = k - 1
    q_p = chi2_sf(q, df) if df > 0 else float("nan")
    i2_q = max(0.0, (q - df) / q) * 100 if q > 0 and df > 0 else 0.0
    # typical within-study variance (Higgins & Thompson 2002) for tau2-based I2
    s2 = (df * float(np.sum(w_fe))) / (float(np.sum(w_fe)) ** 2 - float(np.sum(w_fe ** 2))) if k > 1 else float(v[0])
    out: dict[str, Any] = {"k": k, "model": model, "level": level, "Q": q, "Q_df": df, "Q_p": q_p}
    if model == "common":
        t2 = 0.0
        mu, se, w = mu_fe, se_fe, w_fe
        out.update({"tau2": 0.0, "tau": 0.0, "tau2_method": None, "I2": i2_q, "H2": (q / df if df > 0 and q > 0 else 1.0)})
    else:
        t2 = tau2_estimate(tau2_method, y, v)
        w = 1 / (v + t2)
        mu = float(np.sum(w * y) / np.sum(w))
        se = math.sqrt(1 / np.sum(w))
        i2 = 100 * t2 / (t2 + s2) if (t2 + s2) > 0 else 0.0
        out.update({"tau2": t2, "tau": math.sqrt(t2), "tau2_method": tau2_method.upper(), "I2": i2, "H2": (t2 + s2) / s2 if s2 > 0 else 1.0,
                    "I2_from_Q": i2_q})
        if k >= 2:
            lo, hi = tau2_ci_qprofile(y, v, level)
            out["tau2_ci"] = [lo, hi]
            out["I2_ci"] = [100 * lo / (lo + s2), 100 * hi / (hi + s2)]
    use_t = ci_method == "hksj" and k >= 2
    if use_t:
        qstar = float(np.sum(w * (y - mu) ** 2)) / df
        if hksj_truncate:
            qstar = max(1.0, qstar)
        se_ci = math.sqrt(qstar / float(np.sum(w)))
        crit = t_ppf(1 - alpha / 2, df)
        stat = mu / se_ci if se_ci > 0 else float("inf")
        p = 2 * (1 - t_cdf(abs(stat), df))
        out["ci_method"] = "HKSJ" + (" (truncated)" if hksj_truncate else "")
        out["stat_name"] = "t"
        out["stat_df"] = df
    else:
        se_ci = se
        crit = norm_ppf(1 - alpha / 2)
        stat = mu / se
        p = 2 * (1 - norm_cdf(abs(stat)))
        out["ci_method"] = "Wald (z)"
        out["stat_name"] = "z"
    out.update({"estimate": mu, "se": se_ci, "se_model": se, "ci": [mu - crit * se_ci, mu + crit * se_ci], "stat": stat, "p": p})
    # prediction interval
    if model != "common":
        if pi_method == "normal" or k < 3:
            if k >= 2:
                zc = norm_ppf(1 - alpha / 2)
                pse = math.sqrt(t2 + se_ci ** 2)
                out["pi"] = [mu - zc * pse, mu + zc * pse]
                out["pi_method"] = "normal"
            out["pi_note"] = "Fewer than 3 studies: a t-based prediction interval cannot be computed." if k < 3 else ""
        else:
            tc = t_ppf(1 - alpha / 2, k - 2)
            pse = math.sqrt(t2 + se_ci ** 2)
            out["pi"] = [mu - tc * pse, mu + tc * pse]
            out["pi_method"] = "t (k−2 df)"
            out["pi_note"] = "With fewer than 5 studies the prediction interval is very imprecise." if k < 5 else ""
    wpct = 100 * w / float(np.sum(w))
    out["weights"] = [float(a) for a in wpct]
    return out


def subgroup_analysis(yi, vi, groups: Sequence[str], **kw) -> dict:
    """Pool within each subgroup (separate tau2 per subgroup, Cochrane default) and test for differences."""
    labels = sorted({g for g in groups if g not in (None, "")})
    res = {}
    for g in labels:
        idx = [i for i, gg in enumerate(groups) if gg == g]
        res[g] = pool([yi[i] for i in idx], [vi[i] for i in idx], **kw)
        res[g]["indices"] = idx
    est = np.array([r["estimate"] for r in res.values()])
    se = np.array([r["se"] for r in res.values()])
    if len(labels) < 2:
        return {"subgroups": res, "Q_between": None, "df": 0, "p": None}
    w = 1 / se ** 2
    mu = float(np.sum(w * est) / np.sum(w))
    qb = float(np.sum(w * (est - mu) ** 2))
    dfb = len(labels) - 1
    return {"subgroups": res, "Q_between": qb, "df": dfb, "p": chi2_sf(qb, dfb)}


def meta_regression(yi, vi, moderators: dict[str, Sequence[Any]], tau2_method: str = "REML", ci_method: str = "wald", level: float = 0.95) -> dict:
    """Mixed-effects meta-regression. moderators: name -> values (numeric, or text → dummy-coded)."""
    y = np.asarray(yi, dtype=float)
    v = np.asarray(vi, dtype=float)
    k = len(y)
    cols, names = [np.ones(k)], ["intercept"]
    for name, vals in moderators.items():
        vals = list(vals)
        numeric = all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in vals)
        if numeric:
            cols.append(np.asarray(vals, dtype=float))
            names.append(name)
        else:
            levels = sorted({str(x) for x in vals})
            for lv in levels[1:]:
                cols.append(np.asarray([1.0 if str(x) == lv else 0.0 for x in vals]))
                names.append(f"{name}: {lv} (vs {levels[0]})")
    X = np.column_stack(cols)
    p_ = X.shape[1]
    if k <= p_:
        raise MAError(f"Meta-regression needs more studies ({k}) than coefficients ({p_})")
    if tau2_method.upper() == "DL":
        # method of moments for meta-regression (DerSimonian–Laird type)
        W = np.diag(1 / v)
        inv = np.linalg.inv(X.T @ W @ X)
        P = W - W @ X @ inv @ X.T @ W
        qe = float(y @ P @ y)
        t2 = max(0.0, (qe - (k - p_)) / float(np.trace(P)))
    else:
        t2 = _tau2_reml(y, v, X=X, ml=tau2_method.upper() == "ML")
    W = np.diag(1 / (v + t2))
    inv = np.linalg.inv(X.T @ W @ X)
    b = inv @ X.T @ W @ y
    vb = inv.copy()
    alpha = 1 - level
    W0 = np.diag(1 / v)
    inv0 = np.linalg.inv(X.T @ W0 @ X)
    P0 = W0 - W0 @ X @ inv0 @ X.T @ W0
    qe = float(y @ P0 @ y)
    if ci_method == "hksj":
        resid = y - X @ b
        s2 = float(resid @ W @ resid) / (k - p_)
        vb = vb * s2
        crit = t_ppf(1 - alpha / 2, k - p_)
        dist = ("t", k - p_)
    else:
        crit = norm_ppf(1 - alpha / 2)
        dist = ("z", None)
    coefs = []
    for i, nm in enumerate(names):
        se = math.sqrt(vb[i, i])
        stat = b[i] / se if se > 0 else float("inf")
        p = 2 * (1 - (t_cdf(abs(stat), dist[1]) if dist[0] == "t" else norm_cdf(abs(stat))))
        coefs.append({"name": nm, "estimate": float(b[i]), "se": se, "ci": [float(b[i] - crit * se), float(b[i] + crit * se)], "stat": stat, "p": p})
    # omnibus test of moderators
    bm = b[1:]
    vm = vb[1:, 1:]
    qm = float(bm @ np.linalg.inv(vm) @ bm) if len(bm) else 0.0
    if dist[0] == "t":
        fstat = qm / len(bm)
        qm_p = 1 - _f_cdf(fstat, len(bm), k - p_)
    else:
        qm_p = chi2_sf(qm, len(bm))
    t2_null = tau2_estimate(tau2_method if tau2_method.upper() != "ML" else "ML", y, v)
    r2 = max(0.0, (t2_null - t2) / t2_null) * 100 if t2_null > 0 else 0.0
    return {"k": k, "tau2": t2, "coefficients": coefs, "QM": qm, "QM_df": len(bm), "QM_p": qm_p, "QE": qe, "QE_df": k - p_,
            "QE_p": chi2_sf(qe, k - p_), "R2": r2, "test": dist[0]}


def _f_cdf(x, d1, d2):
    if x <= 0:
        return 0.0
    return betainc(d1 / 2, d2 / 2, d1 * x / (d1 * x + d2))


def leave_one_out(yi, vi, labels: Sequence[str], **kw) -> list[dict]:
    out = []
    for i in range(len(yi)):
        ys = [y for j, y in enumerate(yi) if j != i]
        vs = [v for j, v in enumerate(vi) if j != i]
        if not ys:
            continue
        r = pool(ys, vs, **kw)
        out.append({"omitted": labels[i], "estimate": r["estimate"], "ci": r["ci"], "p": r["p"], "I2": r["I2"], "tau2": r["tau2"]})
    return out


def cumulative(yi, vi, labels: Sequence[str], order: Sequence[Any], **kw) -> list[dict]:
    idx = sorted(range(len(yi)), key=lambda i: (order[i] is None, order[i]))
    out = []
    for n in range(1, len(idx) + 1):
        sel = idx[:n]
        r = pool([yi[i] for i in sel], [vi[i] for i in sel], **kw)
        out.append({"added": labels[idx[n - 1]], "k": n, "estimate": r["estimate"], "ci": r["ci"], "I2": r["I2"]})
    return out


def egger_test(yi, vi) -> dict:
    """Egger's regression test (classical: standard normal deviate on precision)."""
    y = np.asarray(yi, dtype=float)
    se = np.sqrt(np.asarray(vi, dtype=float))
    k = len(y)
    if k < 3:
        return {"available": False, "note": "Needs at least 3 studies"}
    zs = y / se
    prec = 1 / se
    X = np.column_stack([np.ones(k), prec])
    beta, *_ = np.linalg.lstsq(X, zs, rcond=None)
    resid = zs - X @ beta
    s2 = float(resid @ resid) / (k - 2)
    cov = s2 * np.linalg.inv(X.T @ X)
    se_int = math.sqrt(cov[0, 0])
    t = beta[0] / se_int if se_int > 0 else float("inf")
    p = 2 * (1 - t_cdf(abs(t), k - 2))
    note = "Fewer than 10 studies: the test has low power and Cochrane advises against relying on it." if k < 10 else ""
    return {"available": True, "intercept": float(beta[0]), "se": se_int, "t": float(t), "df": k - 2, "p": p, "note": note}


def harmonic_mean(ns: Sequence[float]) -> Optional[float]:
    vals = [float(n) for n in ns if n]
    if not vals:
        return None
    return len(vals) / sum(1 / n for n in vals)
