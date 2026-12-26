"""Engine đấu bài đối kháng kiểu Yu-Gi-Oh! (1v1 theo lượt, anti-cheat state view).

Hỗ trợ:
- LP = 8000, Deck 20–40 lá, Hand khởi đầu 5 lá, 5 ô Quái + 5 ô Phép/Bẫy, Mộ bài.
- Phase: main -> battle -> end (tự rút bài đầu lượt, trừ lượt 1 người đi trước).
- Triệu hồi thường (1/lượt), hiến tế (lv 5-6: 1, lv 7+: 2), đổi tư thế ATK/DEF.
- Phép kích hoạt trực tiếp hoặc từ ô úp (Pot of Greed, Raigeki, Dark Hole, Monster Reborn,
  MST, Axe of Despair, Fissure, Dian Keto, Ookazi, Swords of Revealing Light).
- Bẫy tự kích hoạt khi đối thủ tấn công (Mirror Force, Magic Cylinder, Sakuretsu Armor,
  Trap Hole, Draining Shield, Ring of Destruction).
- AI Duelist để đấu tập ngay lập tức.
"""

import random
import time
from typing import Any, Dict, List, Optional

from arcana.cards import get_card

STARTING_LP = 8000
STARTING_HAND = 5
MAX_ZONES = 5
MAX_HAND = 8
TURN_SECONDS = 90

EMOTES = {
    "duel": "⚔ It's time to duel!",
    "nice": "👏 Đánh hay đấy!",
    "wow": "😱 Pha này cháy quá!",
    "trap": "🪤 Bạn vừa bước vào bẫy của tôi!",
    "gg": "🤝 GG WP!",
    "hurry": "⏱ Nhanh tay lên bạn ơi!",
}


def _make_card_instance(card_id: int, uid_seq: int) -> Dict[str, Any]:
    meta = get_card(card_id)
    return {
        "uid": f"c{uid_seq}",
        "id": meta["id"],
        "name": meta["name"],
        "kind": meta["kind"],
        "type": meta["type"],
        "race": meta["race"],
        "attribute": meta["attribute"],
        "level": meta["level"],
        "base_atk": meta["atk"],
        "base_def": meta["def"],
        "atk": meta["atk"],
        "def": meta["def"],
        "effect": meta["effect"],
        "desc": meta["desc"],
        "image": meta["image"],
    }


def _build_player_state(name: str, user_id: Optional[int], deck_ids: List[int], start_uid: int) -> tuple:
    seq = start_uid
    deck = []
    for cid in deck_ids:
        seq += 1
        deck.append(_make_card_instance(cid, seq))
    random.shuffle(deck)
    hand = [deck.pop() for _ in range(min(STARTING_HAND, len(deck)))]
    state = {
        "user_id": user_id,
        "name": name,
        "lp": STARTING_LP,
        "deck": deck,
        "hand": hand,
        "monsters": [None] * MAX_ZONES,  # {"card", "pos": "atk"|"def", "attacked": bool, "summoned_turn": int, "changed_turn": int}
        "st": [None] * MAX_ZONES,        # {"card", "set_turn": int}
        "grave": [],
        "normal_summon_used": False,
        "freeze_attacks_turns": 0,
        "fate": 0,
        "fate_used": False,
        "rps_cd": 0,
    }
    return state, seq


def new_duel_state(
    p0_name: str,
    p0_id: Optional[int],
    p0_deck: List[int],
    p1_name: str,
    p1_id: Optional[int],
    p1_deck: List[int],
) -> Dict[str, Any]:
    p0, seq = _build_player_state(p0_name, p0_id, p0_deck, 0)
    p1, seq = _build_player_state(p1_name, p1_id, p1_deck, seq)
    first = random.choice([0, 1]) if (p0_id is not None and p1_id is not None) else 0
    return {
        "turn": 1,
        "active": first,
        "phase": "main",
        "turn_started_at": time.time(),
        "winner": None,  # 0 | 1 | "draw" | None
        "win_reason": "",
        "players": [p0, p1],
        "log": [
            {
                "t": int(time.time()),
                "text": f"Trận đấu bắt đầu! {p0_name if first == 0 else p1_name} đi trước.",
                "kind": "system",
            }
        ],
    }


def check_turn_timeout(state: Dict[str, Any]) -> bool:
    """Nếu lượt hiện tại vượt quá TURN_SECONDS thì tự động chuyển lượt."""
    if state.get("winner") is not None:
        return False
    started = float(state.get("turn_started_at") or time.time())
    if time.time() - started < TURN_SECONDS:
        return False
    active = state["active"]
    name = state["players"][active]["name"]
    _log(state, f"⏱ Hết {TURN_SECONDS}s! Tự động kết thúc lượt của {name}.", "phase")
    apply_action(state, active, "end_turn")
    return True


def push_emote(state: Dict[str, Any], sender_name: str, emote_id: str) -> str:
    text = EMOTES.get(emote_id)
    if not text:
        raise ValueError("Emote không hợp lệ.")
    _log(state, f"{sender_name}: {text}", "emote")
    return text


def _log(state: Dict[str, Any], text: str, kind: str = "action") -> None:
    state["log"].append({"t": int(time.time()), "text": text, "kind": kind})
    if len(state["log"]) > 40:
        state["log"] = state["log"][-40:]


EXODIA_NAMES = {
    "Exodia Đầu",
    "Tay Phải Exodia",
    "Tay Trái Exodia",
    "Chân Phải Exodia",
    "Chân Trái Exodia",
}


def _exodia_count(pl: Dict[str, Any]) -> int:
    owned = set()
    for c in pl["hand"]:
        if c.get("name") in EXODIA_NAMES:
            owned.add(c["name"])
    for m in pl["monsters"]:
        if m is not None and m["card"].get("name") in EXODIA_NAMES:
            owned.add(m["card"]["name"])
    return len(owned)


def _has_tribute(pl: Dict[str, Any], name: str) -> bool:
    return any(c.get("name") == name for c in pl["hand"]) or any(
        m is not None and m["card"].get("name") == name for m in pl["monsters"]
    )


def _consume_tribute(pl: Dict[str, Any], name: str) -> bool:
    for i, m in enumerate(pl["monsters"]):
        if m is not None and m["card"].get("name") == name:
            _send_monster_to_grave(pl, i)
            return True
    for i, c in enumerate(pl["hand"]):
        if c.get("name") == name:
            pl["grave"].append(pl["hand"].pop(i))
            return True
    return False


def _bump_fate(pl: Dict[str, Any], dmg: int) -> None:
    if dmg <= 0 or pl.get("fate_used"):
        return
    pl["fate"] = min(100, int(pl.get("fate", 0)) + max(8, dmg // 25))


def _check_winner(state: Dict[str, Any]) -> None:
    if state["winner"] is not None:
        return
    # Exodia 5 mảnh: thắng ngay lập tức
    for idx in (0, 1):
        if _exodia_count(state["players"][idx]) >= 5:
            state["winner"] = idx
            state["win_reason"] = f"{state['players'][idx]['name']} gom đủ 5 mảnh EXODIA!"
            _log(state, f"EXODIA TOÀN PHONG ẤN! {state['players'][idx]['name']} chiến thắng ngay lập tức!", "result")
            return
    lp0 = state["players"][0]["lp"]
    lp1 = state["players"][1]["lp"]
    if lp0 <= 0 and lp1 <= 0:
        state["winner"] = "draw"
        state["win_reason"] = "Cả hai đều hết điểm gốc (LP)."
        _log(state, "Hòa trận! Cả hai đều về 0 LP.", "result")
    elif lp0 <= 0:
        state["winner"] = 1
        state["win_reason"] = f"{state['players'][0]['name']} hết điểm gốc (LP)."
        _log(state, f"{state['players'][1]['name']} chiến thắng!", "result")
    elif lp1 <= 0:
        state["winner"] = 0
        state["win_reason"] = f"{state['players'][1]['name']} hết điểm gốc (LP)."
        _log(state, f"{state['players'][0]['name']} chiến thắng!", "result")


def _draw_card(state: Dict[str, Any], player_idx: int, count: int = 1) -> int:
    pl = state["players"][player_idx]
    drawn = 0
    for _ in range(count):
        if not pl["deck"]:
            opp = 1 - player_idx
            state["winner"] = opp
            state["win_reason"] = f"{pl['name']} hết bài để rút (Deck Out)."
            _log(state, f"{pl['name']} hết bài! {state['players'][opp]['name']} chiến thắng!", "result")
            return drawn
        pl["hand"].append(pl["deck"].pop())
        drawn += 1
    return drawn


def _first_empty_slot(zones: List[Optional[Dict[str, Any]]]) -> Optional[int]:
    for i, z in enumerate(zones):
        if z is None:
            return i
    return None


def _tributes_needed(level: int) -> int:
    if level >= 7:
        return 2
    if level >= 5:
        return 1
    return 0


def _monster_count(pl: Dict[str, Any]) -> int:
    return sum(1 for m in pl["monsters"] if m is not None)


def _strongest_zone(pl: Dict[str, Any]) -> Optional[int]:
    best = None
    best_atk = -1
    for i, m in enumerate(pl["monsters"]):
        if m is not None and m["card"]["atk"] > best_atk:
            best_atk = m["card"]["atk"]
            best = i
    return best


def _weakest_zone(pl: Dict[str, Any]) -> Optional[int]:
    best = None
    best_atk = 10**9
    for i, m in enumerate(pl["monsters"]):
        if m is not None and m["card"]["atk"] < best_atk:
            best_atk = m["card"]["atk"]
            best = i
    return best


def _send_monster_to_grave(pl: Dict[str, Any], zone_idx: int) -> Optional[Dict[str, Any]]:
    slot = pl["monsters"][zone_idx]
    if slot is None:
        return None
    card = slot["card"]
    # Reset buff ATK khi vào Mộ
    card["atk"] = card["base_atk"]
    card["def"] = card["base_def"]
    pl["grave"].append(card)
    pl["monsters"][zone_idx] = None
    return card


def _apply_spell_effect(state: Dict[str, Any], pidx: int, card: Dict[str, Any]) -> tuple:
    """Thực thi hiệu ứng Spell. Trả về (ok, message)."""
    pl = state["players"][pidx]
    opp = state["players"][1 - pidx]
    eff = card.get("effect")

    if eff == "draw_2":
        n = _draw_card(state, pidx, 2)
        _log(state, f"{pl['name']} kích hoạt {card['name']}: rút {n} lá bài!", "spell")
        return True, f"Rút {n} lá bài."

    if eff == "destroy_all_opp_monsters":
        count = 0
        for i in range(MAX_ZONES):
            if opp["monsters"][i] is not None:
                _send_monster_to_grave(opp, i)
                count += 1
        _log(state, f"{pl['name']} kích hoạt {card['name']}: phá hủy {count} quái đối thủ!", "spell")
        return True, f"Đã phá hủy {count} quái đối thủ."

    if eff == "destroy_all_monsters":
        count = 0
        for p in (pl, opp):
            for i in range(MAX_ZONES):
                if p["monsters"][i] is not None:
                    _send_monster_to_grave(p, i)
                    count += 1
        _log(state, f"{pl['name']} kích hoạt {card['name']}: quét sạch {count} quái trên cả 2 sân!", "spell")
        return True, f"Đã phá hủy {count} quái."

    if eff == "revive_monster":
        slot = _first_empty_slot(pl["monsters"])
        if slot is None:
            return False, "Sân quái đã đầy."
        monsters_in_grave = [c for c in pl["grave"] if c["kind"] == "monster"]
        if not monsters_in_grave:
            return False, "Mộ bài không có quái thú để hồi sinh."
        target_id = (card.get("_target_grave_id"))
        best = next((c for c in monsters_in_grave if c["id"] == target_id), None) if target_id else None
        if best is None:
            best = max(monsters_in_grave, key=lambda c: c["base_atk"])
        pl["grave"].remove(best)
        best["atk"] = best["base_atk"]
        best["def"] = best["base_def"]
        pl["monsters"][slot] = {
            "card": best,
            "pos": "atk",
            "attacked": False,
            "summoned_turn": state["turn"],
            "changed_turn": state["turn"],
        }
        _log(state, f"{pl['name']} kích hoạt {card['name']}: hồi sinh {best['name']}!", "spell")
        return True, f"Đã hồi sinh {best['name']}."

    if eff == "destroy_opp_st":
        req_z = card.get("_target_zone")
        if isinstance(req_z, int) and 0 <= req_z < MAX_ZONES and opp["st"][req_z] is not None:
            idx = req_z
        else:
            idx = next((i for i, z in enumerate(opp["st"]) if z is not None), None)
        if idx is None:
            return False, "Đối thủ không có lá Phép/Bẫy nào đang úp."
        destroyed = opp["st"][idx]["card"]
        opp["st"][idx] = None
        opp["grave"].append(destroyed)
        _log(state, f"{pl['name']} kích hoạt {card['name']}: phá hủy 1 lá Phép/Bẫy của đối thủ!", "spell")
        return True, "Đã phá hủy lá Phép/Bẫy đối thủ."

    if eff == "buff_1000":
        req_z = card.get("_target_zone")
        if isinstance(req_z, int) and 0 <= req_z < MAX_ZONES and pl["monsters"][req_z] is not None:
            idx = req_z
        else:
            idx = _strongest_zone(pl)
        if idx is None:
            return False, "Bạn cần có ít nhất 1 quái thú trên sân."
        pl["monsters"][idx]["card"]["atk"] += 1000
        name = pl["monsters"][idx]["card"]["name"]
        _log(state, f"{pl['name']} kích hoạt {card['name']}: {name} +1000 ATK!", "spell")
        return True, f"{name} +1000 ATK."

    if eff == "destroy_weakest_opp":
        req_z = card.get("_target_zone")
        if isinstance(req_z, int) and 0 <= req_z < MAX_ZONES and opp["monsters"][req_z] is not None:
            idx = req_z
        else:
            idx = _weakest_zone(opp)
        if idx is None:
            return False, "Đối thủ không có quái thú để phá hủy."
        destroyed = _send_monster_to_grave(opp, idx)
        _log(state, f"{pl['name']} kích hoạt {card['name']}: phá hủy {destroyed['name']}!", "spell")
        return True, f"Đã phá hủy {destroyed['name']}."

    if eff == "heal_1000":
        pl["lp"] += 1000
        _log(state, f"{pl['name']} kích hoạt {card['name']}: hồi +1000 LP!", "spell")
        return True, "Hồi +1000 LP."

    if eff == "burn_800":
        opp["lp"] = max(0, opp["lp"] - 800)
        _log(state, f"{pl['name']} kích hoạt {card['name']}: gây 800 sát thương lên {opp['name']}!", "spell")
        _check_winner(state)
        return True, "Gây 800 sát thương."

    if eff == "heal_1500_freeze":
        pl["lp"] += 1500
        opp["freeze_attacks_turns"] = max(opp["freeze_attacks_turns"], 1)
        _log(state, f"{pl['name']} kích hoạt {card['name']}: hồi 1500 LP & khóa đòn đánh 1 lượt!", "spell")
        return True, "Hồi 1500 LP & khóa tấn công."

    return False, "Lá phép chưa có hiệu ứng."


def _trigger_opponent_trap(state: Dict[str, Any], attacker_idx: int, att_zone: int) -> bool:
    """Kích hoạt bẫy đang úp của bên phòng thủ khi bị tấn công.

    Trả về True nếu đòn tấn công bị chặn/hủy hoàn toàn.
    """
    defender_idx = 1 - attacker_idx
    atk_pl = state["players"][attacker_idx]
    def_pl = state["players"][defender_idx]
    att_slot = atk_pl["monsters"][att_zone]
    if att_slot is None:
        return True

    trap_zone = None
    for i, z in enumerate(def_pl["st"]):
        if z is not None and z["card"]["kind"] == "trap" and z["set_turn"] < state["turn"]:
            trap_zone = i
            break
    if trap_zone is None:
        return False

    trap_card = def_pl["st"][trap_zone]["card"]
    def_pl["st"][trap_zone] = None
    def_pl["grave"].append(trap_card)
    eff = trap_card.get("effect")
    atk_name = att_slot["card"]["name"]
    atk_val = att_slot["card"]["atk"]

    if eff == "mirror_force":
        removed = 0
        for i in range(MAX_ZONES):
            m = atk_pl["monsters"][i]
            if m is not None and m["pos"] == "atk":
                _send_monster_to_grave(atk_pl, i)
                removed += 1
        _log(state, f"Bẫy {trap_card['name']} của {def_pl['name']} kích hoạt! Phá hủy {removed} quái tấn công!", "trap")
        return True

    if eff == "magic_cylinder":
        atk_pl["lp"] = max(0, atk_pl["lp"] - atk_val)
        att_slot["attacked"] = True
        _log(state, f"Bẫy {trap_card['name']} kích hoạt! Phản {atk_val} sát thương vào {atk_pl['name']}!", "trap")
        _check_winner(state)
        return True

    if eff == "sakuretsu":
        _send_monster_to_grave(atk_pl, att_zone)
        _log(state, f"Bẫy {trap_card['name']} kích hoạt! Phá hủy {atk_name}!", "trap")
        return True

    if eff == "trap_hole":
        target = _strongest_zone(atk_pl)
        if target is not None:
            destroyed = _send_monster_to_grave(atk_pl, target)
            _log(state, f"Bẫy {trap_card['name']} kích hoạt! Tiêu diệt {destroyed['name']}!", "trap")
        return True

    if eff == "draining_shield":
        def_pl["lp"] += atk_val
        att_slot["attacked"] = True
        _log(state, f"Bẫy {trap_card['name']} kích hoạt! Hồi +{atk_val} LP cho {def_pl['name']}!", "trap")
        return True

    if eff == "ring_destroy":
        _send_monster_to_grave(atk_pl, att_zone)
        atk_pl["lp"] = max(0, atk_pl["lp"] - 1000)
        def_pl["lp"] = max(0, def_pl["lp"] - 1000)
        _log(state, f"Bẫy {trap_card['name']} kích hoạt! Phá {atk_name}, cả hai mất 1000 LP!", "trap")
        _check_winner(state)
        return True

    return False


def apply_action(state: Dict[str, Any], player_idx: int, action: str, payload: Optional[Dict[str, Any]] = None) -> tuple:
    """Áp dụng 1 hành động của người chơi. Trả về (ok, message)."""
    payload = payload or {}
    if action == "surrender":
        if state["winner"] is not None:
            return False, "Trận đấu đã kết thúc."
        opp = 1 - player_idx
        state["winner"] = opp
        state["win_reason"] = f"{state['players'][player_idx]['name']} đầu hàng."
        _log(state, f"{state['players'][player_idx]['name']} đã đầu hàng!", "result")
        return True, "Bạn đã đầu hàng."

    if state["winner"] is not None:
        return False, "Trận đấu đã kết thúc."
    if state["active"] != player_idx:
        return False, "Chưa đến lượt của bạn."

    pl = state["players"][player_idx]
    opp = state["players"][1 - player_idx]

    if action == "summon":
        if state["phase"] != "main":
            return False, "Chỉ có thể triệu hồi ở Main Phase."
        if pl["normal_summon_used"]:
            return False, "Bạn đã triệu hồi thường trong lượt này rồi."
        hand_idx = payload.get("hand_index")
        if not isinstance(hand_idx, int) or hand_idx < 0 or hand_idx >= len(pl["hand"]):
            return False, "Lá bài trên tay không hợp lệ."
        card = pl["hand"][hand_idx]
        if card["kind"] != "monster":
            return False, "Chỉ triệu hồi được quái thú."
        pos = payload.get("pos", "atk")
        if pos not in ("atk", "def"):
            pos = "atk"
        need = _tributes_needed(card["level"])
        tributes = payload.get("tributes") or []
        if need > 0:
            if not isinstance(tributes, list) or len(tributes) != need:
                # Tự chọn quái yếu nhất nếu client không truyền
                occupied = sorted(
                    [i for i, m in enumerate(pl["monsters"]) if m is not None],
                    key=lambda i: pl["monsters"][i]["card"]["atk"],
                )
                if len(occupied) < need:
                    return False, f"Cần hiến tế {need} quái thú để triệu hồi {card['name']} (Cấp {card['level']})."
                tributes = occupied[:need]
            if len(set(tributes)) != need:
                return False, "Các ô hiến tế không được trùng nhau."
            for t in tributes:
                if not isinstance(t, int) or t < 0 or t >= MAX_ZONES or pl["monsters"][t] is None:
                    return False, "Ô hiến tế không hợp lệ."
            for t in tributes:
                _send_monster_to_grave(pl, t)

        zone = _first_empty_slot(pl["monsters"])
        if zone is None:
            return False, "Sân quái đã đầy (tối đa 5 ô)."
        pl["hand"].pop(hand_idx)
        pl["monsters"][zone] = {
            "card": card,
            "pos": pos,
            "attacked": False,
            "summoned_turn": state["turn"],
            "changed_turn": state["turn"],
        }
        pl["normal_summon_used"] = True
        mode_vi = "Tấn công" if pos == "atk" else "Phòng thủ"
        _log(state, f"{pl['name']} triệu hồi {card['name']} ({mode_vi})!", "summon")
        eff = card.get("effect")
        if eff == "xianxia_satluc":
            opp["lp"] = max(0, opp["lp"] - 600); _bump_fate(opp, 600)
            _log(state, f"Vương Lâm · Sát Lục Ý Cảnh: -600 LP {opp['name']}!", "spell")
        elif eff == "xianxia_luyendan":
            pl["lp"] += 900; _draw_card(state, player_idx, 1)
            _log(state, f"Lý Mộ Uyển · Luyện Đan: +900 LP & rút 1 lá!", "spell")
        elif eff == "xianxia_thanhthe":
            pl["lp"] += 500; card["atk"] += 300
            _log(state, f"Diệp Phàm · Thánh Thể: +500 LP & +300 ATK!", "spell")
        elif eff == "xianxia_ngoannhan":
            pl["lp"] += 400
            for m in pl["monsters"]:
                if m is not None:
                    m["card"]["atk"] += 400
            _log(state, f"Ngoan Nhân · Phi Tiên: toàn phe +400 ATK & +400 LP!", "spell")
        elif eff == "xianxia_xuanthu":
            pl["fate"] = min(100, int(pl.get("fate", 0)) + 25)
            _draw_card(state, player_idx, 1)
            _log(state, f"Phương Nguyên · Xuân Thu Thiền: +25% Cải Mệnh & rút 1 lá!", "spell")
        elif eff == "xianxia_diendao":
            pl["lp"] = max(0, pl["lp"] - 400); opp["lp"] = max(0, opp["lp"] - 400)
            _bump_fate(pl, 400); _bump_fate(opp, 400)
            for m in pl["monsters"]:
                if m is not None and m["card"] is not card:
                    m["card"]["atk"] += 350
            _log(state, f"Lý Hỏa Vượng · Điên Đảo: hai bên -400 LP, đồng minh +350 ATK!", "spell")
        elif eff == "xianxia_khoixam":
            _draw_card(state, player_idx, 1)
            opp["lp"] = max(0, opp["lp"] - 300); _bump_fate(opp, 300)
            _log(state, f"Ngu Giả · Khói Xám: rút 1 lá & -300 LP {opp['name']}!", "spell")
        elif eff == "xianxia_quynhan":
            opp["lp"] = max(0, opp["lp"] - 700); _bump_fate(opp, 700)
            _log(state, f"Dương Gian · Quỷ Nhãn: -700 LP thẳng!", "spell")
        elif eff == "xianxia_hoalien":
            opp["lp"] = max(0, opp["lp"] - 400); _bump_fate(opp, 400)
            for m in pl["monsters"]:
                if m is not None:
                    m["card"]["atk"] += 200
            _log(state, f"Tiêu Viêm · Phật Nộ Hỏa Liên: -400 LP & +200 ATK toàn phe!", "spell")
        elif eff == "xianxia_medusa":
            opp["lp"] = max(0, opp["lp"] - 600); _bump_fate(opp, 600)
            _log(state, f"Mỹ Đỗ Toa · Thải Lân: -600 LP {opp['name']}!", "spell")
        elif eff == "focalors":
            pl["lp"] += 600
            pl["fate"] = min(100, int(pl.get("fate", 0)) + 15)
            _log(state, f"Focalors · Vũ Điệu Thủy Thần: +600 LP & +15% Cải Mệnh!", "spell")
        _check_winner(state)
        return True, f"Đã triệu hồi {card['name']}."

    if action == "summon_thuy_long":
        if state["phase"] != "main":
            return False, "Chỉ triệu hồi Thủy Long ở Main Phase."
        if not (_has_tribute(pl, "Focalors") and _has_tribute(pl, "Cỗ Máy Chỉ Thị")):
            return False, "Cần cả Focalors và Cỗ Máy Chỉ Thị để hiến tế!"
        _consume_tribute(pl, "Focalors")
        _consume_tribute(pl, "Cỗ Máy Chỉ Thị")
        zone = _first_empty_slot(pl["monsters"])
        if zone is None:
            _send_monster_to_grave(pl, 0)
            zone = 0
        dragon = _make_card_instance(900022, int(time.time() * 1000) % 1000000)
        pl["monsters"][zone] = {
            "card": dragon,
            "pos": "atk",
            "attacked": False,
            "summoned_turn": state["turn"],
            "changed_turn": state["turn"],
        }
        opp["lp"] = max(0, opp["lp"] - 1000)
        _bump_fate(opp, 1000)
        _log(state, f"{pl['name']} hiến tế Focalors & Cỗ Máy Chỉ Thị → NƯỚC MẮT THỦY LONG (3000/300)! -1000 LP!", "summon")
        _check_winner(state)
        return True, "Đã triệu hồi Nước Mắt Thủy Long (3000/300)!"

    if action == "toggle_bnb":
        zone = payload.get("zone")
        if not isinstance(zone, int) or zone < 0 or zone >= MAX_ZONES or pl["monsters"][zone] is None:
            return False, "Không tìm thấy Bạch Ngưng Băng trên sân."
        card = pl["monsters"][zone]["card"]
        if not card.get("name", "").startswith("Bạch Ngưng Băng"):
            return False, "Lá bài này không thể chuyển dạng."
        if "(Nam)" in card["name"]:
            card["name"] = "Bạch Ngưng Băng (Nữ)"
            card["atk"] = 1650; card["def"] = 1350
            card["image"] = "/assets/cards/15025844.jpg"
            _draw_card(state, player_idx, 1)
            _log(state, f"{pl['name']} chuyển Bạch Ngưng Băng → Dạng Nữ (1650/1350) & rút 1 lá!", "spell")
        else:
            card["name"] = "Bạch Ngưng Băng (Nam)"
            card["atk"] = 1500; card["def"] = 1450
            card["image"] = "/assets/cards/xianxia/bach_ngung_bang.jpg"
            _log(state, f"{pl['name']} chuyển Bạch Ngưng Băng → Dạng Nam (1500/1450).", "spell")
        return True, f"Đã đổi sang {card['name']}!"

    if action == "fate_redraw":
        if pl.get("fate_used"):
            return False, "Bạn đã dùng Nghịch Thiên Cải Mệnh trong trận này rồi."
        if int(pl.get("fate", 0)) < 100:
            return False, "Thanh Nghịch Thiên Cải Mệnh chưa đầy (100%)."
        pl["fate_used"] = True
        pl["fate"] = 0
        count = max(4, len(pl["hand"]))
        pl["deck"].extend(pl["hand"])
        pl["hand"] = []
        random.shuffle(pl["deck"])
        _draw_card(state, player_idx, min(count, len(pl["deck"])))
        _log(state, f"{pl['name']} kích hoạt NGHỊCH THIÊN CẢI MỆNH! Đổi toàn bộ bài trên tay!", "spell")
        _check_winner(state)
        return True, "Đã đổi toàn bộ bài trên tay!"

    if action == "millennium_rps":
        if int(pl.get("rps_cd", 0)) > 0:
            return False, f"Trò ngàn năm đang hồi chiêu ({pl['rps_cd']} lượt)."
        choice = str(payload.get("choice", "")).lower()
        if choice not in ("bua", "bao", "keo"):
            return False, "Chọn Búa, Bao hoặc Kéo."
        ai_choice = random.choice(["bua", "bao", "keo"])
        names = {"bua": "Búa", "bao": "Bao", "keo": "Kéo"}
        if choice == ai_choice:
            _log(state, f"Trò ngàn năm: {pl['name']} hòa ({names[choice]}) — thử lại!", "phase")
            return True, f"Hòa ({names[choice]})! Chơi lại không mất hồi chiêu."
        wins = (choice == "bua" and ai_choice == "keo") or (choice == "bao" and ai_choice == "bua") or (choice == "keo" and ai_choice == "bao")
        pl["rps_cd"] = 3
        if wins:
            pl["lp"] += 800
            _draw_card(state, player_idx, 1)
            _log(state, f"Trò ngàn năm: {pl['name']} thắng ({names[choice]} vs {names[ai_choice]})! +800 LP & rút 1 lá!", "spell")
            return True, f"Thắng ({names[choice]} vs {names[ai_choice]})! +800 LP & +1 lá."
        _log(state, f"Trò ngàn năm: {pl['name']} thua ({names[choice]} vs {names[ai_choice]}).", "phase")
        return True, f"Thua ({names[choice]} vs {names[ai_choice]})."

    if action == "special_summon":
        if state["phase"] != "main":
            return False, "Chỉ đặc triệu hồi trong Main Phase."
        hand_idx = payload.get("hand_index")
        if not isinstance(hand_idx, int) or hand_idx < 0 or hand_idx >= len(pl["hand"]):
            return False, "Lá bài trên tay không hợp lệ."
        card = pl["hand"][hand_idx]
        if card["name"] != "Cyber Dragon":
            return False, "Lá bài này không thể đặc triệu hồi bằng hiệu ứng."
        if _monster_count(pl) > 0 or _monster_count(opp) == 0:
            return False, "Cyber Dragon chỉ đặc triệu hồi được khi sân bạn trống và đối thủ có quái."
        zone = _first_empty_slot(pl["monsters"])
        if zone is None:
            return False, "Sân quái đã đầy."
        pos = "def" if payload.get("pos") == "def" else "atk"
        pl["hand"].pop(hand_idx)
        pl["monsters"][zone] = {
            "card": card,
            "pos": pos,
            "attacked": False,
            "summoned_turn": state["turn"],
            "changed_turn": state["turn"],
        }
        _log(state, f"{pl['name']} ĐẶC TRIỆU HỒI {card['name']}!", "summon")
        return True, f"Đã đặc triệu hồi {card['name']}!"

    if action == "activate_spell":
        if state["phase"] != "main":
            return False, "Chỉ kích hoạt Phép trong Main Phase."
        source = payload.get("source", "hand")
        if source == "st":
            st_idx = payload.get("st_index")
            if not isinstance(st_idx, int) or st_idx < 0 or st_idx >= MAX_ZONES or pl["st"][st_idx] is None:
                return False, "Ô Phép/Bẫy không hợp lệ."
            card = pl["st"][st_idx]["card"]
            if card["kind"] != "spell":
                return False, "Bẫy chỉ tự kích hoạt khi đối thủ tấn công."
            card["_target_zone"] = payload.get("target_zone")
            card["_target_grave_id"] = payload.get("grave_card_id")
            ok, msg = _apply_spell_effect(state, player_idx, card)
            card.pop("_target_zone", None)
            card.pop("_target_grave_id", None)
            if ok:
                pl["st"][st_idx] = None
                pl["grave"].append(card)
            return ok, msg

        hand_idx = payload.get("hand_index")
        if not isinstance(hand_idx, int) or hand_idx < 0 or hand_idx >= len(pl["hand"]):
            return False, "Lá bài trên tay không hợp lệ."
        card = pl["hand"][hand_idx]
        if card["kind"] != "spell":
            return False, "Đây không phải lá Phép."
        card["_target_zone"] = payload.get("target_zone")
        card["_target_grave_id"] = payload.get("grave_card_id")
        ok, msg = _apply_spell_effect(state, player_idx, card)
        card.pop("_target_zone", None)
        card.pop("_target_grave_id", None)
        if ok:
            pl["hand"].pop(hand_idx)
            pl["grave"].append(card)
        return ok, msg

    if action == "set_spell_trap":
        if state["phase"] != "main":
            return False, "Chỉ úp Phép/Bẫy ở Main Phase."
        hand_idx = payload.get("hand_index")
        if not isinstance(hand_idx, int) or hand_idx < 0 or hand_idx >= len(pl["hand"]):
            return False, "Lá bài trên tay không hợp lệ."
        card = pl["hand"][hand_idx]
        if card["kind"] not in ("spell", "trap"):
            return False, "Chỉ úp được Phép hoặc Bẫy."
        zone = _first_empty_slot(pl["st"])
        if zone is None:
            return False, "Khu vực Phép/Bẫy đã đầy (5 ô)."
        pl["hand"].pop(hand_idx)
        pl["st"][zone] = {"card": card, "set_turn": state["turn"]}
        _log(state, f"{pl['name']} úp 1 lá bài ở hàng sau.", "set")
        return True, "Đã úp lá bài."

    if action == "change_position":
        if state["phase"] != "main":
            return False, "Chỉ đổi tư thế ở Main Phase."
        zone = payload.get("zone")
        if not isinstance(zone, int) or zone < 0 or zone >= MAX_ZONES or pl["monsters"][zone] is None:
            return False, "Không có quái ở ô này."
        slot = pl["monsters"][zone]
        if slot["summoned_turn"] == state["turn"] or slot["changed_turn"] == state["turn"]:
            return False, "Quái này không thể đổi tư thế trong lượt này."
        slot["pos"] = "def" if slot["pos"] == "atk" else "atk"
        slot["changed_turn"] = state["turn"]
        _log(state, f"{pl['name']} chuyển {slot['card']['name']} sang tư thế {'Công' if slot['pos'] == 'atk' else 'Thủ'}.", "action")
        return True, "Đã đổi tư thế."

    if action == "to_battle":
        if state["phase"] != "main":
            return False, "Không thể chuyển sang Battle Phase lúc này."
        if state["turn"] == 1:
            return False, "Lượt đầu tiên không được tấn công."
        if pl["freeze_attacks_turns"] > 0:
            return False, "Bạn đang bị khóa tấn công bởi Swords of Revealing Light."
        state["phase"] = "battle"
        _log(state, f"{pl['name']} bước vào Battle Phase!", "phase")
        return True, "Bắt đầu Battle Phase."

    if action == "attack":
        if state["phase"] != "battle":
            return False, "Hãy chuyển sang Battle Phase trước khi tấn công."
        att_zone = payload.get("attacker_zone")
        if not isinstance(att_zone, int) or att_zone < 0 or att_zone >= MAX_ZONES or pl["monsters"][att_zone] is None:
            return False, "Quái tấn công không hợp lệ."
        att_slot = pl["monsters"][att_zone]
        if att_slot["pos"] != "atk":
            return False, "Chỉ quái ở tư thế Tấn công mới đánh được."
        if att_slot["attacked"]:
            return False, "Quái này đã tấn công trong lượt này rồi."

        target_zone = payload.get("target_zone")
        opp_has_monsters = _monster_count(opp) > 0
        if target_zone is None and opp_has_monsters:
            return False, "Đối thủ đang có quái trên sân, không thể đánh trực tiếp."

        # Kiểm tra bẫy đối thủ trước khi tính sát thương
        if _trigger_opponent_trap(state, player_idx, att_zone):
            return True, "Đòn tấn công đã kích hoạt bẫy của đối thủ!"

        if pl["monsters"][att_zone] is None:
            return True, "Quái tấn công đã bị phá hủy."
        att_slot = pl["monsters"][att_zone]
        att_slot["attacked"] = True
        att_name = att_slot["card"]["name"]
        att_atk = att_slot["card"]["atk"]

        if target_zone is None:
            # Hand trap: Kuriboh tự động chặn sát thương đòn đánh trực tiếp!
            kuri_idx = next((i for i, c in enumerate(opp["hand"]) if c.get("name") == "Kuriboh"), None)
            if kuri_idx is not None:
                kuri = opp["hand"].pop(kuri_idx)
                opp["grave"].append(kuri)
                _log(state, f"{opp['name']} bỏ Kuriboh từ tay! Chặn hoàn toàn sát thương trực tiếp!", "trap")
                return True, "Kuriboh đã chặn đòn đánh trực tiếp!"
            opp["lp"] = max(0, opp["lp"] - att_atk)
            _log(state, f"{att_name} tấn công trực tiếp! -{att_atk} LP cho {opp['name']}.", "attack")
            _check_winner(state)
            return True, f"Tấn công trực tiếp -{att_atk} LP."

        if not isinstance(target_zone, int) or target_zone < 0 or target_zone >= MAX_ZONES or opp["monsters"][target_zone] is None:
            return False, "Mục tiêu không hợp lệ."
        def_slot = opp["monsters"][target_zone]
        def_name = def_slot["card"]["name"]

        if def_slot["pos"] == "atk":
            def_val = def_slot["card"]["atk"]
            if att_atk > def_val:
                diff = att_atk - def_val
                _send_monster_to_grave(opp, target_zone)
                opp["lp"] = max(0, opp["lp"] - diff)
                _log(state, f"{att_name} hạ gục {def_name}! {opp['name']} mất {diff} LP.", "attack")
            elif att_atk < def_val:
                diff = def_val - att_atk
                _send_monster_to_grave(pl, att_zone)
                pl["lp"] = max(0, pl["lp"] - diff)
                _log(state, f"{att_name} thua {def_name}! {pl['name']} mất {diff} LP.", "attack")
            else:
                _send_monster_to_grave(pl, att_zone)
                _send_monster_to_grave(opp, target_zone)
                _log(state, f"{att_name} và {def_name} cùng bị tiêu diệt!", "attack")
        else:
            def_val = def_slot["card"]["def"]
            if att_atk > def_val:
                _send_monster_to_grave(opp, target_zone)
                _log(state, f"{att_name} phá vỡ phòng thủ của {def_name}!", "attack")
            elif att_atk < def_val:
                diff = def_val - att_atk
                pl["lp"] = max(0, pl["lp"] - diff)
                _log(state, f"{att_name} bị chặn bởi {def_name}! {pl['name']} mất {diff} LP.", "attack")
            else:
                _log(state, f"{att_name} hòa thế thủ với {def_name}.", "attack")

        _check_winner(state)
        return True, "Tấn công thành công."

    if action == "end_turn":
        # Bớt 1 lượt khóa tấn công nếu có
        if pl["freeze_attacks_turns"] > 0:
            pl["freeze_attacks_turns"] -= 1
        # Reset cờ cho người kế tiếp
        nxt = 1 - player_idx
        nxt_pl = state["players"][nxt]
        nxt_pl["normal_summon_used"] = False
        if int(nxt_pl.get("rps_cd", 0)) > 0:
            nxt_pl["rps_cd"] = max(0, int(nxt_pl["rps_cd"]) - 1)
        for m in nxt_pl["monsters"]:
            if m is not None:
                m["attacked"] = False
        state["active"] = nxt
        state["turn"] += 1
        state["phase"] = "main"
        state["turn_started_at"] = time.time()
        _draw_card(state, nxt, 1)
        if state["winner"] is None:
            _log(state, f"Lượt {state['turn']}: {nxt_pl['name']} rút 1 lá bài.", "phase")
        return True, "Kết thúc lượt."

    return False, "Hành động không hợp lệ."


def ai_take_turn(state: Dict[str, Any], ai_idx: int = 1) -> None:
    """Bot AI đơn giản nhưng biết chơi: dùng phép -> triệu hồi mạnh nhất -> úp bẫy -> tấn công."""
    if state["winner"] is not None or state["active"] != ai_idx:
        return
    ai = state["players"][ai_idx]
    opp = state["players"][1 - ai_idx]

    # 1. Kích hoạt Spell có lợi
    for _ in range(3):
        played = False
        for i, c in enumerate(ai["hand"]):
            if c["kind"] != "spell":
                continue
            eff = c.get("effect")
            if eff == "destroy_all_opp_monsters" and _monster_count(opp) == 0:
                continue
            if eff == "destroy_all_monsters" and _monster_count(opp) <= _monster_count(ai):
                continue
            if eff == "destroy_weakest_opp" and _monster_count(opp) == 0:
                continue
            if eff == "destroy_opp_st" and all(z is None for z in opp["st"]):
                continue
            if eff == "buff_1000" and _monster_count(ai) == 0:
                continue
            ok, _ = apply_action(state, ai_idx, "activate_spell", {"hand_index": i})
            if ok:
                played = True
                break
        if not played or state["winner"] is not None:
            break

    if state["winner"] is not None:
        return

    # 2. Triệu hồi quái mạnh nhất có thể
    candidates = []
    mcount = _monster_count(ai)
    for i, c in enumerate(ai["hand"]):
        if c["kind"] == "monster":
            need = _tributes_needed(c["level"])
            if need == 0 and mcount < MAX_ZONES:
                candidates.append((c["atk"], i, "atk" if c["atk"] >= c["def"] else "def"))
            elif need > 0 and mcount >= need:
                # Chỉ hiến tế nếu ATK mới vượt trội quái yếu nhất
                weak_idx = _weakest_zone(ai)
                if weak_idx is not None and c["atk"] > ai["monsters"][weak_idx]["card"]["atk"] + 200:
                    candidates.append((c["atk"] + 150, i, "atk"))
    if candidates:
        candidates.sort(reverse=True)
        _, idx, pos = candidates[0]
        apply_action(state, ai_idx, "summon", {"hand_index": idx, "pos": pos})

    # 3. Úp bẫy nếu còn chỗ
    for i in range(len(ai["hand"]) - 1, -1, -1):
        if _first_empty_slot(ai["st"]) is None:
            break
        if ai["hand"][i]["kind"] == "trap":
            apply_action(state, ai_idx, "set_spell_trap", {"hand_index": i})

    # 4. Tấn công
    if state["turn"] > 1 and ai["freeze_attacks_turns"] == 0 and state["winner"] is None:
        ok, _ = apply_action(state, ai_idx, "to_battle")
        if ok:
            for z in range(MAX_ZONES):
                if state["winner"] is not None:
                    break
                slot = ai["monsters"][z]
                if slot is None or slot["pos"] != "atk" or slot["attacked"]:
                    continue
                if _monster_count(opp) == 0:
                    apply_action(state, ai_idx, "attack", {"attacker_zone": z, "target_zone": None})
                else:
                    # Tìm mục tiêu tốt nhất đánh thắng được
                    my_atk = slot["card"]["atk"]
                    beatable = []
                    for oz, os in enumerate(opp["monsters"]):
                        if os is None:
                            continue
                        val = os["card"]["atk"] if os["pos"] == "atk" else os["card"]["def"]
                        if my_atk > val:
                            beatable.append((val, oz))
                    if beatable:
                        beatable.sort(reverse=True)
                        apply_action(state, ai_idx, "attack", {"attacker_zone": z, "target_zone": beatable[0][1]})

    if state["winner"] is None:
        apply_action(state, ai_idx, "end_turn")


def view_for(state: Dict[str, Any], viewer_idx: int) -> Dict[str, Any]:
    """Xuất góc nhìn trận đấu cho người chơi viewer_idx (che tay & bài úp đối thủ)."""
    opp_idx = 1 - viewer_idx

    def pack_player(pidx: int, is_self: bool) -> Dict[str, Any]:
        p = state["players"][pidx]
        monsters = []
        for i, m in enumerate(p["monsters"]):
            if m is None:
                monsters.append(None)
            else:
                monsters.append(
                    {
                        "zone": i,
                        "pos": m["pos"],
                        "attacked": m["attacked"],
                        "can_change_pos": is_self
                        and m["summoned_turn"] < state["turn"]
                        and m["changed_turn"] < state["turn"],
                        "card": m["card"],
                    }
                )
        st = []
        for i, s in enumerate(p["st"]):
            if s is None:
                st.append(None)
            elif is_self:
                st.append({"zone": i, "set_turn": s["set_turn"], "card": s["card"], "face_down": True})
            else:
                st.append({"zone": i, "face_down": True, "card": None})
        return {
            "name": p["name"],
            "lp": p["lp"],
            "deck_count": len(p["deck"]),
            "hand_count": len(p["hand"]),
            "hand": p["hand"] if is_self else [],
            "monsters": monsters,
            "st": st,
            "grave_count": len(p["grave"]),
            "grave_top": p["grave"][-1] if p["grave"] else None,
            "grave_list": [{"name": c["name"], "atk": c["atk"], "def": c["def"], "kind": c["kind"], "image": c["image"]} for c in p["grave"][-12:]] if is_self else [],
            "rps_cd": int(p.get("rps_cd", 0)) if is_self else 0,
            "normal_summon_used": p["normal_summon_used"] if is_self else False,
            "freeze_attacks_turns": p["freeze_attacks_turns"],
            "fate": int(p.get("fate", 0)),
            "fate_used": bool(p.get("fate_used", False)),
            "exodia_count": _exodia_count(p) if is_self else 0,
            "can_thuy_long": bool(is_self and _has_tribute(p, "Focalors") and _has_tribute(p, "Cỗ Máy Chỉ Thị")),
        }

    winner = state["winner"]
    if winner is None:
        outcome = None
    elif winner == "draw":
        outcome = "draw"
    elif winner == viewer_idx:
        outcome = "win"
    else:
        outcome = "lose"

    seconds_left = max(0, int(TURN_SECONDS - (time.time() - float(state.get("turn_started_at") or time.time()))))
    return {
        "turn": state["turn"],
        "phase": state["phase"],
        "turn_seconds_left": seconds_left if winner is None else 0,
        "is_my_turn": state["active"] == viewer_idx and winner is None,
        "is_spectator": False,
        "viewer_idx": viewer_idx,
        "outcome": outcome,
        "win_reason": state["win_reason"],
        "me": pack_player(viewer_idx, True),
        "opp": pack_player(opp_idx, False),
        "log": state["log"][-16:],
        "emotes": EMOTES,
    }


def spectator_view(state: Dict[str, Any]) -> Dict[str, Any]:
    """Góc nhìn khán giả: ẩn cả hai tay bài và toàn bộ lá úp để chống soi bài."""
    def pack_public(pidx: int) -> Dict[str, Any]:
        p = state["players"][pidx]
        monsters = [
            None if m is None else {"zone": i, "pos": m["pos"], "attacked": m["attacked"], "can_change_pos": False, "card": m["card"]}
            for i, m in enumerate(p["monsters"])
        ]
        st = [
            None if s is None else {"zone": i, "face_down": True, "card": None}
            for i, s in enumerate(p["st"])
        ]
        return {
            "name": p["name"],
            "lp": p["lp"],
            "deck_count": len(p["deck"]),
            "hand_count": len(p["hand"]),
            "hand": [],
            "monsters": monsters,
            "st": st,
            "grave_count": len(p["grave"]),
            "grave_top": p["grave"][-1] if p["grave"] else None,
            "normal_summon_used": False,
            "freeze_attacks_turns": p["freeze_attacks_turns"],
        }

    winner = state["winner"]
    seconds_left = max(0, int(TURN_SECONDS - (time.time() - float(state.get("turn_started_at") or time.time()))))
    return {
        "turn": state["turn"],
        "phase": state["phase"],
        "turn_seconds_left": seconds_left if winner is None else 0,
        "is_my_turn": False,
        "is_spectator": True,
        "viewer_idx": -1,
        "outcome": None if winner is None else "finished",
        "win_reason": state["win_reason"],
        "me": pack_public(0),
        "opp": pack_public(1),
        "log": state["log"][-16:],
        "emotes": {},
    }
