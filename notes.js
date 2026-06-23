"use strict";
/* ============ 速记:口述想法 → 文字 → 存档/朗读/复制 ============
   iPhone 上用系统键盘自带的 🎤 听写填入文本;本模块负责存档、朗读、复制。 */
(function () {
  const ta = document.getElementById("noteText");
  const saveBtn = document.getElementById("noteSave");
  const speakBtn = document.getElementById("noteSpeak");
  const copyBtn = document.getElementById("noteCopy");
  const archive = document.getElementById("notesArchive");

  const KEY = "mc_notes_v1";
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
  const store = a => localStorage.setItem(KEY, JSON.stringify(a));
  const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  let editingId = null;   // 正在编辑的存档 id(从列表点开则更新而非新建)

  function flash(btn, text) {
    const old = btn.textContent;
    btn.textContent = text;
    setTimeout(() => btn.textContent = old, 1400);
  }

  saveBtn.onclick = () => {
    const text = ta.value.trim();
    if (!text) { alert("先口述或输入一些内容。"); return; }
    const list = load();
    if (editingId) {
      const it = list.find(x => x.id == editingId);
      if (it) { it.text = text; it.savedAt = new Date().toLocaleString("zh-CN") + "（已改）"; }
    } else {
      list.unshift({ id: Date.now(), text, savedAt: new Date().toLocaleString("zh-CN") });
    }
    try { store(list); } catch { alert("存档失败:本地存储已满。"); return; }
    editingId = null;
    render();
    flash(saveBtn, "✓ 已存档");
  };

  speakBtn.onclick = () => {
    const text = ta.value.trim();
    if (!text) { alert("没有可朗读的内容。"); return; }
    if (typeof window.speak === "function") window.speak(text);
    else if ("speechSynthesis" in window) {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text); u.lang = "zh-CN"; u.rate = 0.9;
      speechSynthesis.speak(u);
    }
  };

  copyBtn.onclick = async () => {
    const text = ta.value.trim();
    if (!text) { alert("没有可复制的内容。"); return; }
    try {
      await navigator.clipboard.writeText(text);
      flash(copyBtn, "✓ 已复制");
    } catch {
      ta.select(); document.execCommand("copy");   // 兜底
      flash(copyBtn, "✓ 已复制");
    }
  };

  function render() {
    const list = load();
    if (!list.length) { archive.innerHTML = ""; return; }
    archive.innerHTML = `<div class="stat-card"><h3>我的速记</h3>${
      list.map(n => `
        <div class="note-row" data-id="${n.id}">
          <div class="note-body">
            <div class="note-text">${esc(n.text)}</div>
            <div class="note-date">${n.savedAt}</div>
          </div>
          <div class="note-ops">
            <button class="note-edit" data-id="${n.id}">编辑</button>
            <button class="note-copy" data-id="${n.id}">复制</button>
            <button class="note-del" data-id="${n.id}">删</button>
          </div>
        </div>`).join("")
    }</div>`;

    archive.querySelectorAll(".note-edit").forEach(b => b.onclick = () => {
      const n = load().find(x => x.id == b.dataset.id);
      if (n) { ta.value = n.text; editingId = n.id; ta.scrollIntoView({ behavior: "smooth", block: "center" }); ta.focus(); }
    });
    archive.querySelectorAll(".note-copy").forEach(b => b.onclick = async () => {
      const n = load().find(x => x.id == b.dataset.id);
      if (!n) return;
      try { await navigator.clipboard.writeText(n.text); flash(b, "✓"); } catch { alert("复制失败,请长按文字手动复制。"); }
    });
    archive.querySelectorAll(".note-del").forEach(b => b.onclick = () => {
      if (!confirm("删除这条速记?")) return;
      store(load().filter(x => x.id != b.dataset.id));
      if (editingId == b.dataset.id) { editingId = null; ta.value = ""; }
      render();
    });
  }

  render();
})();
