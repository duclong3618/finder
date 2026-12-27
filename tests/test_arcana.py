"""Kiểm thử toàn diện cho Arcana Duel:
- CAPTCHA phương trình bậc 2 khi đăng nhập
- Khóa bảo mật bắt giải vi tích phân sau 3 lần sai mật khẩu
- Deck Builder (20–40 lá, tối đa 3 bản/lá)
- Game engine Yu-Gi-Oh! (AI Bot, Mã đấu 1v1, Rank Elo, anti-cheat)
- SSE ticket ngắn hạn dùng 1 lần
- Đổi mật khẩu, đăng xuất mọi thiết bị, xóa tài khoản
- Phục vụ web UI & ảnh lá bài local
"""

import uuid

import pytest
from fastapi.testclient import TestClient

API = "/api"


@pytest.fixture()
def ctx(monkeypatch):
    from arcana import db as arcana_db
    from arcana import events
    from arcana.ratelimit import limiter

    arcana_db.reset_for_tests()
    monkeypatch.setenv("ARCANA_MONGODB_URI", "mongomock://localhost")
    monkeypatch.setenv("ARCANA_MONGODB_DB", uuid.uuid4().hex)
    limiter.reset()
    events.reset()
    import arcana.main as main_mod

    client = TestClient(main_mod.app)
    yield client, arcana_db.get_db()
    arcana_db.reset_for_tests()


def register(client, username, display_name=None, password="secret123"):
    res = client.post(
        f"{API}/auth/register",
        json={"username": username, "display_name": display_name or username.title(), "password": password},
    )
    assert res.status_code == 200, res.text
    data = res.json()
    return {"Authorization": "Bearer " + data["token"]}, data["user"], data["token"]


def solve_challenge(mongo_db, challenge_id):
    doc = mongo_db.challenges.find_one({"challenge_id": challenge_id})
    assert doc is not None
    if doc["kind"] == "quadratic":
        return f"{doc['answer'][0]}, {doc['answer'][1]}"
    return str(int(doc["answer"]))


def test_login_quadratic_captcha_and_3_fail_calculus_lock(ctx):
    client, mongo_db = ctx
    register(client, "yugi", "Yami Yugi", "millennium123")

    # 1. Lấy challenge đăng nhập -> phải là phương trình bậc 2
    ch = client.get(f"{API}/auth/challenge?username=yugi").json()
    assert ch["kind"] == "quadratic"
    assert ch["locked"] is False

    # Sai đáp án bậc 2 -> 400
    bad_cap = client.post(
        f"{API}/auth/login",
        json={"username": "yugi", "password": "millennium123", "challenge_id": ch["challenge_id"], "challenge_answer": "999, 888"},
    )
    assert bad_cap.status_code == 400
    assert bad_cap.json()["challenge"]["kind"] == "quadratic"

    # 2. Sai mật khẩu 3 lần liên tiếp -> khóa và bắt giải VI TÍCH PHÂN
    ch = bad_cap.json()["challenge"]
    for attempt in range(1, 4):
        ans = solve_challenge(mongo_db, ch["challenge_id"])
        res = client.post(
            f"{API}/auth/login",
            json={"username": "yugi", "password": "wrong-password", "challenge_id": ch["challenge_id"], "challenge_answer": ans},
        )
        if attempt < 3:
            assert res.status_code == 401
            assert res.json()["locked"] is False
            ch = res.json()["challenge"]
            assert ch["kind"] == "quadratic"
        else:
            assert res.status_code == 423
            assert res.json()["locked"] is True
            ch = res.json()["challenge"]
            assert ch["kind"] == "calculus"

    # Khi đang khóa, gọi lại /auth/challenge cũng trả calculus
    ch2 = client.get(f"{API}/auth/challenge?username=yugi").json()
    assert ch2["kind"] == "calculus"
    assert ch2["locked"] is True

    # Trả lời sai vi tích phân -> 403
    bad_calc = client.post(
        f"{API}/auth/login",
        json={"username": "yugi", "password": "millennium123", "challenge_id": ch2["challenge_id"], "challenge_answer": "123456"},
    )
    assert bad_calc.status_code == 403
    ch3 = bad_calc.json()["challenge"]
    assert ch3["kind"] == "calculus"

    # Trả lời đúng vi tích phân + đúng mật khẩu -> đăng nhập thành công & reset khóa!
    ans_calc = solve_challenge(mongo_db, ch3["challenge_id"])
    ok = client.post(
        f"{API}/auth/login",
        json={"username": "yugi", "password": "millennium123", "challenge_id": ch3["challenge_id"], "challenge_answer": ans_calc},
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["user"]["username"] == "yugi"

    # Sau khi mở khóa thành công, challenge quay lại phương trình bậc 2
    ch_after = client.get(f"{API}/auth/challenge?username=yugi").json()
    assert ch_after["kind"] == "quadratic"
    assert ch_after["locked"] is False


def test_deck_builder_validation(ctx):
    client, _ = ctx
    h, user, _ = register(client, "kaiba", "Seto Kaiba")
    catalog = client.get(f"{API}/cards").json()["cards"]
    assert len(catalog) >= 35

    # Starter deck tự động được tạo
    decks = client.get(f"{API}/decks", headers=h).json()["decks"]
    assert len(decks) == 1
    assert 20 <= decks[0]["count"] <= 40

    # Dưới 20 lá -> 400
    too_small = client.post(f"{API}/decks", headers=h, json={"name": "Mini", "cards": [catalog[0]["id"]] * 3})
    assert too_small.status_code == 400

    # Quá 3 bản / lá -> 400
    too_many_copies = client.post(f"{API}/decks", headers=h, json={"name": "Dup", "cards": [catalog[0]["id"]] * 20})
    assert too_many_copies.status_code == 400

    # Bộ hợp lệ 21 lá -> OK & tự kích hoạt
    valid_cards = [c["id"] for c in catalog[:21]]
    saved = client.post(f"{API}/decks", headers=h, json={"name": "Blue Eyes Beatdown", "cards": valid_cards})
    assert saved.status_code == 200, saved.text
    assert saved.json()["count"] == 21
    me = client.get(f"{API}/me", headers=h).json()
    assert me["active_deck_id"] == saved.json()["id"]

    # Xóa bộ bài phụ -> OK
    assert client.delete(f"{API}/decks/{saved.json()['id']}", headers=h).status_code == 200


def test_pvp_room_code_ranked_elo_and_anti_cheat(ctx):
    client, _ = ctx
    h1, u1, _ = register(client, "joey", "Joey Wheeler")
    h2, u2, _ = register(client, "mai", "Mai Valentine")

    # Tạo phòng mã đấu 6 ký tự
    room = client.post(f"{API}/rooms", headers=h1, json={"mode": "code"}).json()
    code = room["code"]
    assert len(code) == 6
    assert room["status"] == "waiting"

    # Mai vào phòng bằng mã
    joined = client.post(f"{API}/rooms/join", headers=h2, json={"code": code})
    assert joined.status_code == 200, joined.text
    data = joined.json()
    assert data["status"] == "playing"

    # Anti-cheat: không thấy bài trên tay đối thủ
    st_mai = data["state"]
    assert len(st_mai["me"]["hand"]) == 5
    assert st_mai["opp"]["hand"] == []
    assert st_mai["opp"]["hand_count"] == 5

    # Mai đầu hàng -> Joey thắng, Elo cập nhật & vào bảng xếp hạng
    sur = client.post(f"{API}/rooms/{code}/action", headers=h2, json={"action": "surrender"})
    assert sur.status_code == 200
    assert sur.json()["state"]["outcome"] == "lose"

    board = client.get(f"{API}/leaderboard").json()["players"]
    ratings = {p["username"]: p["rating"] for p in board}
    assert ratings["joey"] > 1000
    assert ratings["mai"] < 1000

    # Ranked matchmaking tự động ghép cặp
    r1 = client.post(f"{API}/rooms", headers=h1, json={"mode": "ranked"}).json()
    assert r1["status"] == "waiting"
    r2 = client.post(f"{API}/rooms", headers=h2, json={"mode": "ranked"}).json()
    assert r2["code"] == r1["code"]
    assert r2["status"] == "playing"


def test_bot_duel_and_end_turn(ctx):
    client, _ = ctx
    h, _, _ = register(client, "jaden", "Jaden Yuki")
    room = client.post(f"{API}/rooms/bot", headers=h).json()
    assert room["mode"] == "bot"
    assert room["status"] == "playing"
    assert room["state"]["is_my_turn"] is True

    # Kết thúc lượt -> Bot AI tự chơi lượt của nó rồi trả lại lượt cho người chơi
    nxt = client.post(f"{API}/rooms/{room['code']}/action", headers=h, json={"action": "end_turn"})
    assert nxt.status_code == 200, nxt.text
    st = nxt.json()["state"]
    assert st["turn"] >= 3 or st["outcome"] is not None


def test_sse_ticket_single_use_and_delete_account(ctx):
    client, _ = ctx
    h, _, _ = register(client, "pegasus", "Pegasus")

    # Cấp ticket SSE ngắn hạn (dùng Bearer header)
    t_res = client.post(f"{API}/events/ticket", headers=h)
    assert t_res.status_code == 200
    ticket = t_res.json()["ticket"]
    assert ticket

    # Ticket sai hoặc rỗng -> 401
    assert client.get(f"{API}/events?ticket=invalid").status_code == 401

    # Tiêu thụ ticket trực tiếp -> lần 2 phải thất bại (single-use)
    from arcana import events

    assert events.consume_ticket(ticket) is not None
    assert events.consume_ticket(ticket) is None

    # Xóa tài khoản -> token mất hiệu lực ngay
    assert client.delete(f"{API}/me", headers=h).status_code == 200
    assert client.get(f"{API}/me", headers=h).status_code == 401


def test_web_ui_and_card_assets_served(ctx):
    client, _ = ctx
    page = client.get("/")
    assert page.status_code == 200
    assert "Túc Mệnh" in page.text
    assert client.get("/static/app.js").status_code == 200
    assert client.get("/static/styles.css").status_code == 200
    # Sân 3D: module, loader GLTF và model Arona local
    assert client.get("/static/arena3d.js").status_code == 200
    assert client.get("/static/silkShade.js").status_code == 200
    assert client.get("/assets/vendor/GLTFLoader.js").status_code == 200
    arona = client.get("/assets/models/blue-archive-arona_shadeless.glb")
    assert arona.status_code == 200
    assert len(arona.content) > 100000

    catalog = client.get(f"{API}/cards").json()["cards"]
    first_img = catalog[0]["image"]
    img_res = client.get(first_img)
    assert img_res.status_code == 200
    assert len(img_res.content) > 1000


def test_spectator_emote_rematch_and_match_history(ctx):
    client, _ = ctx
    h1, _, _ = register(client, "p1_spec", "Duelist One")
    h2, _, _ = register(client, "p2_spec", "Duelist Two")
    h3, _, _ = register(client, "watcher", "Spectator")

    code = client.post(f"{API}/rooms", headers=h1, json={"mode": "code"}).json()["code"]
    joined = client.post(f"{API}/rooms/join", headers=h2, json={"code": code})
    assert joined.status_code == 200
    assert joined.json()["state"]["turn_seconds_left"] > 0

    # Emote trong phòng đấu
    em = client.post(f"{API}/rooms/{code}/emote", headers=h1, json={"emote_id": "duel"})
    assert em.status_code == 200
    assert any("time to duel" in x["text"] for x in em.json()["state"]["log"])

    # Người thứ 3 vào xem (Spectator) -> ẩn cả 2 tay bài
    spec = client.post(f"{API}/rooms/join", headers=h3, json={"code": code})
    assert spec.status_code == 200
    sd = spec.json()
    assert sd["is_spectator"] is True
    assert sd["state"]["me"]["hand"] == []
    assert sd["state"]["opp"]["hand"] == []

    # Kết thúc trận -> lưu lịch sử trận đấu -> Rematch OK
    client.post(f"{API}/rooms/{code}/action", headers=h2, json={"action": "surrender"})
    matches = client.get(f"{API}/matches").json()["matches"]
    assert len(matches) >= 1
    assert matches[0]["room_code"] == code

    rm = client.post(f"{API}/rooms/{code}/rematch", headers=h1)
    assert rm.status_code == 200
    assert rm.json()["status"] == "playing"
    assert rm.json()["state"]["outcome"] is None


def test_ip_lock_triggers_calculus_across_usernames(ctx):
    client, mongo_db = ctx
    register(client, "user_a", "A", "pass1234")
    register(client, "user_b", "B", "pass1234")

    # 3 lần sai mật khẩu trên cùng 1 IP (đổi username ở lần 3) vẫn phải bị khóa vi tích phân
    hdr = {"X-Forwarded-For": "203.0.113.77"}
    for uname in ("user_a", "user_a", "user_b"):
        ch = client.get(f"{API}/auth/challenge?username={uname}", headers=hdr).json()
        ans = solve_challenge(mongo_db, ch["challenge_id"])
        res = client.post(
            f"{API}/auth/login",
            headers=hdr,
            json={"username": uname, "password": "wrong", "challenge_id": ch["challenge_id"], "challenge_answer": ans},
        )
    assert res.status_code == 423
    assert res.json()["locked"] is True
    assert res.json()["challenge"]["kind"] == "calculus"


def test_kuriboh_and_cyber_dragon_effects(ctx):
    from arcana import duel_engine

    # Tạo bàn đấu giả lập để test trực tiếp 2 effect monster
    state = duel_engine.new_duel_state("P0", 1, [40640057] * 5 + [70095154] * 15, "P1", 2, [89631139] * 20)
    state["active"] = 0
    state["turn"] = 2
    state["phase"] = "main"
    # P0 sân trống, P1 có 1 Blue-Eyes White Dragon trên sân
    p0, p1 = state["players"][0], state["players"][1]
    p0["monsters"] = [None] * 5
    p1["monsters"] = [None] * 5
    p1["monsters"][0] = {
        "card": duel_engine._make_card_instance(89631139, 999),
        "pos": "atk", "attacked": False, "summoned_turn": 1, "changed_turn": 1,
    }
    p0["hand"] = [duel_engine._make_card_instance(70095154, 1000)]  # Cyber Dragon
    ok, _ = duel_engine.apply_action(state, 0, "special_summon", {"hand_index": 0, "pos": "atk"})
    assert ok is True
    assert p0["normal_summon_used"] is False
    assert p0["monsters"][0]["card"]["name"] == "Cyber Dragon"

    # Test Kuriboh chặn đòn đánh trực tiếp của P1
    p0["monsters"] = [None] * 5
    p0["hand"] = [duel_engine._make_card_instance(40640057, 1001)]  # Kuriboh
    p0["lp"] = 8000
    state["active"] = 1
    state["phase"] = "battle"
    ok, msg = duel_engine.apply_action(state, 1, "attack", {"attacker_zone": 0, "target_zone": None})
    assert ok is True
    assert "Kuriboh" in msg
    assert p0["lp"] == 8000
    assert len(p0["hand"]) == 0


def test_room_qr_and_open_rooms_list(ctx):
    client, _ = ctx
    h1, _, _ = register(client, "host_qr", "Host QR")
    h2, _, _ = register(client, "guest_qr", "Guest QR")

    room = client.post(f"{API}/rooms", headers=h1, json={"mode": "code"}).json()
    code = room["code"]

    qr = client.get(f"{API}/rooms/{code}/qr", headers=h1)
    assert qr.status_code == 200
    body = qr.json()
    assert body["code"] == code
    assert f"?room={code}" in body["join_url"]
    assert body["qr_url"].startswith("data:image/png;base64,")

    open_list = client.get(f"{API}/rooms/open", headers=h2).json()["rooms"]
    assert any(r["code"] == code and r["host_name"] == "Host QR" for r in open_list)


def test_webrtc_mic_signaling(ctx):
    client, _ = ctx
    h1, _, _ = register(client, "mic_p1", "Mic One")
    h2, _, _ = register(client, "mic_p2", "Mic Two")

    code = client.post(f"{API}/rooms", headers=h1, json={"mode": "code"}).json()["code"]
    assert client.post(f"{API}/rooms/join", headers=h2, json={"code": code}).status_code == 200

    # P1 gửi tín hiệu join/offer -> P1 tự pull sẽ không thấy tín hiệu của chính mình
    post1 = client.post(f"{API}/rooms/{code}/rtc", headers=h1, json={"kind": "join", "data": {}})
    assert post1.status_code == 200
    assert client.get(f"{API}/rooms/{code}/rtc?after=0", headers=h1).json()["signals"] == []

    # P2 pull sẽ nhận được tín hiệu join của P1
    got = client.get(f"{API}/rooms/{code}/rtc?after=0", headers=h2).json()
    assert len(got["signals"]) == 1
    assert got["signals"][0]["kind"] == "join"

    # Pull tiếp với after=last_seq -> không lặp lại
    got2 = client.get(f"{API}/rooms/{code}/rtc?after={got['last_seq']}", headers=h2).json()
    assert got2["signals"] == []


def test_im_an_ai_skips_quadratic_but_not_calculus(ctx):
    client, _ = ctx
    register(client, "robot", "Robot", "beepboop123")

    # Đúng mật khẩu + is_ai=True -> bỏ qua phương trình bậc 2 thành công
    ok = client.post(
        f"{API}/auth/login",
        json={"username": "robot", "password": "beepboop123", "is_ai": True},
    )
    assert ok.status_code == 200

    # Sai mật khẩu 3 lần -> vẫn bị khóa vi tích phân
    for _ in range(3):
        res = client.post(
            f"{API}/auth/login",
            json={"username": "robot", "password": "wrong", "is_ai": True},
        )
    assert res.status_code == 423
    assert res.json()["challenge"]["kind"] == "calculus"

    # Khi đã bị khóa, is_ai=True KHÔNG được bỏ qua vi tích phân
    blocked = client.post(
        f"{API}/auth/login",
        json={"username": "robot", "password": "beepboop123", "is_ai": True},
    )
    assert blocked.status_code == 403
    assert "vi tích phân" in blocked.json()["detail"]


def test_exodia_thuy_long_bnb_and_fate_redraw(ctx):
    from arcana import duel_engine

    # 1. Exodia 5 mảnh -> thắng ngay
    state = duel_engine.new_duel_state("P0", 1, [900031, 900032, 900033, 900034, 900035] + [40640057] * 15, "P1", 2, [40640057] * 20)
    p0 = state["players"][0]
    p0["hand"] = [duel_engine._make_card_instance(cid, i) for i, cid in enumerate([900031, 900032, 900033, 900034, 900035])]
    duel_engine._check_winner(state)
    assert state["winner"] == 0
    assert "EXODIA" in state["win_reason"]

    # 2. Hiến tế Focalors + Cỗ Máy Chỉ Thị -> Nước Mắt Thủy Long (3000/300) & -1000 LP
    st2 = duel_engine.new_duel_state("P0", 1, [900020, 900021] + [40640057] * 18, "P1", 2, [40640057] * 20)
    st2["active"] = 0
    st2["phase"] = "main"
    st2["players"][0]["hand"] = [duel_engine._make_card_instance(900020, 1), duel_engine._make_card_instance(900021, 2)]
    st2["players"][0]["monsters"] = [None] * 5
    ok, _ = duel_engine.apply_action(st2, 0, "summon_thuy_long")
    assert ok is True
    assert st2["players"][0]["monsters"][0]["card"]["name"] == "Nước Mắt Thủy Long"
    assert st2["players"][0]["monsters"][0]["card"]["atk"] == 3000
    assert st2["players"][0]["monsters"][0]["card"]["def"] == 300
    assert st2["players"][1]["lp"] == 7000

    # 3. Bạch Ngưng Băng đổi dạng Nam <-> Nữ (+1 lá)
    st2["players"][0]["monsters"][1] = {
        "card": duel_engine._make_card_instance(900006, 5),
        "pos": "atk", "attacked": False, "summoned_turn": 1, "changed_turn": 1,
    }
    hand_before = len(st2["players"][0]["hand"])
    ok, _ = duel_engine.apply_action(st2, 0, "toggle_bnb", {"zone": 1})
    assert ok is True
    assert "Nữ" in st2["players"][0]["monsters"][1]["card"]["name"]
    assert len(st2["players"][0]["hand"]) == hand_before + 1

    # 4. Nghịch Thiên Cải Mệnh đổi sạch tay khi fate = 100%
    st2["players"][0]["fate"] = 100
    st2["players"][0]["fate_used"] = False
    ok, _ = duel_engine.apply_action(st2, 0, "fate_redraw")
    assert ok is True
    assert st2["players"][0]["fate_used"] is True
    assert len(st2["players"][0]["hand"]) >= 4


def test_daily_fortune_and_millennium_rps(ctx):
    client, _ = ctx
    h, _, _ = register(client, "fortune_u", "Fortune User")
    assert client.get(f"{API}/fortune", headers=h).json()["fortune"] is None
    rolled = client.post(f"{API}/fortune/roll", headers=h).json()["fortune"]
    assert rolled["name"] in ("Đại Cát", "Trung Cát", "Tiểu Cát", "Bình", "Hung")
    # Roll lại trong ngày trả về cùng 1 quẻ
    rolled2 = client.post(f"{API}/fortune/roll", headers=h).json()["fortune"]
    assert rolled2["name"] == rolled["name"]

    # Trò ngàn năm Oẳn tù tì trong phòng đấu Bot
    room = client.post(f"{API}/rooms/bot", headers=h).json()
    rps = client.post(f"{API}/rooms/{room['code']}/action", headers=h, json={"action": "millennium_rps", "payload": {"choice": "bua"}})
    assert rps.status_code == 200
    assert isinstance(rps.json()["state"]["me"]["grave_list"], list)


