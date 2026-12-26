"""Tải hình ảnh và metadata bài Yu-Gi-Oh! từ YGOPRODeck API về local cho Arcana Duel.

Chạy: python scripts/fetch_cards.py
"""

import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = ROOT / "arcana" / "web" / "assets" / "cards"
CATALOG_PATH = ROOT / "arcana" / "data" / "cards_catalog.json"

# Danh sách lá bài kinh điển, cân bằng cho engine đấu 1v1
# (tên tiếng Anh trên YGOPRODeck, effect_code nội bộ nếu là Spell/Trap/Effect Monster, mô tả ngắn tiếng Việt)
CARDS = [
    # --- Quái cấp thấp (Level 1-4, không cần hiến tế) ---
    ("Celtic Guardian", None, "Chiến binh Elf nhanh nhẹn, đáng tin cậy ở tuyến đầu."),
    ("La Jinn the Mystical Genie of the Lamp", None, "Thần đèn tấn công mạnh mẽ trong nhóm quái cấp 4."),
    ("Alexandrite Dragon", None, "Rồng pha lê với sức tấn công 2000 cực áp lực."),
    ("Vorze Raider", None, "Kẻ cướp mang rìu nổi tiếng của Kaiba."),
    ("Gemini Elf", None, "Cặp song sinh Elf với ATK 1900 vượt trội."),
    ("Mystical Elf", None, "Pháp sư ánh sáng với phòng thủ 2000 kiên cố."),
    ("Giant Soldier of Stone", None, "Tượng đá khổng lồ với DEF 2000 vững chắc."),
    ("Kuriboh", "hand_shield", "Hộ vệ nhỏ giúp đỡ khi bị tấn công trực tiếp (DEF ổn định)."),
    ("Luster Dragon", None, "Rồng ngọc bích tốc độ cao, ATK 1900."),
    ("Mad Dog of Darkness", None, "Quái thú bóng tối hung hãn, ATK 1900."),
    ("Gearfried the Iron Knight", None, "Hiệp sĩ giáp sắt có chỉ số tấn công cân bằng."),
    ("Gene-Warped Warwolf", None, "Người sói đột biến với ATK 2000 áp đảo."),
    ("Beaver Warrior", None, "Chiến binh hải ly bền bỉ trên chiến trường."),
    ("Axe Raider", None, "Chiến binh rìu hung tợn với ATK 1700."),
    ("Buster Blader", None, "Sát long nhân huyền thoại với ATK 2600 (cần 2 hiến tế)."),

    # --- Quái cấp 5-6 (cần 1 hiến tế) ---
    ("Summoned Skull", None, "Ác quỷ sấm sét kinh điển, ATK 2500 chỉ cần 1 hiến tế."),
    ("Curse of Dragon", None, "Rồng nguyền rủa tấn công từ bầu trời (1 hiến tế)."),
    ("Gaia The Fierce Knight", None, "Hiệp sĩ Gaia lao nhanh như chớp (2 hiến tế)."),
    ("Dark Magician Girl", None, "Đệ tử của Pháp Sư Áo Đen, tấn công linh hoạt (1 hiến tế)."),
    ("Cyber Dragon", None, "Rồng cơ khí mạnh mẽ, ATK 2100 (1 hiến tế)."),

    # --- Quái cấp 7-8 (cần 2 hiến tế) ---
    ("Dark Magician", None, "Pháp sư tối thượng với sức mạnh bóng tối huyền thoại."),
    ("Blue-Eyes White Dragon", None, "Rồng Trắng Mắt Xanh — biểu tượng sức mạnh hủy diệt 3000 ATK."),
    ("Red-Eyes Black Dragon", None, "Rồng Đen Mắt Đỏ mang tiềm năng vô hạn."),
    ("Black Luster Soldier", None, "Chiến binh huyền thoại cân bằng công và thủ."),

    # --- Phép (Spell) ---
    ("Pot of Greed", "draw_2", "Rút thêm 2 lá bài từ bộ bài."),
    ("Raigeki", "destroy_all_opp_monsters", "Tiêu diệt toàn bộ quái thú trên sân đối thủ."),
    ("Dark Hole", "destroy_all_monsters", "Tiêu diệt toàn bộ quái thú trên cả 2 sân."),
    ("Monster Reborn", "revive_monster", "Hồi sinh 1 quái thú ATK cao nhất từ Mộ bài của bạn."),
    ("Mystical Space Typhoon", "destroy_opp_st", "Phá hủy 1 lá Phép/Bẫy đang úp của đối thủ."),
    ("Axe of Despair", "buff_1000", "Tăng +1000 ATK cho quái thú ATK cao nhất của bạn."),
    ("Fissure", "destroy_weakest_opp", "Phá hủy quái thú có ATK thấp nhất của đối thủ."),
    ("Dian Keto the Cure Master", "heal_1000", "Hồi +1000 LP cho bản thân."),
    ("Ookazi", "burn_800", "Gây trực tiếp 800 sát thương lên LP đối thủ."),
    ("Swords of Revealing Light", "heal_1500_freeze", "Hồi 1500 LP và làm đối thủ mất 1 lượt tấn công."),

    # --- Bẫy (Trap) ---
    ("Mirror Force", "mirror_force", "Khi đối thủ tấn công: phá hủy toàn bộ quái tấn công của đối thủ."),
    ("Magic Cylinder", "magic_cylinder", "Khi đối thủ tấn công: chặn đòn và phản sát thương ATK vào LP đối thủ."),
    ("Sakuretsu Armor", "sakuretsu", "Khi đối thủ tấn công: phá hủy quái thú đang tấn công."),
    ("Trap Hole", "trap_hole", "Khi đối thủ triệu hồi hoặc tấn công: phá hủy 1 quái mạnh nhất trên sân đối thủ."),
    ("Draining Shield", "draining_shield", "Khi đối thủ tấn công: chặn đòn và hồi LP bằng đúng ATK quái đó."),
    ("Ring of Destruction", "ring_destroy", "Khi đối thủ tấn công: phá quái tấn công và cả 2 mất 1000 LP."),
]

# Một số tên sửa lại cho khớp API YGOPRODeck
NAME_FIXES = {
    "Vorze Raider": "Vorse Raider",
}


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "ArcanaDuel/1.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download_file(url: str, dest: Path) -> None:
    req = urllib.request.Request(url, headers={"User-Agent": "ArcanaDuel/1.0"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        dest.write_bytes(resp.read())


def classify_kind(card_type: str) -> str:
    t = card_type.lower()
    if "spell" in t:
        return "spell"
    if "trap" in t:
        return "trap"
    return "monster"


def main() -> int:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    CATALOG_PATH.parent.mkdir(parents=True, exist_ok=True)

    catalog = []
    failed = []

    for raw_name, effect_code, desc_vi in CARDS:
        api_name = NAME_FIXES.get(raw_name, raw_name)
        url = "https://db.ygoprodeck.com/api/v7/cardinfo.php?name=" + urllib.parse.quote(api_name)
        try:
            data = fetch_json(url)
            card = data["data"][0]
            cid = int(card["id"])
            kind = classify_kind(card.get("type", ""))
            img_info = (card.get("card_images") or [{}])[0]
            img_url = img_info.get("image_url_small") or img_info.get("image_url")
            img_path = ASSETS_DIR / f"{cid}.jpg"
            if img_url and not img_path.exists():
                download_file(img_url, img_path)

            entry = {
                "id": cid,
                "name": card["name"],
                "kind": kind,
                "type": card.get("type", ""),
                "race": card.get("race", ""),
                "attribute": card.get("attribute") or (kind.upper()),
                "level": int(card.get("level") or 0),
                "atk": int(card.get("atk") or 0),
                "def": int(card.get("def") or 0),
                "effect": effect_code,
                "desc": desc_vi,
                "image": f"/assets/cards/{cid}.jpg",
            }
            catalog.append(entry)
            print(f"OK   [{kind:7s}] {cid} - {card['name']}")
        except Exception as exc:
            failed.append((api_name, str(exc)))
            print(f"FAIL {api_name}: {exc}")

    # Tải thêm ảnh mặt sau lá bài chuẩn nếu chưa có (hoặc tạo SVG fallback phía web)
    CATALOG_PATH.write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nSaved {len(catalog)} cards to {CATALOG_PATH}")
    if failed:
        print(f"Failed ({len(failed)}): {failed}")
    return 0 if len(catalog) >= 25 else 1


if __name__ == "__main__":
    sys.exit(main())
