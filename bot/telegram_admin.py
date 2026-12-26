"""Telegram Admin Bot quản lý License Key, Audit Logs & Remote Config trên SQLite WAL."""

import html
import io
import json
import sys
from datetime import datetime, timedelta, timezone
from functools import wraps
from pathlib import Path

from telegram import InputFile, Update
from telegram.constants import ParseMode
from telegram.ext import ApplicationBuilder, CommandHandler, ContextTypes

# Console Windows (cp1252) không in được tiếng Việt/emoji → ép UTF-8 để bot không chết khi khởi động
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from server.config import (
    get_admin_ids,
    get_key_prefix,
    get_order_ttl_minutes,
    get_telegram_bot_token,
)
from server.database import (
    get_conn,
    get_remote_config,
    init_db,
    list_recent_logs,
    set_remote_config,
    write_audit,
)
from server.payments import (
    PaymentConfigError,
    create_order,
    format_price,
    get_order,
    get_plans,
    qr_png_bytes,
)
from server.security import generate_license_key

ADMIN_IDS = get_admin_ids()
KEY_PREFIX = get_key_prefix()


def format_expiry(iso_str: str) -> str:
    dt = datetime.fromisoformat(iso_str)
    now = datetime.now(timezone.utc)
    status = "Hết hạn" if now > dt else f"Còn {(dt - now).days} ngày"
    return f"{dt.strftime('%Y-%m-%d %H:%M UTC')} ({status})"


def admin_only(func):
    @wraps(func)
    async def wrapper(update: Update, context: ContextTypes.DEFAULT_TYPE):
        user = update.effective_user
        if not user or user.id not in ADMIN_IDS:
            if update.message:
                await update.message.reply_text("Truy cập bị từ chối.")
            return
        return await func(update, context)

    return wrapper


async def cmd_start(update: Update, context: ContextTypes.DEFAULT_TYPE):
    """Khách thường: bảng giá + cách mua. Admin: bảng điều khiển đầy đủ."""
    user = update.effective_user
    if not user or user.id not in ADMIN_IDS:
        try:
            plans = get_plans()
        except PaymentConfigError:
            plans = []
        lines = ["<b>FOCALORS</b> — License Key app Focalors", ""]
        if plans:
            lines.append("<b>Bảng giá</b>")
            for plan in plans:
                lines.append(
                    f"• <code>{plan['id']}</code> — {html.escape(plan['name'])}: "
                    f"<b>{format_price(plan['price'])}</b> ({plan['days']} ngày)"
                )
            lines.append("")
            lines.append(f"Mua ngay: <code>/mua {plans[0]['id']}</code>")
        else:
            lines.append("Shop đang cập nhật bảng giá, vui lòng quay lại sau.")
        lines.append("")
        lines.append("<code>/mua</code> — Xem bảng giá")
        lines.append("<code>/donhang MÃ_ĐƠN</code> — Kiểm tra trạng thái đơn")
        print(f"[INFO] Khách nhắn bot: id={user.id} @{user.username or '-'} ({update.message.text or ''})")
        await update.message.reply_text("\n".join(lines), parse_mode=ParseMode.HTML)
        return

    text = (
        "<b>FOCALORS // TELEGRAM ADMIN PANEL</b>\n\n"
        "<b>1. Quản lý License Key</b>\n"
        "<code>/create [ngày] [SL] [ghi_chú]</code> — Tạo key mới\n"
        "<code>/info [KEY]</code> — Xem HWID, hạn dùng, lần online cuối\n"
        "<code>/reset [KEY]</code> — Xóa HWID khi khách đổi máy\n"
        "<code>/extend [KEY] [ngày]</code> — Gia hạn thêm ngày\n"
        "<code>/ban [KEY]</code> / <code>/unban [KEY]</code> — Khóa / mở key\n"
        "<code>/list [SL]</code> — Danh sách key gần nhất\n"
        "<code>/stats</code> — Thống kê nhanh\n"
        "<code>/logs [SL]</code> — Nhật ký xác thực & heartbeat\n\n"
        "<b>2. Quản lý Remote Config OTA</b>\n"
        "<code>/config</code> — Xem cấu hình JSON hiện tại\n"
        "<code>/setpkg [package]</code> — Đổi package app mục tiêu\n"
        "<code>/setwatch [min_ms] [max_ms]</code> — Đổi thời gian xem video\n"
        "<code>/setrewards [a|b|c]</code> — Đổi nút nhận thưởng\n"
        "<code>/setads [a|b|c]</code> — Đổi nút đóng quảng cáo\n\n"
        "<b>3. Bán key tự động qua VietQR</b>\n"
        "<code>/mua</code> — Xem bảng giá (khách dùng)\n"
        "<code>/mua [mã_gói]</code> — Tạo đơn + QR, key tự gửi khi tiền về\n"
        "<code>/donhang [MÃ_ĐƠN]</code> — Kiểm tra trạng thái đơn"
    )
    await update.message.reply_text(text, parse_mode=ParseMode.HTML)


@admin_only
async def cmd_create(update: Update, context: ContextTypes.DEFAULT_TYPE):
    args = context.args
    try:
        days = int(args[0]) if len(args) >= 1 else 30
        count = int(args[1]) if len(args) >= 2 else 1
        note = " ".join(args[2:]) if len(args) >= 3 else ""
    except ValueError:
        await update.message.reply_text(
            "Sai cú pháp. VD: <code>/create 30 1 KhachA</code>", parse_mode=ParseMode.HTML
        )
        return

    if not (1 <= days <= 3650) or not (1 <= count <= 50):
        await update.message.reply_text("Ngày (1-3650) hoặc số lượng (1-50) không hợp lệ.")
        return

    now = datetime.now(timezone.utc)
    expired_at = (now + timedelta(days=days)).isoformat()
    created = []
    with get_conn() as conn:
        for _ in range(count):
            k = generate_license_key(KEY_PREFIX)
            conn.execute(
                """
                INSERT INTO licenses (key, hwid, expired_at, is_active, note, created_at)
                VALUES (?, NULL, ?, 1, ?, ?)
                """,
                (k, expired_at, note, now.isoformat()),
            )
            created.append(k)

    write_audit("TG_CREATE", created[0], None, f"Tạo {count} key ({days} ngày)")
    keys_block = "\n".join(f"<code>{k}</code>" for k in created)
    msg = (
        f"<b>Đã tạo {count} key ({days} ngày)</b>\n"
        f"Ghi chú: {html.escape(note or 'Trống')}\n\n"
        f"{keys_block}"
    )
    await update.message.reply_text(msg, parse_mode=ParseMode.HTML)


@admin_only
async def cmd_info(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not context.args:
        await update.message.reply_text("Cú pháp: <code>/info KEY</code>", parse_mode=ParseMode.HTML)
        return
    key = context.args[0].strip().upper()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM licenses WHERE key = ?", (key,)).fetchone()
    if not row:
        await update.message.reply_text("Không tìm thấy key.")
        return

    state = "ACTIVE" if row["is_active"] == 1 else "BANNED"
    hwid = row["hwid"] or "Chưa kích hoạt"
    last_seen = row["last_seen_at"] or "Chưa kết nối"
    msg = (
        f"<b>CHI TIẾT LICENSE KEY</b>\n"
        f"Key: <code>{row['key']}</code>\n"
        f"Trạng thái: <b>{state}</b>\n"
        f"HWID: <code>{html.escape(hwid)}</code>\n"
        f"Hạn dùng: {format_expiry(row['expired_at'])}\n"
        f"Online gần nhất: <code>{html.escape(last_seen)}</code>\n"
        f"Ghi chú: {html.escape(row['note'] or 'Trống')}"
    )
    await update.message.reply_text(msg, parse_mode=ParseMode.HTML)


@admin_only
async def cmd_reset(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not context.args:
        await update.message.reply_text("Cú pháp: <code>/reset KEY</code>", parse_mode=ParseMode.HTML)
        return
    key = context.args[0].strip().upper()
    with get_conn() as conn:
        cur = conn.execute("UPDATE licenses SET hwid = NULL WHERE key = ?", (key,))
        if cur.rowcount == 0:
            await update.message.reply_text("Không tìm thấy key.")
            return
    write_audit("TG_RESET_HWID", key, None, "Reset qua Telegram")
    await update.message.reply_text(
        f"Đã reset HWID cho <code>{html.escape(key)}</code>.", parse_mode=ParseMode.HTML
    )


@admin_only
async def cmd_extend(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if len(context.args) < 2:
        await update.message.reply_text("Cú pháp: <code>/extend KEY 30</code>", parse_mode=ParseMode.HTML)
        return
    key = context.args[0].strip().upper()
    try:
        days = int(context.args[1])
        if days <= 0 or days > 3650:
            raise ValueError
    except ValueError:
        await update.message.reply_text("Số ngày gia hạn phải từ 1 đến 3650.")
        return

    with get_conn() as conn:
        row = conn.execute("SELECT expired_at FROM licenses WHERE key = ?", (key,)).fetchone()
        if not row:
            await update.message.reply_text("Không tìm thấy key.")
            return
        base = max(datetime.now(timezone.utc), datetime.fromisoformat(row["expired_at"]))
        new_dt = base + timedelta(days=days)
        conn.execute("UPDATE licenses SET expired_at = ? WHERE key = ?", (new_dt.isoformat(), key))
    write_audit("TG_EXTEND", key, None, f"+{days} ngày")
    await update.message.reply_text(
        f"Đã gia hạn <b>+{days} ngày</b> cho <code>{html.escape(key)}</code>.\n"
        f"Hạn mới: {format_expiry(new_dt.isoformat())}",
        parse_mode=ParseMode.HTML,
    )


async def _set_active(update: Update, context: ContextTypes.DEFAULT_TYPE, active: int):
    if not context.args:
        cmd = "/unban" if active else "/ban"
        await update.message.reply_text(f"Cú pháp: <code>{cmd} KEY</code>", parse_mode=ParseMode.HTML)
        return
    key = context.args[0].strip().upper()
    with get_conn() as conn:
        cur = conn.execute("UPDATE licenses SET is_active = ? WHERE key = ?", (active, key))
        if cur.rowcount == 0:
            await update.message.reply_text("Không tìm thấy key.")
            return
    label = "ACTIVE" if active else "BANNED"
    write_audit("TG_STATUS", key, None, label)
    await update.message.reply_text(
        f"Đã chuyển trạng thái <code>{html.escape(key)}</code> → <b>{label}</b>.",
        parse_mode=ParseMode.HTML,
    )


@admin_only
async def cmd_ban(update: Update, context: ContextTypes.DEFAULT_TYPE):
    await _set_active(update, context, 0)


@admin_only
async def cmd_unban(update: Update, context: ContextTypes.DEFAULT_TYPE):
    await _set_active(update, context, 1)


@admin_only
async def cmd_list(update: Update, context: ContextTypes.DEFAULT_TYPE):
    limit = 10
    if context.args and context.args[0].isdigit():
        limit = max(1, min(30, int(context.args[0])))
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT key, hwid, is_active, note FROM licenses ORDER BY created_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
    if not rows:
        await update.message.reply_text("Chưa có key nào.")
        return
    lines = [f"<b>{len(rows)} KEY GẦN NHẤT</b>\n"]
    for r in rows:
        tag = "[ON]" if r["is_active"] == 1 else "[BAN]"
        bound = "Đã gắn máy" if r["hwid"] else "Chưa dùng"
        note = f" | {html.escape(r['note'])}" if r["note"] else ""
        lines.append(f"{tag} <code>{r['key']}</code> — {bound}{note}")
    await update.message.reply_text("\n".join(lines), parse_mode=ParseMode.HTML)


@admin_only
async def cmd_stats(update: Update, context: ContextTypes.DEFAULT_TYPE):
    now_iso = datetime.now(timezone.utc).isoformat()
    with get_conn() as conn:
        total = conn.execute("SELECT COUNT(*) FROM licenses").fetchone()[0]
        active = conn.execute(
            "SELECT COUNT(*) FROM licenses WHERE is_active = 1 AND expired_at > ?", (now_iso,)
        ).fetchone()[0]
        bound = conn.execute("SELECT COUNT(*) FROM licenses WHERE hwid IS NOT NULL").fetchone()[0]
        banned = conn.execute("SELECT COUNT(*) FROM licenses WHERE is_active = 0").fetchone()[0]
    msg = (
        f"<b>THỐNG KÊ HỆ THỐNG</b>\n"
        f"Tổng key: <b>{total}</b>\n"
        f"Còn hạn & hoạt động: <b>{active}</b>\n"
        f"Đã kích hoạt thiết bị: <b>{bound}</b>\n"
        f"Đã khóa (BAN): <b>{banned}</b>"
    )
    await update.message.reply_text(msg, parse_mode=ParseMode.HTML)


@admin_only
async def cmd_logs(update: Update, context: ContextTypes.DEFAULT_TYPE):
    limit = 12
    if context.args and context.args[0].isdigit():
        limit = max(1, min(30, int(context.args[0])))
    logs = list_recent_logs(limit=limit)
    if not logs:
        await update.message.reply_text("Chưa có nhật ký.")
        return
    lines = [f"<b>{len(logs)} NHẬT KÝ GẦN NHẤT</b>\n"]
    for item in logs:
        ts = item["created_at"][11:19]
        key_part = item["key"] or "-"
        detail = html.escape(item["detail"] or "")
        lines.append(f"<code>[{ts}]</code> <b>{item['event']}</b> ({html.escape(key_part)}): {detail}")
    await update.message.reply_text("\n".join(lines), parse_mode=ParseMode.HTML)


@admin_only
async def cmd_config(update: Update, context: ContextTypes.DEFAULT_TYPE):
    cfg = get_remote_config()
    pretty = html.escape(json.dumps(cfg, indent=2, ensure_ascii=False))
    await update.message.reply_text(
        f"<b>REMOTE CONFIG HIỆN TẠI</b>\n<pre>{pretty}</pre>", parse_mode=ParseMode.HTML
    )


@admin_only
async def cmd_setpkg(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not context.args:
        await update.message.reply_text(
            "Cú pháp: <code>/setpkg com.ss.android.ugc.trill</code>", parse_mode=ParseMode.HTML
        )
        return
    cfg = get_remote_config()
    cfg["targetPackage"] = context.args[0].strip()
    set_remote_config(cfg)
    await update.message.reply_text(
        f"Đã đổi targetPackage → <code>{html.escape(cfg['targetPackage'])}</code>",
        parse_mode=ParseMode.HTML,
    )


@admin_only
async def cmd_setwatch(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if len(context.args) < 2:
        await update.message.reply_text(
            "Cú pháp: <code>/setwatch 5000 12000</code>", parse_mode=ParseMode.HTML
        )
        return
    try:
        min_ms = int(context.args[0])
        max_ms = int(context.args[1])
        if min_ms < 1000 or max_ms > 180000 or min_ms > max_ms:
            raise ValueError
    except ValueError:
        await update.message.reply_text("Giá trị phải thỏa mãn 1000 <= min_ms <= max_ms <= 180000.")
        return
    cfg = get_remote_config()
    cfg["minWatchMs"] = min_ms
    cfg["maxWatchMs"] = max_ms
    set_remote_config(cfg)
    await update.message.reply_text(f"Đã cập nhật thời gian xem: {min_ms}ms - {max_ms}ms.")


@admin_only
async def cmd_setrewards(update: Update, context: ContextTypes.DEFAULT_TYPE):
    raw = " ".join(context.args).strip()
    if not raw:
        await update.message.reply_text(
            "Cú pháp: <code>/setrewards Nhận ngay|Nhận xu|Mở rương</code>", parse_mode=ParseMode.HTML
        )
        return
    cfg = get_remote_config()
    cfg["rewardTexts"] = [x.strip() for x in raw.split("|") if x.strip()]
    set_remote_config(cfg)
    await update.message.reply_text("Đã cập nhật rewardTexts thành công.")


@admin_only
async def cmd_setads(update: Update, context: ContextTypes.DEFAULT_TYPE):
    raw = " ".join(context.args).strip()
    if not raw:
        await update.message.reply_text(
            "Cú pháp: <code>/setads Đóng|Bỏ qua|Skip|X</code>", parse_mode=ParseMode.HTML
        )
        return
    cfg = get_remote_config()
    cfg["closeAdTexts"] = [x.strip() for x in raw.split("|") if x.strip()]
    set_remote_config(cfg)
    await update.message.reply_text("Đã cập nhật closeAdTexts thành công.")


async def cmd_mua(update: Update, context: ContextTypes.DEFAULT_TYPE):
    """Khách tự tạo đơn VietQR; server tự gửi key vào đúng chat này khi tiền về."""
    user = update.effective_user
    plans = get_plans()

    if not context.args:
        lines = ["<b>BẢNG GIÁ FOCALORS</b>\n"]
        for plan in plans:
            lines.append(
                f"• <code>{plan['id']}</code> — {html.escape(plan['name'])}: "
                f"<b>{format_price(plan['price'])}</b> ({plan['days']} ngày)"
            )
        lines.append(f"\nTạo đơn: <code>/mua {plans[0]['id']}</code>")
        lines.append("Kiểm tra đơn: <code>/donhang [MÃ_ĐƠN]</code>")
        await update.message.reply_text("\n".join(lines), parse_mode=ParseMode.HTML)
        return

    plan_id = context.args[0].strip().lower()
    try:
        order = create_order(
            plan_id,
            tg_chat_id=user.id if user else None,
            buyer_name=(user.username if user and user.username else ""),
        )
    except PaymentConfigError as exc:
        await update.message.reply_text(f"Server chưa cấu hình thanh toán: {exc}")
        return
    except ValueError:
        await update.message.reply_text(
            "Mã gói không tồn tại. Dùng <code>/mua</code> để xem bảng giá.",
            parse_mode=ParseMode.HTML,
        )
        return

    caption = (
        f"<b>ĐƠN HÀNG {order['code']}</b>\n"
        f"Gói: {html.escape(order['plan_name'])} ({order['days']} ngày)\n"
        f"Số tiền: <b>{format_price(order['amount'])}</b>\n"
        f"Ngân hàng: {html.escape(order['bank_id'])} • STK <code>{html.escape(order['bank_account'])}</code>\n"
        f"Chủ tài khoản: {html.escape(order['bank_account_name'])}\n\n"
        f"<b>Nội dung CK bắt buộc: <code>{order['code']}</code></b>\n"
        "Quét QR rồi chuyển đúng số tiền và nội dung. Hệ thống tự cấp License Key và gửi lại "
        f"ngay tại chat này sau khi tiền về (đơn hết hạn sau {get_order_ttl_minutes()} phút)."
    )
    # Tự render PNG trên server: ảnh VietQR dạng URL của img.vietqr.io giờ chỉ trả SVG nên Telegram không nhận.
    qr_png = qr_png_bytes(order["amount"], order["code"])
    await update.message.reply_photo(
        photo=InputFile(io.BytesIO(qr_png), filename=f"vietqr-{order['code']}.png"),
        caption=caption,
        parse_mode=ParseMode.HTML,
    )


async def cmd_donhang(update: Update, context: ContextTypes.DEFAULT_TYPE):
    user = update.effective_user
    if not context.args:
        await update.message.reply_text(
            "Cú pháp: <code>/donhang FOCAXXXXXX</code>", parse_mode=ParseMode.HTML
        )
        return

    code = context.args[0].strip().upper()
    order = get_order(code)
    if not order:
        await update.message.reply_text("Không tìm thấy đơn hàng này.")
        return

    is_admin = bool(user) and user.id in ADMIN_IDS
    is_owner = bool(user) and order["tg_chat_id"] == user.id
    if not (is_admin or is_owner):
        await update.message.reply_text("Đơn này không thuộc tài khoản của bạn.")
        return

    if order["status"] == "paid" and order["license_key"]:
        await update.message.reply_text(
            f"✅ Đơn <code>{html.escape(code)}</code> đã thanh toán.\n"
            f"🔑 License Key: <code>{html.escape(order['license_key'])}</code>",
            parse_mode=ParseMode.HTML,
        )
        return

    await update.message.reply_text(
        f"Đơn <code>{html.escape(code)}</code> đang ở trạng thái <b>{order['status']}</b>.\n"
        f"Số tiền cần chuyển: <b>{format_price(order['amount'])}</b> với nội dung "
        f"<code>{html.escape(code)}</code>. Đơn hết hạn lúc {order['expires_at'][:19]} UTC.",
        parse_mode=ParseMode.HTML,
    )


def main() -> None:
    token = get_telegram_bot_token()
    if not token or token == "YOUR_TELEGRAM_BOT_TOKEN_HERE":
        print("[LỖI] Vui lòng điền TELEGRAM_BOT_TOKEN trong file .env trước khi chạy bot.")
        sys.exit(1)

    init_db()
    app = ApplicationBuilder().token(token).build()
    app.add_handler(CommandHandler(["start", "help"], cmd_start))
    app.add_handler(CommandHandler("create", cmd_create))
    app.add_handler(CommandHandler("info", cmd_info))
    app.add_handler(CommandHandler("reset", cmd_reset))
    app.add_handler(CommandHandler("extend", cmd_extend))
    app.add_handler(CommandHandler("ban", cmd_ban))
    app.add_handler(CommandHandler("unban", cmd_unban))
    app.add_handler(CommandHandler("list", cmd_list))
    app.add_handler(CommandHandler("stats", cmd_stats))
    app.add_handler(CommandHandler("logs", cmd_logs))
    app.add_handler(CommandHandler("config", cmd_config))
    app.add_handler(CommandHandler("setpkg", cmd_setpkg))
    app.add_handler(CommandHandler("setwatch", cmd_setwatch))
    app.add_handler(CommandHandler("setrewards", cmd_setrewards))
    app.add_handler(CommandHandler("setads", cmd_setads))
    app.add_handler(CommandHandler("mua", cmd_mua))
    app.add_handler(CommandHandler(["donhang", "order"], cmd_donhang))

    print("Focalors Telegram Bot đang chạy...")
    app.run_polling()


if __name__ == "__main__":
    main()
