"use strict";
/* ============ 路演陪练(B-lite,零成本) ============
   录音时实时采集音量包络(不依赖"转文字",绕开 iOS Safari 网页转写限制),
   结束后从包络算:总时长 / 有效说话时长 / 语速 / 停顿 / 音量稳定度,并给改进建议。
   录音与分析全程在本机,不上传。 */
(function () {
  const hasRec = !!(navigator.mediaDevices && window.MediaRecorder);
  const AC = window.AudioContext || window.webkitAudioContext;

  const scriptEl = document.getElementById("scriptText");
  const live = document.getElementById("recLive");
  const recTime = document.getElementById("recTime");
  const volBar = document.getElementById("volBar");
  const rehBtn = document.getElementById("rehBtn");
  const rehPlay = document.getElementById("rehPlay");
  const resultEl = document.getElementById("rehResult");
  const historyEl = document.getElementById("rehHistory");

  const SAMPLE_MS = 50;            // 采样间隔
  const PAUSE_MIN_S = 0.35;        // 静音多久算一次"停顿"

  let recording = false;
  let audioCtx, analyser, srcNode, stream, mediaRecorder;
  let chunks = [], lastURL = null;
  let samples = [], startTs = 0, sampleTimer = null, uiTimer = null;

  /* ---------- 录音 + 实时采样 ---------- */
  rehBtn.onclick = async () => {
    if (recording) { stop(); return; }
    if (!hasRec || !AC) { alert("当前浏览器不支持录音分析,请用 Safari / Chrome,并在 https 下授权麦克风。"); return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) { alert("无法访问麦克风:" + e.message); return; }

    audioCtx = new AC();
    if (audioCtx.state === "suspended") await audioCtx.resume();
    srcNode = audioCtx.createMediaStreamSource(stream);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048;
    srcNode.connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);

    // 录音存 blob 供回放
    chunks = [];
    try {
      mediaRecorder = new MediaRecorder(stream);
      mediaRecorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      mediaRecorder.onstop = () => {
        const blob = new Blob(chunks, { type: mediaRecorder.mimeType || "audio/mp4" });
        if (lastURL) URL.revokeObjectURL(lastURL);
        lastURL = URL.createObjectURL(blob);
        rehPlay.disabled = false;
        rehPlay.onclick = () => new Audio(lastURL).play();
      };
      mediaRecorder.start();
    } catch (e) { /* 个别机型 MediaRecorder 不稳,分析仍可用,只是不能回放 */ }

    samples = [];
    startTs = Date.now();
    sampleTimer = setInterval(() => {
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
      const rms = Math.sqrt(sum / buf.length);
      samples.push(rms);
      volBar.style.width = Math.min(100, rms * 280) + "%";
    }, SAMPLE_MS);

    uiTimer = setInterval(() => {
      const s = Math.floor((Date.now() - startTs) / 1000);
      recTime.textContent = String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
    }, 250);

    recording = true;
    rehBtn.classList.add("recording");
    rehBtn.textContent = "■ 停止并分析";
    live.classList.remove("hidden");
    resultEl.innerHTML = "";
  };

  function stop() {
    recording = false;
    rehBtn.classList.remove("recording");
    rehBtn.textContent = "🎙 开始陪练";
    clearInterval(sampleTimer); clearInterval(uiTimer);
    volBar.style.width = "0%";
    live.classList.add("hidden");
    const dur = (Date.now() - startTs) / 1000;
    try { mediaRecorder && mediaRecorder.state !== "inactive" && mediaRecorder.stop(); } catch (e) {}
    if (stream) stream.getTracks().forEach(t => t.stop());
    if (audioCtx) audioCtx.close();
    if (dur < 2 || samples.length < 20) { resultEl.innerHTML = `<div class="card"><div class="empty">录音太短了,讲至少几句话再停。</div></div>`; return; }
    render(analyze(samples, dur, scriptEl.value));
  }

  /* ---------- 分析 ---------- */
  function analyze(s, dur, script) {
    const n = s.length;
    const dt = dur / n;                          // 每个采样代表的秒数
    const peak = Math.max(...s);
    const sorted = [...s].sort((a, b) => a - b);
    const p5 = sorted[Math.floor(n * 0.05)];     // 本底噪声(最安静的 5%)
    const p90 = sorted[Math.floor(n * 0.90)];    // 说话音量
    const thr = Math.max(p5 + 0.12 * (p90 - p5), peak * 0.05);  // 噪声与说话之间取低位

    // 停顿:只统计连续静音 ≥ PAUSE_MIN_S 的段(忽略字词间的微小间隙)
    let pauses = 0, longest = 0, run = 0, pauseFrames = 0;
    const flush = () => {
      if (run * dt >= PAUSE_MIN_S) { pauses++; pauseFrames += run; longest = Math.max(longest, run * dt); }
      run = 0;
    };
    for (let i = 0; i < n; i++) { if (s[i] < thr) run++; else flush(); }
    flush();
    const pauseSec = pauseFrames * dt;
    const speakSec = Math.max(0.1, dur - pauseSec);

    // 音量(只看有声帧)
    const voiced = s.filter(x => x >= thr);
    const mean = voiced.reduce((a, b) => a + b, 0) / (voiced.length || 1);
    const sd = Math.sqrt(voiced.reduce((a, b) => a + (b - mean) ** 2, 0) / (voiced.length || 1));
    const cv = mean ? sd / mean : 0;

    // 语速
    const chars = (script.match(/[一-龥]/g) || []).length;
    let pace, paceMode;
    if (chars >= 10) { pace = Math.round(chars / (speakSec / 60)); paceMode = "exact"; }
    else { pace = Math.round(estimateSyllables(s, thr, dt) / (speakSec / 60)); paceMode = "estimate"; }

    return {
      dur, speakSec, pauseSec, pauses, longest,
      pauseRatio: pauseSec / dur, cv, pace, paceMode, chars
    };
  }

  // 数音节:平滑后数能量峰(每个音节≈一个能量峰),仅用于无讲稿时的粗估
  function estimateSyllables(s, thr, dt) {
    const w = 3, sm = [];
    for (let i = 0; i < s.length; i++) {
      let a = 0, c = 0;
      for (let j = i - w; j <= i + w; j++) if (s[j] != null) { a += s[j]; c++; }
      sm.push(a / c);
    }
    const minGap = Math.max(1, Math.round(0.12 / dt));   // 峰间最小间隔 ~0.12s
    let count = 0, last = -minGap;
    for (let i = 1; i < sm.length - 1; i++) {
      if (sm[i] > thr && sm[i] >= sm[i - 1] && sm[i] > sm[i + 1] && i - last >= minGap) { count++; last = i; }
    }
    return count;
  }

  /* ---------- 渲染 ---------- */
  const fmt = s => (s >= 60 ? Math.floor(s / 60) + "分" : "") + (s % 60 < 10 && s >= 60 ? "0" : "") + Math.round(s % 60) + "秒";

  function render(r) {
    const sugg = suggestions(r);
    const paceLabel = r.paceMode === "exact" ? `${r.pace} 字/分` : `${r.pace} 字/分(估算)`;
    resultEl.innerHTML = `
      <div class="card">
        <h3 style="margin:0 0 12px">本次陪练分析</h3>
        <div class="metric-grid">
          ${metric("总时长", fmt(r.dur))}
          ${metric("有效说话", fmt(r.speakSec))}
          ${metric("语速", paceLabel)}
          ${metric("停顿次数", r.pauses + " 次")}
          ${metric("最长停顿", r.longest.toFixed(1) + " 秒")}
          ${metric("停顿占比", Math.round(r.pauseRatio * 100) + "%")}
        </div>
        <div class="sugg">${sugg.map(t => `<div class="sugg-item">${t}</div>`).join("")}</div>
        <button class="ghost" id="rehSave" style="margin-top:12px">📌 存入历史(看进步)</button>
      </div>`;
    document.getElementById("rehSave").onclick = () => { saveHist(r); flashSaved(); };
  }
  function metric(k, v) { return `<div class="metric"><div class="mk">${k}</div><div class="mv">${v}</div></div>`; }

  function suggestions(r) {
    const out = [];
    const p = r.pace, exact = r.paceMode === "exact";
    if (p < 180) out.push(`🐢 语速偏慢(${p} 字/分${exact ? "" : ",估"}),路演可适当加快,维持听众注意力。`);
    else if (p <= 260) out.push(`✅ 语速适中(${p} 字/分${exact ? "" : ",估"}),很适合路演。`);
    else if (p <= 300) out.push(`⚡ 语速偏快(${p} 字/分${exact ? "" : ",估"}),关键数据和结论处记得放慢强调。`);
    else out.push(`🏃 语速过快(${p} 字/分${exact ? "" : ",估"}),听众容易跟不上,整体放慢、多留停顿。`);

    if (r.pauseRatio < 0.06) out.push("🎯 几乎没有停顿。适当停顿能突出重点、给自己换气,别一口气冲到底。");
    else if (r.pauseRatio > 0.35) out.push(`⏸ 停顿偏多(占 ${Math.round(r.pauseRatio * 100)}%),可能有迟疑;熟悉稿子后会更连贯。`);
    if (r.longest > 2.5) out.push(`⚠️ 出现 ${r.longest.toFixed(1)} 秒的长停顿,留意是不是卡壳了。`);

    if (r.cv > 0.6) out.push("🔊 音量起伏较大(常见于句尾泄气),练习让句子结尾也保持力度。");
    else out.push("🔊 音量较稳,保持。");

    if (!exact) out.push("💡 想让语速更准,把讲稿粘到上面输入框再录一次即可。");
    out.push("📝 口头禅(嗯/那个/然后)、措辞和结构层面的点评:用「速记」口述要点或把稿子粘给我,我来逐条改。");
    return out;
  }

  /* ---------- 历史 ---------- */
  const KEY = "mc_rehearse_v1";
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
  const store = a => localStorage.setItem(KEY, JSON.stringify(a));
  let savedFlag = false;

  function saveHist(r) {
    const list = load();
    list.unshift({
      id: Date.now(), date: new Date().toLocaleString("zh-CN"),
      dur: Math.round(r.dur), pace: r.pace, paceMode: r.paceMode,
      pauses: r.pauses, pauseRatio: Math.round(r.pauseRatio * 100)
    });
    try { store(list.slice(0, 50)); } catch {}
    renderHist();
  }
  function flashSaved() {
    const b = document.getElementById("rehSave");
    if (b) { b.textContent = "✓ 已存入历史"; b.disabled = true; }
  }
  function renderHist() {
    const list = load();
    if (!list.length) { historyEl.innerHTML = ""; return; }
    historyEl.innerHTML = `<div class="stat-card"><h3>陪练历史(看进步)</h3>${
      list.map(h => `
        <div class="stat-row">
          <span style="font-size:13px">${h.date}</span>
          <span style="font-size:13px;color:var(--muted)">${fmt(h.dur)} · ${h.pace}字/分${h.paceMode === "estimate" ? "(估)" : ""} · 停${h.pauses}次</span>
          <button class="arch-del" data-id="${h.id}">删</button>
        </div>`).join("")
    }</div>`;
    historyEl.querySelectorAll(".arch-del").forEach(b => b.onclick = () => {
      store(load().filter(x => x.id != b.dataset.id)); renderHist();
    });
  }

  renderHist();
})();
