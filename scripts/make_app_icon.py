"""Sinh icon launcher (adaptive + legacy) từ app_icon_source.jpg.

Nguồn: ảnh nhân vật do chủ shop cung cấp. Crop phần mặt cho dễ nhìn ở cỡ nhỏ,
rồi xuất đủ mật độ mdpi -> xxxhdpi vào android_app/app/src/main/res.
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "app_icon_source.jpg"
RES = ROOT / "android_app" / "app" / "src" / "main" / "res"

# Khung crop (tọa độ trên ảnh gốc 752x860): lấy mặt + vai, bỏ phần dưới
CROP = (30, 150, 730, 850)
# Màu nền adaptive icon (tông xanh da trời của ảnh)
BG_COLOR = "#B7D3EC"

FOREGROUND_SIZES = {
    "mipmap-mdpi": 108,
    "mipmap-hdpi": 162,
    "mipmap-xhdpi": 216,
    "mipmap-xxhdpi": 324,
    "mipmap-xxxhdpi": 432,
}

LEGACY_SIZES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

ADAPTIVE_XML = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
"""


def rounded(img: Image.Image, radius_ratio: float = 0.22) -> Image.Image:
    size = img.size[0]
    mask = Image.new("L", (size * 4, size * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size * 4, size * 4), fill=255) if radius_ratio > 0.5 else None
    if radius_ratio <= 0.5:
        mask = Image.new("L", (size * 4, size * 4), 0)
        ImageDraw.Draw(mask).rounded_rectangle(
            (0, 0, size * 4 - 1, size * 4 - 1), radius=int(size * 4 * radius_ratio), fill=255
        )
    mask = mask.resize((size, size), Image.LANCZOS)
    out = img.convert("RGBA")
    out.putalpha(mask)
    return out


def main() -> None:
    art = Image.open(SRC).convert("RGB").crop(CROP)

    for folder, size in FOREGROUND_SIZES.items():
        target = RES / folder
        target.mkdir(parents=True, exist_ok=True)
        art.resize((size, size), Image.LANCZOS).save(target / "ic_launcher_foreground.png")

    for folder, size in LEGACY_SIZES.items():
        target = RES / folder
        target.mkdir(parents=True, exist_ok=True)
        square = art.resize((size, size), Image.LANCZOS)
        square.save(target / "ic_launcher.png")
        rounded(square).save(target / "ic_launcher_round.png")

    anydpi = RES / "mipmap-anydpi-v26"
    anydpi.mkdir(parents=True, exist_ok=True)
    (anydpi / "ic_launcher.xml").write_text(ADAPTIVE_XML, encoding="utf-8")
    (anydpi / "ic_launcher_round.xml").write_text(ADAPTIVE_XML, encoding="utf-8")

    values = RES / "values" / "ic_launcher_background.xml"
    values.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<resources>\n"
        f'    <color name="ic_launcher_background">{BG_COLOR}</color>\n'
        "</resources>\n",
        encoding="utf-8",
    )

    print("Da sinh icon:")
    for folder, size in {**FOREGROUND_SIZES, **LEGACY_SIZES}.items():
        print(f"  {folder}: {size}px")
    print(f"  mipmap-anydpi-v26: ic_launcher.xml, ic_launcher_round.xml")
    print(f"  values/ic_launcher_background.xml: {BG_COLOR}")


if __name__ == "__main__":
    main()
