"""Hệ thống CAPTCHA toán học tự chế cho Arcana Duel.

1. Đăng nhập (login): bắt giải Phương trình bậc 2 (nghiệm nguyên đẹp).
2. Sai mật khẩu 3 lần: bắt giải bài Vi tích phân (đạo hàm tại điểm / tích phân xác định)
   để mở khóa và tiếp tục đăng nhập.
"""

import re
import secrets
from datetime import timedelta
from typing import Any, Dict, List, Tuple

from arcana.db import utc_now

CHALLENGE_TTL_MINUTES = 5
CALCULUS_TTL_MINUTES = 3
MAX_FAILED_LOGINS = 3


def _fmt_term(coeff: int, var: str, first: bool = False) -> str:
    if coeff == 0:
        return ""
    sign = ""
    if first:
        if coeff < 0:
            sign = "-"
    else:
        sign = " + " if coeff > 0 else " - "
    mag = abs(coeff)
    if var == "":
        return f"{sign}{mag}"
    if mag == 1:
        return f"{sign}{var}"
    return f"{sign}{mag}{var}"


def _format_poly(terms: List[Tuple[int, str]]) -> str:
    out = ""
    first = True
    for coeff, var in terms:
        part = _fmt_term(coeff, var, first=first)
        if part:
            out += part
            first = False
    return out or "0"


def generate_quadratic() -> Dict[str, Any]:
    """Sinh phương trình bậc 2 ax² + bx + c = 0 với 2 nghiệm nguyên."""
    a = secrets.choice([1, 1, 2])
    r1 = secrets.randbelow(13) - 6  # -6..6
    r2 = secrets.randbelow(13) - 6
    if r1 == 0 and r2 == 0:
        r1, r2 = 1, -2
    b = -a * (r1 + r2)
    c = a * r1 * r2
    expr = _format_poly([(a, "x²"), (b, "x"), (c, "")]) + " = 0"
    roots = sorted([r1, r2])
    return {
        "kind": "quadratic",
        "title": "Xác thực đăng nhập — Phương trình bậc 2",
        "prompt": f"Giải phương trình bậc 2 sau và nhập 2 nghiệm (cách nhau dấu phẩy, ví dụ: {roots[0]}, {roots[1]} -> nhập số của bạn):",
        "hint": "Nhập 2 nghiệm x1, x2 (không phân biệt thứ tự). Nếu nghiệm kép thì nhập 1 hoặc 2 số giống nhau.",
        "equation": expr,
        "answer": roots,
    }


def _clean_prompt_example(roots_prompt: bool = False) -> str:
    return "Nhập 2 nghiệm x1, x2 cách nhau dấu phẩy (VD: -1, 3)"


def make_quadratic_public(raw: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "kind": "quadratic",
        "title": "Xác thực đăng nhập — Phương trình bậc 2",
        "prompt": "Giải phương trình bậc 2 sau để đăng nhập:",
        "equation": raw["equation"],
        "hint": _clean_prompt_example(),
        "placeholder": "VD: 2, 3",
    }


def generate_calculus() -> Dict[str, Any]:
    """Sinh bài vi tích phân (tích phân xác định hoặc đạo hàm tại 1 điểm) có đáp án nguyên."""
    mode = secrets.choice(["integral_poly", "integral_quad", "derivative_cubic"])

    if mode == "integral_poly":
        # ∫_a^b (2*p*x + q) dx = [p*x² + q*x]_a^b
        p = secrets.choice([1, 2, 3])
        q = secrets.choice([-4, -2, 1, 2, 3, 4, 5])
        a = secrets.choice([0, 1])
        b = a + secrets.choice([1, 2, 3])
        expr = _format_poly([(2 * p, "x"), (q, "")])
        val = (p * b * b + q * b) - (p * a * a + q * a)
        return {
            "kind": "calculus",
            "title": "Khóa bảo mật (Sai mật khẩu 3 lần) — Vi tích phân",
            "prompt": f"Tính giá trị tích phân xác định từ {a} đến {b}:",
            "equation": f"I = ∫[{a} → {b}] ({expr}) dx",
            "hint": "Nhập kết quả là một số nguyên.",
            "placeholder": "VD: 12",
            "answer": float(val),
        }

    if mode == "integral_quad":
        # ∫_0^b (3*k*x² + 2*p*x) dx = k*b³ + p*b²
        k = secrets.choice([1, 2])
        p = secrets.choice([-2, -1, 1, 2, 3])
        b = secrets.choice([1, 2, 3])
        expr = _format_poly([(3 * k, "x²"), (2 * p, "x")])
        val = k * (b ** 3) + p * (b ** 2)
        return {
            "kind": "calculus",
            "title": "Khóa bảo mật (Sai mật khẩu 3 lần) — Vi tích phân",
            "prompt": f"Tính giá trị tích phân xác định từ 0 đến {b}:",
            "equation": f"I = ∫[0 → {b}] ({expr}) dx",
            "hint": "Nhập kết quả là một số nguyên.",
            "placeholder": "VD: 8",
            "answer": float(val),
        }

    # Đạo hàm tại điểm: f(x) = a*x³ + b*x² + c*x + d => f'(x0) = 3a*x0² + 2b*x0 + c
    a = secrets.choice([1, 2])
    b = secrets.choice([-3, -2, -1, 1, 2, 3])
    c = secrets.choice([-4, -2, 1, 2, 4, 5])
    d = secrets.choice([-5, -2, 0, 3, 7])
    x0 = secrets.choice([-1, 1, 2])
    expr = _format_poly([(a, "x³"), (b, "x²"), (c, "x"), (d, "")])
    val = 3 * a * (x0 ** 2) + 2 * b * x0 + c
    return {
        "kind": "calculus",
        "title": "Khóa bảo mật (Sai mật khẩu 3 lần) — Vi tích phân",
        "prompt": f"Cho hàm số f(x). Tính giá trị đạo hàm f'({x0}):",
        "equation": f"f(x) = {expr}   |   f'({x0}) = ?",
        "hint": "Nhập kết quả là một số nguyên.",
        "placeholder": "VD: 7",
        "answer": float(val),
    }


def create_challenge(database, kind: str, username: str = "") -> Dict[str, Any]:
    """Tạo và lưu challenge ngắn hạn vào MongoDB (tự hết hạn theo TTL index)."""
    cid = secrets.token_urlsafe(18)
    now = utc_now()
    ttl = CALCULUS_TTL_MINUTES if kind == "calculus" else CHALLENGE_TTL_MINUTES
    expires = now + timedelta(minutes=ttl)

    if kind == "calculus":
        raw = generate_calculus()
        public = {
            "challenge_id": cid,
            "kind": "calculus",
            "title": raw["title"],
            "prompt": raw["prompt"],
            "equation": raw["equation"],
            "hint": raw["hint"],
            "placeholder": raw["placeholder"],
        }
        stored_answer = raw["answer"]
    else:
        raw = generate_quadratic()
        pub = make_quadratic_public(raw)
        public = {"challenge_id": cid, **pub}
        stored_answer = raw["answer"]

    database.challenges.insert_one(
        {
            "challenge_id": cid,
            "kind": public["kind"],
            "username": (username or "").strip().lower(),
            "answer": stored_answer,
            "expires_at_dt": expires,
            "created_at_dt": now,
        }
    )
    return public


def _parse_numbers(text: str) -> List[float]:
    if not isinstance(text, str):
        return []
    # Chuẩn hoá dấu phẩy/chấm phẩy/khoảng trắng
    tokens = re.findall(r"-?\d+(?:\.\d+)?", text.replace("x1", "").replace("x2", ""))
    out = []
    for tok in tokens:
        try:
            out.append(float(tok))
        except ValueError:
            pass
    return out


def verify_and_consume(
    database, challenge_id: str, user_answer: str, expected_kind: str
) -> Tuple[bool, str]:
    """Xác minh đáp án CAPTCHA và tiêu thụ (chỉ dùng 1 lần)."""
    if not challenge_id:
        return False, "Thiếu mã câu hỏi xác thực."
    doc = database.challenges.find_one_and_delete({"challenge_id": challenge_id.strip()})
    if not doc:
        return False, "Câu hỏi xác thực không tồn tại hoặc đã hết hạn. Vui lòng tải câu mới."
    if doc.get("kind") != expected_kind:
        return False, "Loại câu hỏi xác thực không khớp."
    expires = doc.get("expires_at_dt")
    if expires is not None:
        from datetime import timezone

        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
        if expires < utc_now():
            return False, "Câu hỏi xác thực đã hết hạn. Vui lòng thử lại."

    nums = _parse_numbers(user_answer)
    if expected_kind == "quadratic":
        expected = sorted([float(x) for x in doc["answer"]])
        if len(nums) == 1 and abs(expected[0] - expected[1]) < 1e-4:
            ok = abs(nums[0] - expected[0]) < 1e-4
        elif len(nums) >= 2:
            got = sorted(nums[:2])
            ok = abs(got[0] - expected[0]) < 1e-4 and abs(got[1] - expected[1]) < 1e-4
        else:
            ok = False
        return (ok, "Chính xác!" if ok else "Sai nghiệm phương trình bậc 2. Vui lòng thử câu mới.")

    # calculus
    if len(nums) != 1:
        return False, "Vui lòng nhập một con số duy nhất cho bài vi tích phân."
    expected_val = float(doc["answer"])
    ok = abs(nums[0] - expected_val) < 1e-3
    return (ok, "Chính xác!" if ok else "Sai đáp án vi tích phân. Vui lòng thử câu mới.")
