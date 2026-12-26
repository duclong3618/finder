"ui";

// ================= CẤU HÌNH KẾT NỐI =================
const BASE_SERVER = "http://192.168.1.10:8000";        // Đổi thành IP LAN hoặc domain HTTPS VPS
const VERIFY_URL = BASE_SERVER + "/api/verify";
const HEARTBEAT_URL = BASE_SERVER + "/api/heartbeat";
const HMAC_SECRET = "CHANGE_ME_HMAC_SIGNING_KEY_999";  // Phải trùng khớp HMAC_SECRET trong .env
const HEARTBEAT_INTERVAL_MS = 10 * 60 * 1000;          // 10 phút kiểm tra trạng thái key 1 lần
const DEV_MODE = false;                                // true = test local không cần server
const APP_VERSION = "1.2.0";

let CONFIG = {
    targetPackage: "com.ss.android.ugc.trill",
    minWatchMs: 5000,
    maxWatchMs: 12000,
    rewardIds: ["btn_claim_coin", "tv_claim_reward"],
    rewardTexts: ["Nhận ngay", "Nhận xu", "Mở rương", "Điểm danh"],
    closeAdIds: ["iv_close_ad", "btn_skip_ad"],
    closeAdTexts: ["Đóng", "Bỏ qua", "Skip", "Không, cảm ơn", "X"]
};

const storage = storages.create("AUTO_CORE_STORAGE_V1");
let activeLicenseKey = "";
let isRunning = false;
let isFloatyOpened = false;
let workerThread = null;
let heartbeatThread = null;
let floatWindow = null;

// ================= 1. BẢO MẬT: HWID & HMAC-SHA256 =================
function bytesToHex(bytes) {
    let hex = "";
    for (let i = 0; i < bytes.length; i++) {
        let h = (bytes[i] & 0xff).toString(16);
        hex += (h.length === 1 ? "0" + h : h);
    }
    return hex;
}

function getHWID() {
    let androidId = device.getAndroidId() || "unknown";
    let raw = androidId + "|" + device.brand + "|" + device.model;
    let md = java.security.MessageDigest.getInstance("SHA-256");
    let bytes = md.digest(new java.lang.String(raw).getBytes("UTF-8"));
    return bytesToHex(bytes).substring(0, 16).toUpperCase();
}

function canonicalJson(obj) {
    if (obj === null || typeof obj !== "object") {
        return JSON.stringify(obj);
    }
    if (Array.isArray(obj)) {
        return "[" + obj.map(canonicalJson).join(",") + "]";
    }
    let keys = Object.keys(obj).sort();
    let pairs = keys.map(function (k) {
        return JSON.stringify(k) + ":" + canonicalJson(obj[k]);
    });
    return "{" + pairs.join(",") + "}";
}

function verifyServerSignature(data) {
    try {
        if (!data || !data.sig || typeof data.ts !== "number") return false;
        let nowSec = Math.floor(Date.now() / 1000);
        if (Math.abs(nowSec - data.ts) > 300) return false;

        let clone = {};
        Object.keys(data).forEach(function (k) {
            if (k !== "sig") clone[k] = data[k];
        });

        let rawStr = canonicalJson(clone);
        let mac = javax.crypto.Mac.getInstance("HmacSHA256");
        let secretKey = new javax.crypto.spec.SecretKeySpec(
            new java.lang.String(HMAC_SECRET).getBytes("UTF-8"),
            "HmacSHA256"
        );
        mac.init(secretKey);
        let expected = bytesToHex(mac.doFinal(new java.lang.String(rawStr).getBytes("UTF-8")));
        return expected === String(data.sig).toLowerCase();
    } catch (e) {
        return false;
    }
}

const MY_HWID = getHWID();

// ================= 2. GIAO DIỆN ĐĂNG NHẬP KEY =================
ui.statusBarColor("#090C10");

ui.layout(
    <vertical bg="#090C10" h="*" padding="20">
        <vertical marginTop="14" marginBottom="18">
            <text text="AUTO CORE // v1.2" textColor="#3FB950" textSize="22sp" textStyle="bold"/>
            <text text="Xác thực bản quyền thiết bị & đồng bộ Remote Config OTA" textColor="#8B949E" textSize="12sp" marginTop="4"/>
        </vertical>

        <vertical bg="#11161D" padding="14" marginBottom="14">
            <text text="01 // QUYỀN HỆ THỐNG" textColor="#58A6FF" textSize="12sp" textStyle="bold" marginBottom="10"/>
            <horizontal gravity="center_vertical" marginBottom="8">
                <text text="Dịch vụ Trợ năng (Accessibility)" textColor="#E6EDF3" textSize="14sp" layout_weight="1"/>
                <Switch id="swAuto" checked="{{auto.service != null}}"/>
            </horizontal>
            <horizontal gravity="center_vertical">
                <text text="Hiển thị trên ứng dụng khác" textColor="#E6EDF3" textSize="14sp" layout_weight="1"/>
                <Switch id="swFloaty" checked="{{floaty.checkPermission()}}"/>
            </horizontal>
        </vertical>

        <vertical bg="#11161D" padding="14" marginBottom="14">
            <text text="02 // LICENSE KEY" textColor="#58A6FF" textSize="12sp" textStyle="bold" marginBottom="10"/>
            <horizontal gravity="center_vertical" bg="#090C10" padding="10" marginBottom="10">
                <text id="txtHwid" text={"HWID: " + MY_HWID} textColor="#F1FA8C" textSize="13sp" layout_weight="1"/>
                <button id="btnCopyHwid" text="SAO CHÉP" textSize="11sp" h="34" bg="#161D27" textColor="#E6EDF3"/>
            </horizontal>

            <input
                id="inputKey"
                hint="Nhập key (VD: TOOL-XXXX-XXXX-XXXX)"
                hintTextColor="#6E7681"
                textColor="#FFFFFF"
                textSize="15sp"
                bg="#090C10"
                padding="12"
                singleLine="true"
            />
            <checkbox id="cbRemember" text="Lưu Key tự động trên thiết bị này" textColor="#8B949E" textSize="13sp" checked="true" marginTop="8"/>

            <button
                id="btnActivate"
                text="XÁC THỰC & MỞ TOOL"
                bg="#1F6F31"
                textColor="#FFFFFF"
                textSize="15sp"
                textStyle="bold"
                h="48"
                marginTop="12"
            />
            <text id="txtLog" text="Trạng thái: Sẵn sàng" textColor="#8B949E" textSize="12sp" marginTop="10" gravity="center"/>
        </vertical>

        <button id="btnClearKey" text="Xóa Key đã lưu" style="Widget.AppCompat.Button.Borderless" textColor="#F85149" textSize="12sp"/>
    </vertical>
);

let savedKey = storage.get("license_key", "");
if (savedKey) {
    ui.inputKey.setText(savedKey);
    ui.txtLog.setText("Đã tải Key đã lưu. Bấm Xác thực để khởi chạy.");
}

ui.emitter.on("resume", function () {
    ui.swAuto.checked = auto.service != null;
    ui.swFloaty.checked = floaty.checkPermission();
});

ui.swAuto.on("check", function (checked) {
    if (checked && auto.service == null) {
        toast("Hãy tìm và bật quyền Trợ năng cho ứng dụng");
        app.startActivity({ action: "android.settings.ACCESSIBILITY_SETTINGS" });
    }
    if (!checked && auto.service != null) {
        auto.service.disableSelf();
    }
});

ui.swFloaty.on("check", function (checked) {
    if (checked && !floaty.checkPermission()) {
        floaty.requestPermission();
    }
});

ui.btnCopyHwid.click(function () {
    setClip(MY_HWID);
    toast("Đã sao chép HWID");
});

ui.btnClearKey.click(function () {
    storage.remove("license_key");
    ui.inputKey.setText("");
    ui.txtLog.setText("Đã xóa Key khỏi bộ nhớ máy.");
});

ui.btnActivate.click(function () {
    if (auto.service == null) {
        toast("Vui lòng bật Dịch vụ Trợ năng trước!");
        return;
    }
    if (!floaty.checkPermission()) {
        toast("Vui lòng cấp quyền Hiển thị trên ứng dụng khác!");
        floaty.requestPermission();
        return;
    }
    let key = String(ui.inputKey.text()).trim().toUpperCase();
    if (!key) {
        toast("Vui lòng nhập License Key!");
        return;
    }

    ui.btnActivate.setEnabled(false);
    ui.btnActivate.setText("ĐANG XÁC THỰC...");
    setUiLog("Đang kiểm tra chữ ký HMAC & bản quyền...", "#58A6FF");

    threads.start(function () {
        let auth = callSignedEndpoint(VERIFY_URL, {
            key: key,
            hwid: MY_HWID,
            version: APP_VERSION
        });
        ui.run(function () {
            ui.btnActivate.setEnabled(true);
            ui.btnActivate.setText("XÁC THỰC & MỞ TOOL");

            if (!auth.ok) {
                setUiLog("Lỗi: " + auth.msg, "#F85149");
                toast(auth.msg);
                return;
            }
            activeLicenseKey = key;
            if (ui.cbRemember.checked) {
                storage.put("license_key", key);
            } else {
                storage.remove("license_key");
            }
            setUiLog("Hợp lệ! " + auth.msg, "#3FB950");
            if (!isFloatyOpened) openFloatingWindow(auth.msg);
            activity.moveTaskToBack(true);
        });
    });
});

function setUiLog(msg, colorHex) {
    ui.run(function () {
        ui.txtLog.setText(msg);
        if (colorHex) ui.txtLog.setTextColor(colors.parseColor(colorHex));
    });
}

// ================= 3. GỌI API VERIFY / HEARTBEAT =================
function callSignedEndpoint(url, payload) {
    if (DEV_MODE) {
        sleep(300);
        return { ok: true, msg: "DEV MODE", config: CONFIG };
    }
    try {
        let res = http.postJson(url, payload, { timeout: 8000 });
        if (res.statusCode !== 200) {
            return { ok: false, msg: "Lỗi HTTP " + res.statusCode };
        }
        let data = res.body.json();
        if (!verifyServerSignature(data)) {
            return { ok: false, msg: "Sai chữ ký HMAC — phát hiện giả mạo gói tin!" };
        }
        if (data.valid) {
            if (data.config) CONFIG = Object.assign(CONFIG, data.config);
            return { ok: true, msg: "HSD: " + (data.expired_at || "OK") };
        }
        return { ok: false, msg: data.message || "Key không hợp lệ" };
    } catch (e) {
        return { ok: false, msg: "Lỗi kết nối server: " + e };
    }
}

function startHeartbeatLoop() {
    if (DEV_MODE) return;
    heartbeatThread = threads.start(function () {
        while (isRunning) {
            let waited = 0;
            while (waited < HEARTBEAT_INTERVAL_MS && isRunning) {
                sleep(2000);
                waited += 2000;
            }
            if (!isRunning) break;
            let hb = callSignedEndpoint(HEARTBEAT_URL, {
                key: activeLicenseKey,
                hwid: MY_HWID
            });
            if (!hb.ok) {
                isRunning = false;
                if (workerThread && workerThread.isAlive()) workerThread.interrupt();
                ui.run(function () {
                    if (floatWindow) {
                        floatWindow.btnToggle.setText("CHẠY");
                        floatWindow.btnToggle.setBackgroundColor(colors.parseColor("#1F6F31"));
                        floatWindow.status.setText("TT: Đã dừng — " + hb.msg);
                    }
                    toast("Phiên bị ngắt: " + hb.msg);
                });
                break;
            }
        }
    });
}

// ================= 4. FLOATING WINDOW =================
function openFloatingWindow(expireInfo) {
    isFloatyOpened = true;
    threads.start(function () {
        floatWindow = floaty.window(
            <frame bg="#E6090C10" padding="10" w="208">
                <vertical>
                    <text id="dragBar" text="AUTO CORE [KÉO]" textColor="#3FB950" textSize="12sp" textStyle="bold" gravity="center"/>
                    <text id="expireText" text={expireInfo} textColor="#8B949E" textSize="10sp" gravity="center" marginTop="2"/>
                    <text id="status" text="TT: Sẵn sàng" textColor="#E6EDF3" textSize="11sp" marginTop="4"/>
                    <horizontal marginTop="8" gravity="center">
                        <button id="btnToggle" text="CHẠY" w="86" h="36" textSize="11sp" bg="#1F6F31" textColor="#FFFFFF"/>
                        <button id="btnExit" text="THOÁT" w="86" h="36" textSize="11sp" bg="#6E1C1A" textColor="#FFFFFF" marginLeft="6"/>
                    </horizontal>
                </vertical>
            </frame>
        );
        floatWindow.setPosition(40, 260);

        let x = 0, y = 0, winX = 0, winY = 0;
        floatWindow.dragBar.setOnTouchListener(function (view, event) {
            switch (event.getAction()) {
                case event.ACTION_DOWN:
                    x = event.getRawX(); y = event.getRawY();
                    winX = floatWindow.getX(); winY = floatWindow.getY();
                    return true;
                case event.ACTION_MOVE:
                    floatWindow.setPosition(winX + (event.getRawX() - x), winY + (event.getRawY() - y));
                    return true;
            }
            return true;
        });

        floatWindow.btnToggle.click(function () {
            if (!isRunning) {
                isRunning = true;
                ui.run(function () {
                    floatWindow.btnToggle.setText("DỪNG");
                    floatWindow.btnToggle.setBackgroundColor(colors.parseColor("#6B4F0B"));
                });
                workerThread = threads.start(runMainLoop);
                startHeartbeatLoop();
            } else {
                stopWorkers("Đã dừng");
            }
        });

        floatWindow.btnExit.click(function () {
            stopWorkers("Thoát...");
            if (floatWindow) floatWindow.close();
            engines.myEngine().forceStop();
        });
    });
}

function stopWorkers(statusText) {
    isRunning = false;
    if (workerThread && workerThread.isAlive()) workerThread.interrupt();
    if (heartbeatThread && heartbeatThread.isAlive()) heartbeatThread.interrupt();
    ui.run(function () {
        if (floatWindow) {
            floatWindow.btnToggle.setText("CHẠY");
            floatWindow.btnToggle.setBackgroundColor(colors.parseColor("#1F6F31"));
            floatWindow.status.setText("TT: " + statusText);
        }
    });
}

function updateFloatStatus(msg) {
    if (!floatWindow) return;
    ui.run(function () {
        floatWindow.status.setText("TT: " + msg);
    });
}

// ================= 5. LÕI BEZIER, ĐA CHIẾN LƯỢC NODE & ANTI-STUCK =================
function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function humanSwipeUp() {
    let w = device.width;
    let h = device.height;
    let x0 = randomInt(Math.floor(w * 0.42), Math.floor(w * 0.60));
    let y0 = randomInt(Math.floor(h * 0.72), Math.floor(h * 0.82));
    let x2 = x0 + randomInt(-60, 60);
    let y2 = randomInt(Math.floor(h * 0.18), Math.floor(h * 0.28));
    let cx = (x0 + x2) / 2 + randomInt(-90, 90);
    let cy = (y0 + y2) / 2 + randomInt(-40, 40);

    let steps = randomInt(14, 22);
    let points = [];
    for (let i = 0; i <= steps; i++) {
        let t = i / steps;
        let x = Math.pow(1 - t, 2) * x0 + 2 * (1 - t) * t * cx + Math.pow(t, 2) * x2;
        let y = Math.pow(1 - t, 2) * y0 + 2 * (1 - t) * t * cy + Math.pow(t, 2) * y2;
        points.push([Math.round(x), Math.round(y)]);
    }
    gesture.apply(null, [randomInt(280, 480)].concat(points));
}

function humanClickNode(node) {
    if (!node) return false;
    let rect = node.bounds();
    if (rect.width() <= 0 || rect.height() <= 0) return false;
    let padX = Math.floor(rect.width() * 0.2);
    let padY = Math.floor(rect.height() * 0.2);
    let minX = rect.left + padX;
    let maxX = Math.max(minX, rect.right - padX);
    let minY = rect.top + padY;
    let maxY = Math.max(minY, rect.bottom - padY);
    press(randomInt(minX, maxX), randomInt(minY, maxY), randomInt(45, 110));
    return true;
}

function tryClickMultiStrategy(ids, texts) {
    if (ids && ids.length) {
        for (let i = 0; i < ids.length; i++) {
            let node = id(ids[i]).findOnce();
            if (node && humanClickNode(node)) {
                sleep(randomInt(800, 1400));
                return "ID:" + ids[i];
            }
        }
    }
    if (texts && texts.length) {
        for (let i = 0; i < texts.length; i++) {
            let node = text(texts[i]).findOnce() || desc(texts[i]).findOnce();
            if (node && humanClickNode(node)) {
                sleep(randomInt(800, 1400));
                return texts[i];
            }
        }
    }
    return null;
}

function runMainLoop() {
    let errorStreak = 0;
    while (isRunning) {
        try {
            if (currentPackage() !== CONFIG.targetPackage) {
                updateFloatStatus("Mở lại app mục tiêu...");
                app.launchPackage(CONFIG.targetPackage);
                sleep(5000);
                continue;
            }

            let claimed = tryClickMultiStrategy(CONFIG.rewardIds, CONFIG.rewardTexts);
            if (claimed) {
                errorStreak = 0;
                updateFloatStatus("Nhận thưởng: " + claimed);
                continue;
            }

            let closed = tryClickMultiStrategy(CONFIG.closeAdIds, CONFIG.closeAdTexts);
            if (closed) {
                errorStreak = 0;
                updateFloatStatus("Đóng popup: " + closed);
                continue;
            }

            let waitMs = randomInt(CONFIG.minWatchMs, CONFIG.maxWatchMs);
            updateFloatStatus("Xem video (" + Math.round(waitMs / 1000) + "s)...");

            let elapsed = 0;
            while (elapsed < waitMs && isRunning) {
                sleep(500);
                elapsed += 500;
            }

            if (isRunning) {
                humanSwipeUp();
                errorStreak = 0;
                sleep(randomInt(600, 1200));
            }
        } catch (e) {
            errorStreak++;
            updateFloatStatus("Lỗi (" + errorStreak + "/3), khôi phục...");
            if (errorStreak >= 3) {
                back();
                sleep(1200);
                app.launchPackage(CONFIG.targetPackage);
                errorStreak = 0;
            }
            sleep(2000);
        }
    }
}
