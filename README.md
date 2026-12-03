# FIshbox

แมงกะพรุนวุ้นใสว่ายลอยไปทั่วหน้าจอ Windows — หน้าต่างโปร่งใส คลิกทะลุได้ทุกที่ยกเว้นตัวสัตว์ ตั้งค่าผ่านไอคอนใน system tray

- สเปกหลัก: [docs/MASTER_SPEC.md](docs/MASTER_SPEC.md) · โจทย์ตั้งต้น: [docs/BRIEF.md](docs/BRIEF.md)
- แบบร่างแรก (เปิดในเบราว์เซอร์ได้เลย): [prototypes/jelly-draft/index.html](prototypes/jelly-draft/index.html)

## โครงสร้าง

| ที่อยู่                 | หน้าที่                                                                             |
| ------------------- | -------------------------------------------------------------------------------- |
| `packages/creature` | เอกสารสัตว์ (schema + ตรวจค่า), สร้างรูปทรงจาก seed, วัสดุวุ้น (shader), จังหวะหุบ-บานของร่ม |
| `packages/behavior` | การว่าย (จุดหมาย, จม, หลบเมาส์, เว้นระยะ, จำกัดการเอียง) และค่าตั้งของ overlay            |
| `apps/fishbox`      | หน้าเว็บของ overlay (three.js) + เปลือก Tauri 2 / Rust (`src-tauri`)                |
| `docs/reference`    | Master Prompt ฉบับเดิมและภาพอ้างอิงสไตล์                                              |

## คำสั่ง

```bash
pnpm install
pnpm test            # unit test (Vitest)
pnpm typecheck
pnpm format:check
pnpm fishbox:web     # พรีวิวในเบราว์เซอร์ที่ http://localhost:1420 (กด b สลับฉากหลัง)
pnpm fishbox         # รันแอป Tauri (ต้องมี Rust + WebView2 บน Windows)
pnpm fishbox:build   # สร้างตัวติดตั้ง NSIS
cargo test --manifest-path apps/fishbox/src-tauri/Cargo.toml   # (Windows; Linux ต้องมี webkit2gtk)
```

ตัวติดตั้ง Windows สร้างโดย CI (`.github/workflows/build-windows.yml`) ทุก PR ที่แก้แอปหรือแพ็กเกจ ดาวน์โหลดได้จากหน้า Actions ของ PR (artifact `fishbox-windows-installer`)
