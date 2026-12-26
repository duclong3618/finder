"""Đọc log cloudflared và in ra URL tunnel hiện tại.

Dùng bởi start_all.bat: chờ tunnel khởi tạo, lấy https://xxx.trycloudflare.com,
in ra màn hình và ghi vào tunnel_url.txt để tiện copy dán vào SePay.
"""

import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOG = ROOT / "logs" / "tunnel.log"
OUT = ROOT / "tunnel_url.txt"
PATTERN = re.compile(r"https://[a-z0-9][a-z0-9-]*\.trycloudflare\.com")


def main() -> int:
    limit = time.time() + float(sys.argv[1] if len(sys.argv) > 1 else 40)
    while True:
        if LOG.exists():
            match = PATTERN.search(LOG.read_text(encoding="utf-8", errors="replace"))
            if match:
                url = match.group(0)
                OUT.write_text(url + "\n", encoding="utf-8")
                print()
                print("URL webhook SePay:")
                print(f"{url}/webhook/payment")
                print(f"(da luu vao tunnel_url.txt)")
                return 0
        if time.time() > limit:
            print("[LOI] Chua thay URL trong logs/tunnel.log — xem cua so 'Focalors - Tunnel'.")
            return 1
        time.sleep(1)


if __name__ == "__main__":
    raise SystemExit(main())
