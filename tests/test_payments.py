"""Kiểm thử luồng thanh toán VietQR: tạo đơn, webhook đối soát, tự cấp License Key."""

import importlib

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path, monkeypatch):
    db_file = tmp_path / "pay_licenses.db"
    monkeypatch.setenv("DB_PATH", str(db_file))
    monkeypatch.setenv("ADMIN_SECRET", "TEST_ADMIN_SECRET")
    monkeypatch.setenv("HMAC_SECRET", "TEST_HMAC_SECRET")
    monkeypatch.setenv("BANK_ID", "970436")
    monkeypatch.setenv("BANK_ACCOUNT", "0123456789")
    monkeypatch.setenv("BANK_ACCOUNT_NAME", "NGUYEN VAN A")
    monkeypatch.setenv("SEPAY_WEBHOOK_API_KEY", "TEST_SEPAY_KEY")
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "YOUR_TELEGRAM_BOT_TOKEN_HERE")

    import server.database as db_mod
    import server.main as main_mod

    db_mod.init_db(str(db_file))
    importlib.reload(main_mod)
    return TestClient(main_mod.app)


SEPAY_HDR = {"Authorization": "Apikey TEST_SEPAY_KEY"}


def test_crc16_ccitt_reference_vector():
    """CRC-16/CCITT-FALSE của "123456789" theo chuẩn phải ra 0x29B1."""
    from server.payments import crc16_ccitt

    assert crc16_ccitt("123456789") == "29B1"


def _sepay(txn_id, amount, content, transfer_type="in"):
    return {
        "id": txn_id,
        "gateway": "Vietcombank",
        "transferType": transfer_type,
        "transferAmount": amount,
        "content": content,
        "referenceCode": f"REF{txn_id}",
    }


def test_vietqr_order_and_settlement(client):
    from server.security import verify_signed_response

    plans = client.get("/api/plans").json()["plans"]
    assert plans and plans[0]["id"] == "thuong"
    assert plans[0]["tier"] == "std"
    assert any(p["id"] == "pro" and p["tier"] == "pro" for p in plans)

    created = client.post(
        "/api/orders", json={"plan_id": "thuong", "tg_chat_id": 777, "buyer_name": "khach"}
    ).json()
    code = created["code"]
    assert code.startswith("FOCA")
    assert created["amount"] == 5000
    assert created["tier"] == "std"
    assert created["qr_url"].startswith("data:image/png;base64,")
    assert code in created["qr_payload"]
    assert created["qr_payload"][:-4].endswith("6304")

    # Webhook sai khóa -> 401, không cấp key
    bad = client.post(
        "/webhook/payment",
        headers={"Authorization": "Apikey SAI_KEY"},
        json=_sepay(9001, 5000, f"CK {code}"),
    )
    assert bad.status_code == 401

    # Chuyển thiếu -> không cấp key, đơn vẫn chờ
    under = client.post("/webhook/payment", headers=SEPAY_HDR, json=_sepay(9002, 2000, f"CK {code}")).json()
    assert under["results"][0]["result"] == "underpaid"
    assert client.get(f"/api/orders/{code}").json()["status"] == "pending"

    # Chuyển đúng -> paid + key dùng được ngay
    ok = client.post("/webhook/payment", headers=SEPAY_HDR, json=_sepay(9003, 5000, f"MB CK {code} 12345")).json()
    assert ok["paid"] == 1
    order = client.get(f"/api/orders/{code}").json()
    assert order["status"] == "paid"
    license_key = order["license_key"]
    assert license_key

    verify = client.post(
        "/api/verify", json={"key": license_key, "hwid": "DEVICE-PAY-1", "version": "1.2.0"}
    ).json()
    assert verify["valid"] is True
    assert verify["tier"] == "std"
    assert verify_signed_response(verify, secret="TEST_HMAC_SECRET") is True

    # Gửi lại cùng giao dịch (cổng retry) -> duplicate, không tạo thêm key
    replay = client.post("/webhook/payment", headers=SEPAY_HDR, json=_sepay(9003, 5000, f"MB CK {code}")).json()
    assert replay["results"][0]["result"] == "duplicate"
    assert client.get(f"/api/orders/{code}").json()["license_key"] == license_key

    # Nội dung không chứa mã đơn -> unknown_order
    unknown = client.post("/webhook/payment", headers=SEPAY_HDR, json=_sepay(9004, 5000, "chuyen tien linh tinh")).json()
    assert unknown["results"][0]["result"] == "unknown_order"

    # Giao dịch tiền ra (transferType=out) bị bỏ qua
    outgoing = client.post("/webhook/payment", headers=SEPAY_HDR, json=_sepay(9005, 5000, f"CK {code}", "out")).json()
    assert outgoing["processed"] == 0

    # Admin xem được danh sách đơn
    orders = client.get("/admin/orders", headers={"X-Admin-Secret": "TEST_ADMIN_SECRET"}).json()
    assert any(o["code"] == code for o in orders)


def test_casso_webhook_multi_transaction(client):
    created = client.post("/api/orders", json={"plan_id": "pro", "tg_chat_id": 888}).json()
    code = created["code"]
    assert created["tier"] == "pro"

    payload = {
        "error": 0,
        "data": [
            {"tid": "C-1", "amount": 1000, "description": "khong lien quan"},
            {"tid": "C-2", "amount": 5000, "description": f"CK {code}"},
        ],
    }
    res = client.post(
        "/webhook/payment?provider=casso",
        headers={"Secure-Token": "casso-token"},
        json=payload,
    )
    assert res.status_code == 503  # chưa cấu hình CASSO_SECURE_TOKEN

    import os

    os.environ["CASSO_SECURE_TOKEN"] = "casso-token"
    try:
        res = client.post(
            "/webhook/payment?provider=casso",
            headers={"Secure-Token": "casso-token"},
            json=payload,
        )
        assert res.status_code == 200
        assert res.json()["paid"] == 1
        assert client.get(f"/api/orders/{code}").json()["status"] == "paid"
    finally:
        os.environ.pop("CASSO_SECURE_TOKEN", None)
