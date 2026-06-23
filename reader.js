"use strict";
/* ============ 文档朗读 ============
   上传 .docx / .txt → 提取文字 → 标准普通话朗读(可暂停/调速/高亮) → 存档反复听
   纯前端、零依赖:.docx 用浏览器自带 DecompressionStream 解压,不引第三方库。 */
(function () {
  const hasTTS = "speechSynthesis" in window;

  /* ---------- 取 zh 语音 ---------- */
  let voice = null;
  function pick() {
    if (!hasTTS) return;
    const vs = speechSynthesis.getVoices();
    voice = vs.find(v => /zh[-_]CN/i.test(v.lang)) || vs.find(v => /zh/i.test(v.lang)) || null;
  }
  if (hasTTS) { pick(); speechSynthesis.onvoiceschanged = pick; }

  /* ---------- .docx 解析(手写 ZIP 读取 + 浏览器解压) ---------- */
  async function inflateRaw(bytes) {
    if (!("DecompressionStream" in window))
      throw new Error("当前浏览器不支持解压 .docx,请改用 .txt 或升级到较新的 Chrome/Safari。");
    const ds = new DecompressionStream("deflate-raw");
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function extractDocx(arrayBuffer) {
    const data = new Uint8Array(arrayBuffer);
    const dv = new DataView(arrayBuffer);
    // 找 EOCD(中央目录尾)
    let eocd = -1;
    for (let i = data.length - 22; i >= 0 && i > data.length - 22 - 65536; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("不是有效的 .docx 文件");
    const cdOffset = dv.getUint32(eocd + 16, true);
    const cdCount = dv.getUint16(eocd + 10, true);
    let p = cdOffset, target = null;
    for (let n = 0; n < cdCount; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const compSize = dv.getUint32(p + 20, true);
      const fnLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const localOff = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(data.subarray(p + 46, p + 46 + fnLen));
      if (name === "word/document.xml") { target = { method, compSize, localOff }; break; }
      p += 46 + fnLen + extraLen + commentLen;
    }
    if (!target) throw new Error("文档内容异常,未找到正文");
    const lfn = dv.getUint16(target.localOff + 26, true);
    const lex = dv.getUint16(target.localOff + 28, true);
    const start = target.localOff + 30 + lfn + lex;
    const comp = data.subarray(start, start + target.compSize);
    const xmlBytes = target.method === 0 ? comp : await inflateRaw(comp);
    return xmlToText(new TextDecoder().decode(xmlBytes));
  }

  function xmlToText(xml) {
    let s = xml
      .replace(/<w:tab[^>]*\/?>/g, "\t")
      .replace(/<w:br[^>]*\/?>/g, "\n")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'");
    return s.replace(/\n{3,}/g, "\n\n").trim();
  }

  /* ---------- .txt(自动 UTF-8 / GBK) ---------- */
  function decodeText(buf) {
    let s = new TextDecoder("utf-8").decode(buf);
    if ((s.match(/�/g) || []).length > 3) {       // 乱码多→按 GBK 再试
      try { s = new TextDecoder("gbk").decode(buf); } catch (e) {}
    }
    return s.trim();
  }

  /* ---------- DOM ---------- */
  const fileInput = document.getElementById("docFile");
  const docName = document.getElementById("docName");
  const player = document.getElementById("readerPlayer");
  const docTitle = document.getElementById("docTitle");
  const readerText = document.getElementById("readerText");
  const rate = document.getElementById("rate");
  const rateVal = document.getElementById("rateVal");
  const playBtn = document.getElementById("playDoc");
  const pauseBtn = document.getElementById("pauseDoc");
  const stopBtn = document.getElementById("stopDoc");
  const saveBtn = document.getElementById("saveDoc");
  const archiveArea = document.getElementById("archiveArea");

  /* ---------- 朗读引擎(分句队列,稳健) ---------- */
  let chunks = [], idx = 0, playing = false, paused = false;

  function splitChunks(text) {
    return text.replace(/\r/g, "")
      .split(/(?<=[。！？!?；;\n])/)
      .map(s => s.trim()).filter(Boolean);
  }
  function escapeHtml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function loadText(text, title) {
    chunks = splitChunks(text);
    idx = 0;
    readerText.innerHTML = chunks
      .map((c, i) => `<span class="chunk" data-i="${i}">${escapeHtml(c)}</span>`).join("");
    docTitle.value = title || "";
    player.classList.remove("hidden");
    setBtns();
  }
  function highlight(i) {
    readerText.querySelectorAll(".chunk.reading").forEach(e => e.classList.remove("reading"));
    const el = readerText.querySelector(`.chunk[data-i="${i}"]`);
    if (el) { el.classList.add("reading"); el.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
  }
  function setBtns() {
    playBtn.textContent = playing && !paused ? "▶ 朗读中" : (paused ? "▶ 继续" : "▶ 朗读");
    pauseBtn.disabled = !playing;
    stopBtn.disabled = !playing;
  }
  function speakChunk(i) {
    if (i >= chunks.length) { stop(); return; }
    idx = i; highlight(i);
    const u = new SpeechSynthesisUtterance(chunks[i]);
    u.lang = "zh-CN"; if (voice) u.voice = voice; u.rate = parseFloat(rate.value);
    u.onend = () => { if (playing && !paused) speakChunk(i + 1); };
    speechSynthesis.speak(u);
  }
  function play() {
    if (!hasTTS) { alert("当前浏览器不支持朗读功能。"); return; }
    if (!chunks.length) return;
    speechSynthesis.cancel();
    if (paused) { paused = false; playing = true; setBtns(); speakChunk(idx); return; }
    playing = true; paused = false; setBtns(); speakChunk(idx);
  }
  function pauseToggle() {
    if (!playing) return;
    if (!paused) { paused = true; speechSynthesis.cancel(); pauseBtn.textContent = "▶ 继续"; playBtn.textContent = "▶ 继续"; }
    else { pauseBtn.textContent = "⏸ 暂停"; play(); }
  }
  function stop() {
    playing = false; paused = false;
    speechSynthesis.cancel();
    readerText.querySelectorAll(".chunk.reading").forEach(e => e.classList.remove("reading"));
    idx = 0; pauseBtn.textContent = "⏸ 暂停"; setBtns();
  }

  playBtn.onclick = play;
  pauseBtn.onclick = pauseToggle;
  stopBtn.onclick = stop;
  rate.oninput = () => { rateVal.textContent = parseFloat(rate.value).toFixed(2).replace(/0$/, "") + "×"; };

  /* ---------- 选文件 ---------- */
  fileInput.onchange = async () => {
    const f = fileInput.files[0];
    if (!f) return;
    docName.textContent = f.name;
    stop();
    try {
      let text;
      if (/\.docx$/i.test(f.name)) text = await extractDocx(await f.arrayBuffer());
      else text = decodeText(await f.arrayBuffer());
      if (!text) { alert("没读到文字内容(可能是扫描件或空文档)。"); return; }
      loadText(text, f.name.replace(/\.(docx|txt)$/i, ""));
    } catch (e) {
      alert("读取失败:" + e.message);
    }
  };

  /* ---------- 存档(localStorage) ---------- */
  const DOCS_KEY = "mc_docs_v1";
  function loadDocs() { try { return JSON.parse(localStorage.getItem(DOCS_KEY)) || []; } catch { return []; } }
  function saveDocs(a) { localStorage.setItem(DOCS_KEY, JSON.stringify(a)); }

  saveBtn.onclick = () => {
    if (!chunks.length) { alert("先选一个文档。"); return; }
    const title = (docTitle.value || "未命名").trim();
    const docs = loadDocs();
    docs.unshift({ id: Date.now(), title, text: chunks.join(""), savedAt: new Date().toLocaleString("zh-CN") });
    try { saveDocs(docs); } catch (e) { alert("存档失败:文档太大,超出本地存储上限。"); return; }
    renderArchive();
    saveBtn.textContent = "✓ 已存档";
    setTimeout(() => saveBtn.textContent = "💾 存档,以后反复听", 1500);
  };

  function renderArchive() {
    const docs = loadDocs();
    if (!docs.length) { archiveArea.innerHTML = ""; return; }
    archiveArea.innerHTML = `<div class="stat-card"><h3>我的存档(点开即听)</h3>${
      docs.map(d => `
        <div class="arch-row" data-id="${d.id}">
          <div class="arch-info">
            <div class="arch-title">${escapeHtml(d.title)}</div>
            <div class="arch-date">${d.savedAt} · ${d.text.length} 字</div>
          </div>
          <button class="arch-play" data-id="${d.id}">▶ 听</button>
          <button class="arch-del" data-id="${d.id}">删</button>
        </div>`).join("")
    }</div>`;
    archiveArea.querySelectorAll(".arch-play").forEach(b => b.onclick = () => {
      const d = loadDocs().find(x => x.id == b.dataset.id);
      if (d) { loadText(d.text, d.title); player.scrollIntoView({ behavior: "smooth", block: "start" }); play(); }
    });
    archiveArea.querySelectorAll(".arch-del").forEach(b => b.onclick = () => {
      if (!confirm("删除这条存档?")) return;
      saveDocs(loadDocs().filter(x => x.id != b.dataset.id));
      renderArchive();
    });
  }

  renderArchive();
})();
