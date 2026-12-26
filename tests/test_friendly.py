"""Kiểm thử module Friendly: đồng thuận, quyền riêng tư, thu hồi, hết hạn, dữ liệu cũ, mất mạng."""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

API = "/api/friendly"


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat()


def now() -> datetime:
    return datetime.now(timezone.utc)


@pytest.fixture()
def ctx(monkeypatch):
    from friendly import db as friendly_db
    from friendly import events
    from friendly.ratelimit import limiter

    friendly_db.reset_for_tests()
    monkeypatch.setenv("FRIENDLY_MONGODB_URI", "mongomock://localhost")
    monkeypatch.setenv("FRIENDLY_MONGODB_DB", uuid.uuid4().hex)
    limiter.reset()
    events.reset()
    import server.main as main_mod

    client = TestClient(main_mod.app)
    yield client, friendly_db.get_db()
    friendly_db.reset_for_tests()


def register(client, username, name=None):
    res = client.post(
        f"{API}/auth/register",
        json={"username": username, "display_name": name or username.title(), "password": "secret123"},
    )
    assert res.status_code == 200, res.text
    data = res.json()
    return {"Authorization": "Bearer " + data["token"]}, data["user"], data["token"]


def make_friends(client, requester, target, hours=24):
    """requester gửi lời mời qua mã của target; target đồng ý."""
    code = client.get(f"{API}/invite", headers=target).json()["code"]
    res = client.post(f"{API}/requests", headers=requester, json={"code": code})
    assert res.status_code == 200, res.text
    link_id = res.json()["link_id"]
    accept = client.post(f"{API}/requests/{link_id}/accept", headers=target, json={"hours": hours})
    assert accept.status_code == 200, accept.text
    return link_id


def friend_entry(client, headers, link_id):
    res = client.get(f"{API}/friends/{link_id}", headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def test_auth_profile_and_logout(ctx):
    client, _ = ctx
    headers, user, token = register(client, "alice", "Alice")
    assert user["username"] == "alice"
    assert user["share_duration_hours"] == 24
    assert user["share_paused"] is False

    # Trùng tên đăng nhập
    dup = client.post(f"{API}/auth/register", json={"username": "ALICE", "password": "secret123"})
    assert dup.status_code == 409

    # Dữ liệu không hợp lệ bị từ chối
    assert client.post(f"{API}/auth/register", json={"username": "ab", "password": "secret123"}).status_code == 422
    assert client.post(f"{API}/auth/register", json={"username": "bob", "password": "123"}).status_code == 422

    # Sai mật khẩu
    bad = client.post(f"{API}/auth/login", json={"username": "alice", "password": "wrong-pass"})
    assert bad.status_code == 401

    # Đăng nhập đúng
    ok = client.post(f"{API}/auth/login", json={"username": "alice", "password": "secret123"})
    assert ok.status_code == 200
    assert ok.json()["user"]["id"] == user["id"]

    # Bắt buộc token
    assert client.get(f"{API}/me").status_code == 401
    assert client.get(f"{API}/me", headers={"Authorization": "Bearer sai-token"}).status_code == 401

    # Cập nhật hồ sơ + tạm dừng + thời hạn
    upd = client.patch(
        f"{API}/me",
        headers=headers,
        json={"display_name": "Alice Nguyễn", "share_paused": True, "share_duration_hours": 8},
    )
    assert upd.status_code == 200
    body = upd.json()
    assert body["display_name"] == "Alice Nguyễn"
    assert body["share_paused"] is True
    assert body["share_duration_hours"] == 8
    assert client.patch(f"{API}/me", headers=headers, json={"display_name": "   "}).status_code == 400

    # Đăng xuất thu hồi token
    assert client.post(f"{API}/auth/logout", headers=headers).status_code == 200
    assert client.get(f"{API}/me", headers=headers).status_code == 401


def test_invite_code_qr_and_self_request(ctx):
    client, _ = ctx
    alice, _, _ = register(client, "alice", "Alice")

    first = client.get(f"{API}/invite", headers=alice)
    assert first.status_code == 200
    inv = first.json()
    assert len(inv["code"]) == 6 and inv["code"].isdigit()
    assert inv["qr_url"].startswith("data:image/png;base64,")
    assert inv["code"] in inv["qr_payload"]
    assert client.get(f"{API}/invite", headers=alice).json()["code"] == inv["code"]

    # Không thể dùng mã của chính mình
    self_req = client.post(f"{API}/requests", headers=alice, json={"code": inv["code"]})
    assert self_req.status_code == 400

    # Tạo mã mới thì mã cũ mất hiệu lực
    regen = client.post(f"{API}/invite/regenerate", headers=alice).json()
    assert regen["code"] != inv["code"]
    bob, _, _ = register(client, "bob", "Bob")
    old = client.post(f"{API}/requests", headers=bob, json={"code": inv["code"]})
    assert old.status_code == 404
    # Mã sai định dạng
    assert client.post(f"{API}/requests", headers=bob, json={"code": "12345"}).status_code == 400


def test_consent_accept_decline_and_permissions(ctx):
    client, _ = ctx
    alice, alice_u, _ = register(client, "alice", "Alice")
    bob, beard, _ = register(client, "bob", "Bob")
    carol, _, _ = register(client, "carol", "Carol")

    code = client.get(f"{API}/invite", headers=alice).json()["code"]

    # Bob gửi lời mời -> chờ Alice đồng ý
    sent = client.post(f"{API}/requests", headers=bob, json={"code": code})
    assert sent.status_code == 200
    assert sent.json()["status"] == "pending"
    link_id = sent.json()["link_id"]

    # Gửi trùng khi đang chờ -> 409
    assert client.post(f"{API}/requests", headers=bob, json={"code": code}).status_code == 409

    # Chưa đồng ý thì chưa là bạn bè
    assert client.get(f"{API}/friends", headers=alice).json()["friends"] == []
    assert client.get(f"{API}/friends", headers=bob).json()["friends"] == []

    # Alice thấy lời mời đến; Bob thấy lời mời đã gửi
    alice_reqs = client.get(f"{API}/requests", headers=alice).json()
    assert len(alice_reqs["incoming"]) == 1
    assert alice_reqs["incoming"][0]["user"]["id"] == beard["id"]
    bob_reqs = client.get(f"{API}/requests", headers=bob).json()
    assert len(bob_reqs["outgoing"]) == 1

    # Chỉ người nhận mới được phản hồi
    assert client.post(f"{API}/requests/{link_id}/accept", headers=bob, json={}).status_code == 403
    assert client.post(f"{API}/requests/{link_id}/accept", headers=carol, json={}).status_code == 403
    assert client.post(f"{API}/requests/{link_id}/decline", headers=carol).status_code == 403

    # Alice từ chối
    declined = client.post(f"{API}/requests/{link_id}/decline", headers=alice)
    assert declined.status_code == 200 and declined.json()["status"] == "declined"
    assert client.get(f"{API}/friends", headers=alice).json()["friends"] == []
    # Phản hồi lại lời mời đã xử lý -> 409
    assert client.post(f"{API}/requests/{link_id}/accept", headers=alice, json={}).status_code == 409

    # Bob gửi lại -> Alice đồng ý với thời hạn 8 giờ
    again = client.post(f"{API}/requests", headers=bob, json={"code": code}).json()
    assert client.post(f"{API}/requests/{again['link_id']}/accept", headers=alice, json={"hours": 8}).status_code == 200

    a_view = friend_entry(client, alice, again["link_id"])
    b_view = friend_entry(client, bob, again["link_id"])
    assert a_view["user"]["id"] == beard["id"]
    assert b_view["user"]["id"] == alice_u["id"]
    for view in (a_view, b_view):
        assert view["sharing"]["i_share"] is True
        assert view["sharing"]["they_share"] is True
        assert view["sharing"]["expired"] is False
        assert view["sharing"]["seconds_left"] > 7 * 3600
    # Đã là bạn bè thì không gửi lời mời lại được
    assert client.post(f"{API}/requests", headers=bob, json={"code": code}).status_code == 409
    # Người ngoài không xem được chi tiết liên kết
    assert client.get(f"{API}/friends/{again['link_id']}", headers=carol).status_code == 404


def test_reciprocal_requests_auto_accept(ctx):
    client, _ = ctx
    alice, alice_u, _ = register(client, "alice", "Alice")
    bob, bob_u, _ = register(client, "bob", "Bob")
    alice_code = client.get(f"{API}/invite", headers=alice).json()["code"]
    bob_code = client.get(f"{API}/invite", headers=bob).json()["code"]

    first = client.post(f"{API}/requests", headers=bob, json={"code": alice_code}).json()
    assert first["status"] == "pending"
    second = client.post(f"{API}/requests", headers=alice, json={"code": bob_code})
    assert second.status_code == 200
    assert second.json()["status"] == "accepted"
    assert len(client.get(f"{API}/friends", headers=alice).json()["friends"]) == 1
    assert len(client.get(f"{API}/friends", headers=bob).json()["friends"]) == 1


def test_location_sharing_privacy_pause_and_revoke(ctx):
    client, _ = ctx
    alice, alice_u, _ = register(client, "alice", "Alice")
    bob, bob_u, _ = register(client, "bob", "Bob")
    carol, _, _ = register(client, "carol", "Carol")

    link_id = make_friends(client, bob, alice)  # Bob gửi lời mời, Alice đồng ý

    # Alice và Bob cập nhật vị trí
    alice_loc = client.post(
        f"{API}/location",
        headers=alice,
        json={"lat": 21.0285, "lng": 105.8542, "accuracy": 12.5},
    )
    assert alice_loc.status_code == 200
    bob_loc = client.post(f"{API}/location", headers=bob, json={"lat": 10.7769, "lng": 106.7009})
    assert bob_loc.status_code == 200

    # Bob thấy vị trí của Alice
    bob_view = friend_entry(client, bob, link_id)
    assert bob_view["sharing"]["they_share"] is True
    assert bob_view["location"]["lat"] == pytest.approx(21.0285)
    assert bob_view["location"]["lng"] == pytest.approx(105.8542)
    assert bob_view["location"]["accuracy"] == pytest.approx(12.5)
    assert bob_view["location"]["stale"] is False
    # Alice thấy vị trí của Bob
    alice_view = friend_entry(client, alice, link_id)
    assert alice_view["location"]["lat"] == pytest.approx(10.7769)

    # Người ngoài (Carol) không thấy gì và không truy cập được
    assert client.get(f"{API}/friends", headers=carol).json()["friends"] == []
    assert client.get(f"{API}/friends/{link_id}", headers=carol).status_code == 404
    assert client.post(f"{API}/friends/{link_id}/share", headers=carol, json={"enabled": False}).status_code == 404
    assert client.delete(f"{API}/friends/{link_id}", headers=carol).status_code == 404
    assert client.post(f"{API}/location", json={"lat": 1, "lng": 2}).status_code == 401

    # Alice tạm dừng chia sẻ với Bob -> Bob không còn thấy vị trí của Alice ngay lập tức
    pause = client.post(f"{API}/friends/{link_id}/share", headers=alice, json={"enabled": False})
    assert pause.status_code == 200
    bob_view = friend_entry(client, bob, link_id)
    assert bob_view["sharing"]["they_share"] is False
    assert bob_view["location"] is None
    # Chiều còn lại (Bob -> Alice) vẫn hoạt động
    alice_view = friend_entry(client, alice, link_id)
    assert alice_view["sharing"]["i_share"] is False
    assert alice_view["location"]["lat"] == pytest.approx(10.7769)

    # Alice chia sẻ lại -> Bob thấy lại vị trí
    resume = client.post(f"{API}/friends/{link_id}/share", headers=alice, json={"enabled": True, "hours": 24})
    assert resume.status_code == 200
    assert friend_entry(client, bob, link_id)["location"]["lat"] == pytest.approx(21.0285)

    # Alice tạm dừng TOÀN BỘ -> Bob không thấy vị trí
    client.patch(f"{API}/me", headers=alice, json={"share_paused": True})
    bob_view = friend_entry(client, bob, link_id)
    assert bob_view["sharing"]["they_share"] is False
    assert bob_view["sharing"]["they_paused_global"] is True
    assert bob_view["location"] is None
    # Khi đang tạm dừng toàn bộ thì không bật chia sẻ lẻ được
    blocked = client.post(f"{API}/friends/{link_id}/share", headers=alice, json={"enabled": True})
    assert blocked.status_code == 409

    # Bật lại toàn bộ -> vị trí hiện lại
    client.patch(f"{API}/me", headers=alice, json={"share_paused": False})
    assert friend_entry(client, bob, link_id)["location"] is not None

    # Xoá bạn -> thu hồi cả hai chiều ngay lập tức
    removed = client.delete(f"{API}/friends/{link_id}", headers=bob)
    assert removed.status_code == 200
    assert client.get(f"{API}/friends", headers=alice).json()["friends"] == []
    assert client.get(f"{API}/friends", headers=bob).json()["friends"] == []
    assert client.get(f"{API}/friends/{link_id}", headers=alice).status_code == 404


def test_share_expiry_and_extend(ctx):
    client, mongo_db = ctx
    alice, _, _ = register(client, "alice", "Alice")
    bob, _, _ = register(client, "bob", "Bob")
    link_id = make_friends(client, bob, alice, hours=1)
    client.post(f"{API}/location", headers=alice, json={"lat": 21.0, "lng": 105.8})
    client.post(f"{API}/location", headers=bob, json={"lat": 10.7, "lng": 106.7})
    assert friend_entry(client, bob, link_id)["location"] is not None

    # Giả lập thời gian chia sẻ đã hết hạn
    mongo_db.links.update_one(
        {"_id": link_id}, {"$set": {"expires_at": iso(now() - timedelta(minutes=5))}}
    )

    bob_view = friend_entry(client, bob, link_id)
    assert bob_view["sharing"]["expired"] is True
    assert bob_view["sharing"]["they_share"] is False
    assert bob_view["sharing"]["i_share"] is False
    assert bob_view["sharing"]["seconds_left"] == 0
    assert bob_view["location"] is None
    # Vẫn là bạn bè, chỉ chia sẻ hết hạn
    assert len(client.get(f"{API}/friends", headers=bob).json()["friends"]) == 1

    # Gia hạn (chia sẻ lại) -> hoạt động trở lại
    extended = client.post(f"{API}/friends/{link_id}/share", headers=bob, json={"enabled": True, "hours": 24})
    assert extended.status_code == 200
    bob_view = friend_entry(client, bob, link_id)
    assert bob_view["sharing"]["expired"] is False
    assert bob_view["sharing"]["i_share"] is True
    assert bob_view["location"]["lat"] == pytest.approx(21.0)


def test_single_latest_location_no_history_and_stale(ctx):
    client, mongo_db = ctx
    alice, _, _ = register(client, "alice", "Alice")
    bob, _, _ = register(client, "bob", "Bob")
    link_id = make_friends(client, bob, alice, hours=24)

    old_capture = iso(now() - timedelta(minutes=15))
    new_capture = iso(now() - timedelta(seconds=10))

    # Vị trí cũ (gửi bù sau khi mất mạng) của Alice
    r_old = client.post(f"{API}/location", headers=alice, json={"lat": 10.0, "lng": 106.0, "captured_at": old_capture})
    assert r_old.status_code == 200
    assert r_old.json()["location"]["stale"] is True
    assert r_old.json()["location"]["age_seconds"] >= 600

    # Bob thấy cờ dữ liệu cũ
    bob_view = friend_entry(client, bob, link_id)
    assert bob_view["location"]["stale"] is True

    # Vị trí mới hơn ghi đè
    r_new = client.post(f"{API}/location", headers=alice, json={"lat": 21.0285, "lng": 105.8542, "captured_at": new_capture})
    assert r_new.status_code == 200 and r_new.json()["ignored"] is False
    assert r_new.json()["location"]["stale"] is False

    # Vị trí cũ hơn gửi đến muộn bị bỏ qua, không ghi đè vị trí mới
    r_late = client.post(f"{API}/location", headers=alice, json={"lat": 10.0, "lng": 106.0, "captured_at": old_capture})
    assert r_late.status_code == 200
    assert r_late.json()["ignored"] is True
    assert r_late.json()["location"]["lat"] == pytest.approx(21.0285)

    # Chỉ có duy nhất 1 bản ghi vị trí cho Alice (không lưu lịch sử)
    alice_id = alice_uid(client, alice)
    assert mongo_db.locations.count_documents({"_id": alice_id}) == 1
    assert mongo_db.locations.find_one({"_id": alice_id})["lat"] == pytest.approx(21.0285)

    # Toạ độ sai / thời điểm tương lai bị từ chối
    assert client.post(f"{API}/location", headers=alice, json={"lat": 91, "lng": 0}).status_code == 422
    assert client.post(f"{API}/location", headers=alice, json={"lat": 0, "lng": 181}).status_code == 422
    future = iso(now() + timedelta(minutes=30))
    assert client.post(f"{API}/location", headers=alice, json={"lat": 0, "lng": 0, "captured_at": future}).status_code == 400
    assert client.post(f"{API}/location", headers=alice, json={"lat": 0, "lng": 0, "captured_at": "abc"}).status_code == 400


def alice_uid(client, headers):
    return client.get(f"{API}/me", headers=headers).json()["id"]


def test_change_password_and_logout_all(ctx):
    client, _ = ctx
    alice, _, token_a = register(client, "alice", "Alice")
    # Đăng nhập trên thiết bị thứ hai
    second = client.post(f"{API}/auth/login", json={"username": "alice", "password": "secret123"})
    assert second.status_code == 200
    token_b = second.json()["token"]
    headers_b = {"Authorization": "Bearer " + token_b}

    # Sai mật khẩu hiện tại -> 400
    wrong = client.post(
        f"{API}/auth/change-password",
        headers=alice,
        json={"current_password": "sai-mat-khau", "new_password": "newsecret123"},
    )
    assert wrong.status_code == 400

    # Mật khẩu mới quá ngắn -> 422
    short = client.post(
        f"{API}/auth/change-password",
        headers=alice,
        json={"current_password": "secret123", "new_password": "123"},
    )
    assert short.status_code == 422

    # Đổi mật khẩu thành công: mọi phiên cũ bị thu hồi, trả token mới
    changed = client.post(
        f"{API}/auth/change-password",
        headers=alice,
        json={"current_password": "secret123", "new_password": "newsecret123"},
    )
    assert changed.status_code == 200, changed.text
    new_token = changed.json()["token"]
    assert new_token and new_token not in (token_a, token_b)
    new_headers = {"Authorization": "Bearer " + new_token}
    assert client.get(f"{API}/me", headers=alice).status_code == 401
    assert client.get(f"{API}/me", headers=headers_b).status_code == 401
    assert client.get(f"{API}/me", headers=new_headers).status_code == 200
    # Mật khẩu cũ không còn đăng nhập được
    assert client.post(f"{API}/auth/login", json={"username": "alice", "password": "secret123"}).status_code == 401
    assert client.post(f"{API}/auth/login", json={"username": "alice", "password": "newsecret123"}).status_code == 200

    # Đăng xuất mọi thiết bị
    login2 = client.post(f"{API}/auth/login", json={"username": "alice", "password": "newsecret123"})
    headers_c = {"Authorization": "Bearer " + login2.json()["token"]}
    assert client.post(f"{API}/auth/logout-all", headers=new_headers).status_code == 200
    assert client.get(f"{API}/me", headers=new_headers).status_code == 401
    assert client.get(f"{API}/me", headers=headers_c).status_code == 401


def test_rate_limit_and_realtime_events(ctx):
    client, _ = ctx
    from friendly import events

    # Chưa đăng nhập không mở được kênh realtime
    assert client.get(f"{API}/events").status_code == 401
    assert client.get(f"{API}/events?token=sai-token").status_code == 401

    alice, alice_u, _ = register(client, "alice", "Alice")
    bob, _, _ = register(client, "bob", "Bob")

    # Gửi lời mời làm tăng phiên bản sự kiện của cả hai người
    before_a = events.version(alice_u["id"])
    code = client.get(f"{API}/invite", headers=bob).json()["code"]
    sent = client.post(f"{API}/requests", headers=alice, json={"code": code})
    assert sent.status_code == 200
    assert events.version(alice_u["id"]) > before_a

    # Giới hạn tần suất: sau 20 lần đăng nhập sai trong 5 phút -> 429
    last = None
    for _ in range(21):
        last = client.post(f"{API}/auth/login", json={"username": "alice", "password": "wrong"})
    assert last.status_code == 429
    assert "Retry-After" in last.headers
    assert isinstance(last.json()["detail"], str)


def test_web_page_and_assets_served(ctx):
    client, _ = ctx
    page = client.get("/friendly")
    assert page.status_code == 200
    assert "Friendly" in page.text
    assert client.get("/friendly-assets/app.js").status_code == 200
    assert client.get("/friendly-assets/styles.css").status_code == 200
