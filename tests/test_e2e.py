"""Bộ kiểm thử End-to-End 8 kịch bản cho Auto Core FastAPI Server & HMAC-SHA256."""

import importlib
import time

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path, monkeypatch):
    db_file = tmp_path / "test_licenses.db"
    monkeypatch.setenv("DB_PATH", str(db_file))
    monkeypatch.setenv("ADMIN_SECRET", "TEST_ADMIN_SECRET")
    monkeypatch.setenv("HMAC_SECRET", "TEST_HMAC_SECRET")

    import server.database as db_mod
    import server.main as main_mod

    db_mod.init_db(str(db_file))
    importlib.reload(main_mod)
    return TestClient(main_mod.app)


ADMIN_HDR = {"X-Admin-Secret": "TEST_ADMIN_SECRET"}


def test_full_lifecycle_8_scenarios(client):
    from server.security import sign_response, verify_signed_response

    # 1. Từ chối khi sai X-Admin-Secret & tạo key thành công khi đúng secret
    bad_res = client.post(
        "/admin/create-key",
        headers={"X-Admin-Secret": "WRONG"},
        json={"days": 7, "count": 1, "prefix": "E2E", "note": "Test"},
    )
    assert bad_res.status_code == 403

    create_res = client.post(
        "/admin/create-key",
        headers=ADMIN_HDR,
        json={"days": 7, "count": 1, "prefix": "E2E", "note": "Khách A"},
    )
    assert create_res.status_code == 200
    key = create_res.json()["created"][0]
    assert key.startswith("E2E-")

    # 2. Máy A kích hoạt lần đầu -> gắn HWID + chữ ký HMAC hợp lệ (kèm Unicode tiếng Việt)
    a_res = client.post(
        "/api/verify",
        json={"key": key, "hwid": "DEVICE-A-001", "version": "1.2.0"},
    )
    assert a_res.status_code == 200
    a_data = a_res.json()
    assert a_data["valid"] is True
    assert "Nhận xu" in a_data["config"]["rewardTexts"]
    assert verify_signed_response(a_data, secret="TEST_HMAC_SECRET") is True

    # 3. Máy B dùng chung key -> bị từ chối
    b_res = client.post(
        "/api/verify",
        json={"key": key, "hwid": "DEVICE-B-002", "version": "1.2.0"},
    ).json()
    assert b_res["valid"] is False
    assert verify_signed_response(b_res, secret="TEST_HMAC_SECRET") is True

    # 4. Giả mạo gói tin (valid: False -> True) -> verify_signed_response trả về False
    tampered = dict(b_res)
    tampered["valid"] = True
    assert verify_signed_response(tampered, secret="TEST_HMAC_SECRET") is False

    # 5. Giả mạo timestamp lệch > 300s -> chống replay attack
    stale_payload = sign_response(
        {"valid": True, "message": "Nhận xu"},
        secret="TEST_HMAC_SECRET",
        ts_override=int(time.time()) - 600,
    )
    assert verify_signed_response(stale_payload, secret="TEST_HMAC_SECRET") is False

    # 6. Admin Reset HWID -> Máy B đăng nhập thành công
    rst = client.post("/admin/reset-hwid", headers=ADMIN_HDR, json={"key": key})
    assert rst.status_code == 200
    b_retry = client.post(
        "/api/verify",
        json={"key": key, "hwid": "DEVICE-B-002", "version": "1.2.0"},
    ).json()
    assert b_retry["valid"] is True

    # 7. Admin BAN key -> /api/heartbeat lập tức trả về valid=False
    hb_ok = client.post("/api/heartbeat", json={"key": key, "hwid": "DEVICE-B-002"}).json()
    assert hb_ok["valid"] is True

    ban = client.post(
        "/admin/set-status", headers=ADMIN_HDR, json={"key": key, "active": False}
    )
    assert ban.status_code == 200
    hb_ban = client.post("/api/heartbeat", json={"key": key, "hwid": "DEVICE-B-002"}).json()
    assert hb_ban["valid"] is False
    assert verify_signed_response(hb_ban, secret="TEST_HMAC_SECRET") is True

    # 8. Cập nhật Remote Config -> /api/verify trả về cấu hình mới nhất
    client.post("/admin/set-status", headers=ADMIN_HDR, json={"key": key, "active": True})
    new_cfg = {
        "targetPackage": "com.example.shortapp",
        "minWatchMs": 4000,
        "maxWatchMs": 9000,
        "rewardIds": ["btn_gold"],
        "rewardTexts": ["Nhận thưởng ngay", "Mở rương vàng"],
        "closeAdIds": ["iv_skip"],
        "closeAdTexts": ["Bỏ qua quảng cáo", "Đóng"],
    }
    upd = client.put("/admin/config", headers=ADMIN_HDR, json=new_cfg)
    assert upd.status_code == 200
    v_after = client.post(
        "/api/verify", json={"key": key, "hwid": "DEVICE-B-002", "version": "1.2.0"}
    ).json()
    assert v_after["valid"] is True
    assert v_after["config"]["targetPackage"] == "com.example.shortapp"
    assert v_after["config"]["rewardTexts"] == ["Nhận thưởng ngay", "Mở rương vàng"]
    assert verify_signed_response(v_after, secret="TEST_HMAC_SECRET") is True
