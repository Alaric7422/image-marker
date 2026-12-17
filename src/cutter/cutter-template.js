export const CUTTER_TEMPLATE_HTML = `
  <header class="toolbar" id="cutter-toolbar">
    <button type="button" id="cutter-mode-toggle-btn" class="mode-toggle-btn" data-target-mode="marker" title="กำลังอยู่ในโหมด Manga Panel Cutter — คลิกเพื่อสลับไป Image Marker">✂️ Cutter ⇄</button>

    <div class="toolbar-divider"></div>

    <div class="toolbar-group toolbar-group-open">
      <label class="btn btn-primary" for="cutter-file-input" title="เปิดภาพมังงะหรือ PDF หลายไฟล์พร้อมกัน">
        🖼️ เปิด
      </label>
      <input id="cutter-file-input" type="file" accept="image/*,application/pdf,.pdf" multiple hidden />
    </div>

    <div class="toolbar-divider"></div>

    <div class="toolbar-group toolbar-group-tools" role="group" aria-label="เครื่องมือ">
      <button id="cutter-tool-select" class="btn btn-icon active" type="button" aria-label="เลือก/แก้มุม" title="เลือกช่อง / ลากแก้มุม (V)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l14 9-6.2 1.8L9.5 20z"/></svg>
        <span class="btn-label">เลือก</span>
      </button>
      <button id="cutter-tool-pan" class="btn btn-icon" type="button" aria-label="เลื่อนภาพ" title="เลื่อนภาพด้วยการคลิกลากค้าง (H) หรือคลิกขวาลาก / ลากพื้นที่ว่าง">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 11V6a1.5 1.5 0 0 0-3 0v5"/><path d="M15 10V4.5a1.5 1.5 0 0 0-3 0V11"/><path d="M12 10.5V5.5a1.5 1.5 0 0 0-3 0v7.5"/><path d="M9 12.5V10a1.5 1.5 0 0 0-3 0v5c0 4 2.8 6.5 6.5 6.5h1.8c3.2 0 5.7-2.4 5.7-5.8V11a1.5 1.5 0 0 0-2 0"/></svg>
        <span class="btn-label">เลื่อน</span>
      </button>
      <button id="cutter-tool-polygon" class="btn btn-icon" type="button" aria-label="วาดกรอบหลายเหลี่ยม" title="วาดกรอบหลายเหลี่ยมสำหรับช่องเอียง (P)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="6,4 19,7 21,18 10,20 3,13"/><circle cx="6" cy="4" r="1.4" fill="currentColor"/><circle cx="19" cy="7" r="1.4" fill="currentColor"/><circle cx="21" cy="18" r="1.4" fill="currentColor"/><circle cx="10" cy="20" r="1.4" fill="currentColor"/><circle cx="3" cy="13" r="1.4" fill="currentColor"/></svg>
        <span class="btn-label">หลายเหลี่ยม</span>
      </button>
      <button id="cutter-tool-rect" class="btn btn-icon" type="button" aria-label="วาดกรอบสี่เหลี่ยม" title="วาดกรอบสี่เหลี่ยม (R)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="1.5"/></svg>
        <span class="btn-label">สี่เหลี่ยม</span>
      </button>
      <button id="cutter-tool-split" class="btn btn-icon" type="button" aria-label="ผ่าช่อง" title="ผ่า/ตัดแบ่งกรอบออกเป็น 2 ช่อง (S)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="1.5"/><line x1="2.5" y1="19" x2="21.5" y2="5" stroke-dasharray="2.5 2"/></svg>
        <span class="btn-label">ผ่าช่อง</span>
      </button>
      <button id="cutter-tool-number" class="btn btn-icon" type="button" aria-label="เรียงเลข" title="คลิกทีละช่องบนภาพเพื่อจัดลำดับเลข 1, 2, 3... (N)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4v6M3.5 5.5L5 4M3.5 10h3"/><line x1="10" y1="7" x2="20" y2="7"/><path d="M3.5 15.5c0-1 .8-1.5 1.7-1.5s1.6.5 1.6 1.3c0 .7-.4 1.2-1.5 2L3.5 19.5h3.3"/><line x1="10" y1="17" x2="20" y2="17"/></svg>
        <span class="btn-label">เรียงเลข</span>
      </button>
    </div>

    <div class="toolbar-divider"></div>

    <div class="toolbar-group detect-anchor toolbar-group-detect">
      <button id="cutter-btn-detect" class="btn btn-accent" type="button" title="ตรวจจับช่องมังงะอัตโนมัติบนหน้านี้">
        ✨ ตรวจจับ
      </button>
      <button id="cutter-btn-detect-settings" class="btn btn-icon" type="button" aria-expanded="false" aria-label="ตั้งค่าการตรวจจับ" title="ตั้งค่าการตรวจจับและหลบกรอบ">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        <span class="btn-label">ตั้งค่า</span>
      </button>

      <div id="cutter-detect-popover" class="popover hidden" role="dialog" aria-label="ตั้งค่าตรวจจับช่อง">
        <div class="popover-title">ตั้งค่าการตรวจจับช่อง</div>

        <div class="setting-card">
          <label class="field-row">
            <span>สีพื้นหลัง/ช่องว่าง</span>
            <select id="cutter-opt-gutter">
              <option value="auto">อัตโนมัติ (หลายสี/ไล่สี)</option>
              <option value="white">พื้นขาว</option>
              <option value="black">พื้นดำ</option>
              <option value="custom">สีที่เลือกเอง</option>
            </select>
          </label>

          <label class="checkbox-row">
            <input id="cutter-opt-gradient" type="checkbox" checked />
            <span>รองรับพื้นหลังไล่เฉดสี (Gradient)</span>
          </label>

          <div class="chip-section">
            <div class="chip-section-head">
              <span>สีพื้นหลังที่ใช้งาน</span>
              <button id="cutter-btn-clear-gutter" class="btn btn-mini btn-ghost hidden" type="button" title="ล้างสีพื้นหลังที่เลือกเอง">
                ล้าง
              </button>
            </div>
            <div class="chip-actions">
              <label class="btn btn-mini color-picker-btn" title="เลือกสีพื้นหลังจากจานสี">
                🎨 เลือกสี
                <input id="cutter-pick-gutter-color" type="color" value="#ffffff" hidden />
              </label>
              <button id="cutter-btn-eyedropper-gutter" class="btn btn-mini" type="button" title="คลิกดูดสีพื้นหลัง/ช่องว่างจากภาพ (+เพิ่มสี)">
                🎯 ดูดสีจากภาพ
              </button>
            </div>
            <div id="cutter-gutter-chips" class="chip-list"></div>
          </div>
        </div>

        <div class="setting-card">
          <div class="chip-section">
            <div class="chip-section-head">
              <span>สีเส้นกรอบ (กำแพงกั้น — ไม่บังคับ)</span>
              <button id="cutter-btn-clear-border" class="btn btn-mini btn-ghost hidden" type="button" title="ล้างสีเส้นกรอบทั้งหมด">
                ล้าง
              </button>
            </div>
            <div class="chip-actions">
              <button id="cutter-btn-border-black" class="btn btn-mini" type="button" title="เพิ่มเส้นกรอบสีดำ">+ ดำ</button>
              <button id="cutter-btn-border-white" class="btn btn-mini" type="button" title="เพิ่มเส้นกรอบสีขาว">+ ขาว</button>
              <label class="btn btn-mini color-picker-btn" title="เลือกสีเส้นกรอบจากจานสี">
                🎨 เลือกสี
                <input id="cutter-pick-border-color" type="color" value="#000000" hidden />
              </label>
              <button id="cutter-btn-eyedropper-border" class="btn btn-mini" type="button" title="คลิกดูดสีเส้นกรอบจากภาพ (+เพิ่มสี)">
                🎯 ดูดสี
              </button>
            </div>
            <div id="cutter-border-chips" class="chip-list"></div>
          </div>
        </div>

        <label class="field-col">
          <div class="field-head">
            <span>ความไวในการแยกสี</span>
            <strong id="cutter-val-sensitivity">35</strong>
          </div>
          <input id="cutter-opt-sensitivity" type="range" min="5" max="90" value="35" />
        </label>

        <label class="field-col">
          <div class="field-head">
            <span>ขนาดช่องขั้นต่ำ (%)</span>
            <strong id="cutter-val-min-area">1.5%</strong>
          </div>
          <input id="cutter-opt-min-area" type="range" min="0.5" max="10" step="0.5" value="1.5" />
        </label>

        <label class="field-col">
          <div class="field-head">
            <span>ขยายขอบเผื่อ (Padding)</span>
            <strong id="cutter-val-padding">4 px</strong>
          </div>
          <input id="cutter-opt-padding" type="range" min="-15" max="30" step="1" value="4" />
        </label>

        <label class="field-row">
          <span>ลำดับช่องเริ่มต้น</span>
          <select id="cutter-opt-reading-order">
            <option value="ltr">ซ้าย → ขวา</option>
            <option value="rtl">ขวา → ซ้าย (มังงะ)</option>
          </select>
        </label>

        <label class="checkbox-row">
          <input id="cutter-opt-live-detect" type="checkbox" checked />
          <span>ตรวจจับใหม่อัตโนมัติเมื่อปรับค่า</span>
        </label>

        <label class="checkbox-row" title="เมื่อขยายกรอบทับอีกกรอบ กรอบข้างเคียงจะเว้าหลบและเด้งคืนรูปเดิมเมื่อถอยออก">
          <input id="cutter-opt-auto-dodge" type="checkbox" checked />
          <span>หลบกรอบอัตโนมัติ (Auto-Dodge)</span>
        </label>
      </div>
    </div>

    <div class="toolbar-divider"></div>

    <div class="toolbar-group toolbar-group-actions">
      <button id="cutter-btn-merge" class="btn btn-icon" type="button" disabled aria-label="รวมช่อง" title="รวมช่องที่เลือกเข้าด้วยกัน (Shift+คลิก แล้วกด M)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="10" height="10" rx="1.5"/><rect x="10" y="10" width="10" height="10" rx="1.5"/></svg>
        <span class="btn-label">รวม</span>
      </button>
      <button id="cutter-btn-delete" class="btn btn-icon" type="button" disabled aria-label="ลบช่องที่เลือก" title="ลบช่องที่เลือก (Del)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M6 6l1 14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-14"/><line x1="10" y1="10" x2="10" y2="17"/><line x1="14" y1="10" x2="14" y2="17"/></svg>
        <span class="btn-label">ลบ</span>
      </button>
      <button id="cutter-btn-clear-page" class="btn btn-icon" type="button" disabled aria-label="ล้างกรอบทั้งหน้า" title="ล้างกรอบช่องทั้งหมดบนหน้านี้ (กด Ctrl+Z ย้อนกลับได้)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9.5" y1="12.5" x2="14.5" y2="17.5"/><line x1="14.5" y1="12.5" x2="9.5" y2="17.5"/></svg>
        <span class="btn-label">ล้าง</span>
      </button>
    </div>

    <div class="toolbar-divider"></div>

    <div class="toolbar-group toolbar-group-history">
      <button id="cutter-btn-undo" class="btn btn-icon" type="button" disabled aria-label="ย้อนกลับ" title="ย้อนกลับ (Ctrl+Z)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="9 14 4 9 9 4"/><path d="M20 19v-4a6 6 0 0 0-6-6H4"/></svg>
        <span class="btn-label">ย้อน</span>
      </button>
      <button id="cutter-btn-redo" class="btn btn-icon" type="button" disabled aria-label="ทำซ้ำ" title="ทำซ้ำ (Ctrl+Y)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="15 14 20 9 15 4"/><path d="M4 19v-4a6 6 0 0 1 6-6h10"/></svg>
        <span class="btn-label">ทำซ้ำ</span>
      </button>
    </div>

    <div class="toolbar-spacer"></div>

    <div class="toolbar-group toolbar-group-zoom">
      <button id="cutter-btn-zoom-out" class="btn btn-icon" type="button" aria-label="ซูมออก" title="ซูมออก">
        <svg viewBox="0 0 24 24" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/></svg>
      </button>
      <button id="cutter-btn-zoom-fit" class="btn btn-zoom-pct" type="button" aria-label="พอดีหน้าจอ" title="คลิกเพื่อพอดีหน้าจอ (0)">
        <span id="cutter-zoom-label">100%</span>
      </button>
      <button id="cutter-btn-zoom-in" class="btn btn-icon" type="button" aria-label="ซูมเข้า" title="ซูมเข้า">
        <svg viewBox="0 0 24 24" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      </button>
    </div>
  </header>

  <div id="cutter-page-strip" class="page-strip hidden" aria-label="รายการหน้า"></div>

  <main class="workspace">
    <section id="cutter-viewport" class="viewport">
      <canvas id="cutter-editor-canvas" tabindex="0"></canvas>

      <div id="cutter-empty-state" class="empty-state">
        <div class="empty-card">
          <div class="empty-icon">✂️</div>
          <h1>Manga Panel Cutter</h1>
          <p>
            ลากภาพมังงะหรือ PDF มาวางที่นี่ (เลือกได้หลายไฟล์พร้อมกัน)<br />
            คลิก <strong>เปิด</strong> ด้านบน หรือกด <kbd>Ctrl</kbd>+<kbd>V</kbd> เพื่อวางภาพจากคลิปบอร์ด
          </p>
          <label class="btn btn-accent btn-lg" for="cutter-file-input">เลือกไฟล์ภาพหรือ PDF</label>
        </div>
      </div>

      <div id="cutter-drop-overlay" class="drop-overlay hidden">วางไฟล์ภาพหรือ PDF เพื่อเปิดหน้าใหม่</div>

      <div id="cutter-hint-bar" class="hint-bar hidden">
        ลากพื้นที่ว่าง / คลิกขวาลาก / ปุ่ม <b>H</b> เลื่อนภาพ • ลากจุดมุมปรับกรอบ • <b>S</b> ผ่าช่อง •
        <b>Shift+คลิก</b> แล้วกด <b>M</b> รวมช่อง • <b>N</b> เรียงเลข • <b>Tab</b> พับ/กางแถบข้าง • <b>Ctrl+Z</b> ย้อนกลับ
      </div>
    </section>

    <div id="cutter-sidebar-backdrop" class="sidebar-backdrop hidden" aria-hidden="true"></div>

    <aside id="cutter-sidebar" class="sidebar">
      <button
        id="cutter-btn-toggle-sidebar"
        class="sidebar-toggle-tab"
        type="button"
        aria-expanded="true"
        title="เปิด/ปิดแถบช่องที่ตัดไว้ (Tab)"
      >
        <span id="cutter-toggle-sidebar-arrow" class="toggle-arrow">▶</span>
        <span id="cutter-toggle-panel-count" class="toggle-count zero">0</span>
      </button>

      <div class="sidebar-inner">
        <div class="sidebar-header">
          <span>ช่องที่ตัดไว้ (ลากเพื่อเรียงลำดับ)</span>
          <span id="cutter-panel-count" class="badge">0 ช่อง</span>
        </div>

        <div id="cutter-panel-list" class="panel-list">
          <div class="empty-sidebar-msg">ยังไม่ได้เปิดภาพมังงะ</div>
        </div>

        <div class="export-footer">
          <div class="export-options-grid">
            <label class="export-field">
              <span>ไฟล์</span>
              <select id="cutter-export-format">
                <option value="image/png">PNG</option>
                <option value="image/webp">WebP</option>
              </select>
            </label>
            <label class="export-field">
              <span>พื้นหลังนอกกรอบ</span>
              <select id="cutter-export-bg">
                <option value="transparent">โปร่งใส</option>
                <option value="white">สีขาว</option>
                <option value="black">สีดำ</option>
              </select>
            </label>
          </div>

          <div class="export-buttons">
            <div class="export-btn-row">
              <button id="cutter-btn-send-page" class="btn btn-send-primary" type="button" disabled title="ส่งช่องทั้งหมดของหน้านี้ไปโหมด Image Marker">
                ส่งไป Marker (หน้านี้)
              </button>
              <button id="cutter-btn-send-all" class="btn btn-send-primary" type="button" disabled title="ส่งช่องทั้งหมดจากทุกหน้าไปโหมด Image Marker">
                ส่งไป Marker (ทุกหน้า)
              </button>
            </div>
            <div class="export-btn-row">
              <button id="cutter-btn-zip-page" class="btn btn-accent" type="button" disabled>
                ZIP (หน้านี้)
              </button>
              <button id="cutter-btn-zip-all" class="btn" type="button" disabled>
                ZIP (ทุกหน้า)
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  </main>

  <div id="cutter-toast" class="toast hidden" role="status" aria-live="polite"></div>
`;
