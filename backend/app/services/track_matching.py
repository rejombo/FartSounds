import hashlib
import re
import unicodedata
from typing import Iterable, Optional

BAD_VERSION_KEYWORDS = (
    "cover",
    "karaoke",
    "instrumental",
    "remix",
    "sped up",
    "slowed",
    "nightcore",
    "8d",
    "bass boosted",
    "tribute",
    "acoustic version",
    "live at",
    "parody",
    "reverb",
    "loop",
    "ringtone",
)

FEATURE_PATTERN = re.compile(
    r"\s*[\(\[](?:feat\.?|ft\.?|featuring)\s+[^\)\]]+[\)\]]",
    re.IGNORECASE,
)
BRACKET_NOISE = re.compile(
    r"\s*[\(\[](?:official\s+(?:video|audio|music\s+video|lyric\s+video)|lyrics?|hq|hd|remastered(?:\s+\d{4})?)[\)\]]",
    re.IGNORECASE,
)


def normalize_text(value: str) -> str:
    if not value:
        return ""
    text = unicodedata.normalize("NFKC", value).lower().strip()
    text = FEATURE_PATTERN.sub("", text)
    text = BRACKET_NOISE.sub("", text)
    text = re.sub(r"[^\w\s]", " ", text, flags=re.UNICODE)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def compute_track_hash(artist: str, title: str, duration_sec: int = 0) -> str:
    """Canonical fingerprint: normalized_artist + normalized_title + duration_bucket (5s)."""
    norm_artist = normalize_text(artist)
    norm_title = normalize_text(title)
    bucket = int(round(duration_sec / 5.0)) * 5 if duration_sec > 0 else 0
    raw = f"{norm_artist}|{norm_title}|{bucket}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]


def is_clean_version_match(
    query_or_title: str,
    candidate_title: str,
    expected_duration: int = 0,
    candidate_duration: int = 0,
    tolerance_sec: int = 7,
) -> bool:
    """Exclude accidental covers, instrumentals, remixes, sped-up edits, etc.,
    unless explicitly requested in the query/title, and check duration tolerance.
    """
    q_low = (query_or_title or "").lower()
    c_low = (candidate_title or "").lower()

    for kw in BAD_VERSION_KEYWORDS:
        if kw in c_low and kw not in q_low:
            return False

    if expected_duration > 0 and candidate_duration > 0:
        if abs(expected_duration - candidate_duration) > tolerance_sec:
            return False

    return True


def score_candidate(
    artist: str,
    title: str,
    expected_duration: int,
    candidate_title: str,
    candidate_duration: int,
    candidate_uploader: str = "",
) -> float:
    norm_artist = normalize_text(artist)
    norm_title = normalize_text(title)
    cand_norm = normalize_text(candidate_title)
    uploader_norm = normalize_text(candidate_uploader)

    score = 0.0
    if norm_title and norm_title in cand_norm:
        score += 45.0
    if norm_artist and (norm_artist in cand_norm or norm_artist in uploader_norm):
        score += 35.0

    # Penalize unwanted alternate versions
    base_low = f"{artist} {title}".lower()
    cand_low = candidate_title.lower()
    for kw in BAD_VERSION_KEYWORDS:
        if kw in cand_low and kw not in base_low:
            score -= 60.0

    if "official audio" in cand_low or "topic" in uploader_norm:
        score += 15.0
    elif "lyrics" in cand_low:
        score += 5.0
    elif "music video" in cand_low or "official video" in cand_low:
        score -= 5.0

    if expected_duration > 0 and candidate_duration > 0:
        diff = abs(expected_duration - candidate_duration)
        if diff <= 2:
            score += 30.0
        elif diff <= 5:
            score += 20.0
        elif diff <= 7:
            score += 10.0
        else:
            score -= min(50.0, diff * 2.0)

    return score


def dedupe_search_items(items: Iterable[dict]) -> list[dict]:
    seen_keys: set[tuple[str, str]] = set()
    result: list[dict] = []
    for item in items:
        key = (normalize_text(item.get("artist", "")), normalize_text(item.get("title", "")))
        if not key[0] and not key[1]:
            continue
        if key in seen_keys:
            continue
        seen_keys.add(key)
        result.append(item)
    return result
