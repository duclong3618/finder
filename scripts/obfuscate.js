/**
 * Làm rối mã android_client/main.js và xuất ra android_client/dist/main.obf.js.
 * Giữ nguyên directive "ui"; ở dòng đầu tiên và không làm hỏng XML layout của AutoX.js.
 *
 * Cách chạy:
 *   cd scripts && npm install && npm run obfuscate
 */

const fs = require("fs");
const path = require("path");
const JavaScriptObfuscator = require("javascript-obfuscator");

const INPUT_FILE = path.resolve(__dirname, "../android_client/main.js");
const OUTPUT_DIR = path.resolve(__dirname, "../android_client/dist");
const OUTPUT_FILE = path.join(OUTPUT_DIR, "main.obf.js");

if (!fs.existsSync(INPUT_FILE)) {
  console.error("[ERROR] Không tìm thấy:", INPUT_FILE);
  process.exit(1);
}

const rawSource = fs.readFileSync(INPUT_FILE, "utf-8");

// Tách directive "ui"; ở dòng đầu tiên và phần E4X XML ui.layout(...) / floaty.window(...)
// vì javascript-obfuscator chỉ parse chuẩn ES2020 (không hỗ trợ cú pháp E4X XML của Rhino)
const hasUiDirective = rawSource.trimStart().startsWith('"ui";');
let body = hasUiDirective ? rawSource.replace(/^\s*"ui";\s*/, "") : rawSource;

const xmlPlaceholders = [];
body = body.replace(
  /(ui\.layout\s*\(\s*|<frame\b[\s\S]*?<\/frame>|<vertical\b[\s\S]*?<\/vertical>)/g,
  (match) => {
    if (match.startsWith("ui.layout")) return match;
    const token = `"__E4X_BLOCK_${xmlPlaceholders.length}__"`;
    xmlPlaceholders.push({ token, xml: match });
    return token;
  }
);

const obfuscatedResult = JavaScriptObfuscator.obfuscate(body, {
  compact: true,
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.6,
  deadCodeInjection: false,
  identifierNamesGenerator: "hexadecimal",
  renameGlobals: false,
  stringArray: true,
  stringArrayEncoding: ["base64"],
  stringArrayThreshold: 0.75,
  target: "browser-no-eval",
});

let finalCode = obfuscatedResult.getObfuscatedCode();

// Khôi phục lại nguyên vẹn các khối E4X XML layout của AutoX.js
for (const entry of xmlPlaceholders) {
  finalCode = finalCode.split(entry.token).join(entry.xml);
}

if (hasUiDirective) {
  finalCode = '"ui";\n' + finalCode;
}

fs.mkdirSync(OUTPUT_DIR, { recursive: true });
fs.writeFileSync(OUTPUT_FILE, finalCode, "utf-8");
console.log(`[OK] Đã xuất bản obfuscated tại: ${OUTPUT_FILE} (${finalCode.length} bytes)`);
