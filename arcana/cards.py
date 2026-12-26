"""Catalog bài Arcana Duel và kiểm tra bộ bài (20–40 lá, tối đa 3 bản/lá)."""

import json
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List, Tuple

CATALOG_PATH = Path(__file__).resolve().parent / "data" / "cards_catalog.json"

MIN_DECK_SIZE = 20
MAX_DECK_SIZE = 40
MAX_COPIES_PER_CARD = 3

_cache: List[Dict[str, Any]] = []
_by_id: Dict[int, Dict[str, Any]] = {}


def load_catalog() -> List[Dict[str, Any]]:
    global _cache, _by_id
    if not _cache:
        if CATALOG_PATH.exists():
            _cache = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
        else:
            _cache = []
        _by_id = {int(c["id"]): c for c in _cache}
    return _cache


def get_card(card_id: int) -> Dict[str, Any]:
    load_catalog()
    card = _by_id.get(int(card_id))
    if not card:
        raise KeyError(f"Card {card_id} not found")
    return card


def card_exists(card_id: int) -> bool:
    load_catalog()
    return int(card_id) in _by_id


def validate_deck(card_ids: List[int]) -> Tuple[bool, str, List[int]]:
    load_catalog()
    if not isinstance(card_ids, list):
        return False, "Danh sách lá bài không hợp lệ.", []
    cleaned: List[int] = []
    for raw in card_ids:
        try:
            cid = int(raw)
        except (TypeError, ValueError):
            return False, "Mã lá bài không hợp lệ.", []
        if cid not in _by_id:
            return False, f"Lá bài ID {cid} không tồn tại trong kho bài.", []
        cleaned.append(cid)

    if len(cleaned) < MIN_DECK_SIZE or len(cleaned) > MAX_DECK_SIZE:
        return (
            False,
            f"Bộ bài phải có từ {MIN_DECK_SIZE} đến {MAX_DECK_SIZE} lá (hiện có {len(cleaned)} lá).",
            [],
        )
    counts = Counter(cleaned)
    for cid, cnt in counts.items():
        if cnt > MAX_COPIES_PER_CARD:
            name = _by_id[cid]["name"]
            return False, f"'{name}' chỉ được phép tối đa {MAX_COPIES_PER_CARD} bản.", []
    return True, "OK", cleaned


def build_starter_deck() -> List[int]:
    """Tạo bộ bài khởi đầu 24 lá cân bằng giữa Quái, Phép và Bẫy."""
    catalog = load_catalog()
    monsters_low = [c["id"] for c in catalog if c["kind"] == "monster" and c["level"] <= 4]
    monsters_high = [c["id"] for c in catalog if c["kind"] == "monster" and c["level"] >= 5]
    spells = [c["id"] for c in catalog if c["kind"] == "spell"]
    traps = [c["id"] for c in catalog if c["kind"] == "trap"]

    deck: List[int] = []
    # 11 quái cấp thấp
    for cid in monsters_low[:11]:
        deck.append(cid)
    # 4 quái cấp cao
    for cid in monsters_high[:4]:
        deck.append(cid)
    # 5 phép
    for cid in spells[:5]:
        deck.append(cid)
    # 4 bẫy
    for cid in traps[:4]:
        deck.append(cid)

    # Đảm bảo đủ tối thiểu 20 lá nếu catalog nhỏ
    idx = 0
    while len(deck) < MIN_DECK_SIZE and catalog:
        cid = catalog[idx % len(catalog)]["id"]
        if deck.count(cid) < MAX_COPIES_PER_CARD:
            deck.append(cid)
        idx += 1
        if idx > 200:
            break
    return deck[:MAX_DECK_SIZE]


def build_ai_deck() -> List[int]:
    """Bộ bài đối thủ AI (24 lá) đa dạng khác với starter."""
    catalog = load_catalog()
    monsters_low = [c["id"] for c in catalog if c["kind"] == "monster" and c["level"] <= 4]
    monsters_high = [c["id"] for c in catalog if c["kind"] == "monster" and c["level"] >= 5]
    spells = [c["id"] for c in catalog if c["kind"] == "spell"]
    traps = [c["id"] for c in catalog if c["kind"] == "trap"]

    deck: List[int] = []
    for cid in reversed(monsters_low[-11:]):
        deck.append(cid)
    for cid in reversed(monsters_high[-4:]):
        deck.append(cid)
    for cid in reversed(spells[-5:]):
        deck.append(cid)
    for cid in reversed(traps[-4:]):
        deck.append(cid)
    return deck[:MAX_DECK_SIZE]
