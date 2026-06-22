"use strict";

/* ============ 能力检测 ============ */
const hasTTS = "speechSynthesis" in window;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const hasASR = !!SR;
const hasRec = !!(navigator.mediaDevices && window.MediaRecorder);

/* ============ 持久化的练习记录 ============ */
// stats[hanzi] = { attempts, correct }
const STATS_KEY = "mc_stats_v1";
function loadStats() {
  try { return JSON.parse(localStorage.getItem(STATS_KEY)) || {}; }
  catch { return {}; }
}
function saveStats(s) { localStorage.setItem(STATS_KEY, JSON.stringify(s)); }
let stats = loadStats();

function recordResult(hanzi, ok) {
  const e = stats[hanzi] || { attempts: 0, correct: 0 };
  e.attempts += 1;
  if (ok) e.correct += 1;
  stats[hanzi] = e;
  saveStats(stats);
}
function errorRate(hanzi) {
  const e = stats[hanzi];
  if (!e || e.attempts === 0) return 0;
  return 1 - e.correct / e.attempts;
}

/* ============ TTS:播放标准发音 ============ */
let zhVoice = null;
function pickVoice() {
  if (!hasTTS) return;
  const vs = speechSynthesis.getVoices();
  zhVoice = vs.find(v => /zh[-_]CN/i.test(v.lang)) ||
            vs.find(v => /zh/i.test(v.lang)) || null;
}
if (hasTTS) {
  pickVoice();
  speechSynthesis.onvoiceschanged = pickVoice;
}
function speak(text) {
  if (!hasTTS) { showBanner("当前浏览器不支持朗读功能,请用 Chrome / Edge / Safari。"); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "zh-CN";
  if (zhVoice) u.voice = zhVoice;
  u.rate = 0.85;
  speechSynthesis.speak(u);
}

/* ============ 录音 + 回放 ============ */
let mediaRecorder = null;
let recChunks = [];
let lastRecURL = null;

async function startRecording(onStop) {
  if (!hasRec) { showBanner("当前环境不支持录音(需 HTTPS 或 localhost,并授权麦克风)。"); return false; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recChunks = [];
    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = e => { if (e.data.size) recChunks.push(e.data); };
    mediaRecorder.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      const blob = new Blob(recChunks, { type: mediaRecorder.mimeType || "audio/webm" });
      if (lastRecURL) URL.revokeObjectURL(lastRecURL);
      lastRecURL = URL.createObjectURL(blob);
      onStop && onStop(lastRecURL);
    };
    mediaRecorder.start();
    return true;
  } catch (err) {
    showBanner("无法访问麦克风:" + err.message);
    return false;
  }
}
function stopRecording() {
  if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop();
}

/* ============ 语音识别(自动判分,辅助) ============ */
// 返回 Promise<string> 识别到的文本;不支持则 reject
function recognizeOnce() {
  return new Promise((resolve, reject) => {
    if (!hasASR) { reject("no-asr"); return; }
    const r = new SR();
    r.lang = "zh-CN";
    r.interimResults = false;
    r.maxAlternatives = 3;
    let done = false;
    r.onresult = e => {
      done = true;
      const alts = [];
      for (let i = 0; i < e.results[0].length; i++) alts.push(e.results[0][i].transcript);
      resolve(alts);
    };
    r.onerror = e => { if (!done) reject(e.error || "asr-error"); };
    r.onend = () => { if (!done) reject("no-speech"); };
    try { r.start(); } catch (e) { reject("start-failed"); }
  });
}

/* 判定:在识别候选里找目标字 / 对立字 */
function judge(alts, target, counterpart) {
  const joined = alts.join(" ");
  if (joined.includes(target.hanzi) || alts.some(a => a.includes(target.word))) return "correct";
  if (joined.includes(counterpart.hanzi) || alts.some(a => a.includes(counterpart.word))) return "swapped";
  return "unclear";
}

/* ============ Banner 提示 ============ */
let bannerTimer = null;
function showBanner(msg, persist) {
  const b = document.getElementById("banner");
  b.textContent = msg;
  b.classList.remove("hidden");
  clearTimeout(bannerTimer);
  if (!persist) bannerTimer = setTimeout(() => b.classList.add("hidden"), 4000);
}

/* ============ Tab 切换 ============ */
document.getElementById("tabs").addEventListener("click", e => {
  const btn = e.target.closest(".tab");
  if (!btn) return;
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t === btn));
  const tab = btn.dataset.tab;
  document.querySelectorAll(".panel").forEach(p =>
    p.classList.toggle("active", p.id === "panel-" + tab));
  if (tab === "stats") renderStats();
});

/* ============ 字词训练 ============ */
let curGroup = 0;
let curPair = 0;

function visiblePairs(group) {
  const onlyWrong = document.getElementById("onlyWrong").checked;
  if (!onlyWrong) return group.pairs;
  const filtered = group.pairs.filter(p =>
    errorRate(p.n.hanzi) > 0 || errorRate(p.ng.hanzi) > 0);
  return filtered.length ? filtered : group.pairs;
}

function renderGroupBar() {
  const bar = document.getElementById("groupBar");
  bar.innerHTML = "";
  NASAL_GROUPS.forEach((g, i) => {
    const c = document.createElement("div");
    c.className = "group-chip" + (i === curGroup ? " active" : "");
    c.textContent = g.label;
    c.onclick = () => { curGroup = i; curPair = 0; renderDrill(); };
    bar.appendChild(c);
  });
}

function renderDrill() {
  renderGroupBar();
  const group = NASAL_GROUPS[curGroup];
  const pairs = visiblePairs(group);
  if (curPair >= pairs.length) curPair = 0;
  const pair = pairs[curPair];
  document.getElementById("drillCounter").textContent = `${curPair + 1} / ${pairs.length}`;

  const area = document.getElementById("cardArea");
  area.innerHTML = `
    <div class="card">
      <div class="tip">${group.tip}</div>
      <div class="pair-row">
        ${sylHTML(pair.n, "front", "前鼻音")}
        ${sylHTML(pair.ng, "back", "后鼻音")}
      </div>
      <div class="actions">
        <button class="btn-rec" id="recBtn">${hasRec ? "🎙 跟读录音" : "🎙 录音(不可用)"}</button>
        <button class="btn-play" id="playBtn" disabled>▶ 回放我的</button>
      </div>
      <div class="feedback" id="feedback"></div>
    </div>`;

  // 点字 → 播放标准音并选中(决定录音判定哪个字)
  let selected = null;
  area.querySelectorAll(".syl").forEach(el => {
    el.onclick = () => {
      area.querySelectorAll(".syl").forEach(s => s.classList.remove("selected"));
      el.classList.add("selected");
      selected = el.dataset.which;
      speak(el.dataset.word);
    };
  });

  const recBtn = document.getElementById("recBtn");
  const playBtn = document.getElementById("playBtn");
  const fb = document.getElementById("feedback");
  let recording = false;

  recBtn.onclick = async () => {
    if (!selected) { showBanner("先点上面任意一个字,听标准发音,再录音练它。"); return; }
    const target = selected === "n" ? pair.n : pair.ng;
    const counterpart = selected === "n" ? pair.ng : pair.n;

    if (!recording) {
      // 同时:录音(用于回放) + 语音识别(用于判分)
      const ok = await startRecording(url => {
        playBtn.disabled = false;
        playBtn.onclick = () => new Audio(url).play();
      });
      if (!ok) return;
      recording = true;
      recBtn.classList.add("recording");
      recBtn.textContent = "■ 停止";
      fb.className = "feedback";

      // 并行跑识别(若支持)
      recognizeASR(target, counterpart, fb);
    } else {
      stopRecording();
      recording = false;
      recBtn.classList.remove("recording");
      recBtn.textContent = "🎙 跟读录音";
    }
  };
}

function recognizeASR(target, counterpart, fb) {
  if (!hasASR) {
    fb.className = "feedback warn show";
    fb.innerHTML = "本浏览器不支持自动判分。请用「▶ 回放我的」对比标准发音自评(Chrome / 安卓 Chrome 支持自动判分)。";
    return;
  }
  recognizeOnce().then(alts => {
    const verdict = judge(alts, target, counterpart);
    const heard = `<span class="heard">「${alts[0]}」</span>`;
    if (verdict === "correct") {
      recordResult(target.hanzi, true);
      fb.className = "feedback ok show";
      fb.innerHTML = `✅ 听清了 ${heard},发音到位!`;
    } else if (verdict === "swapped") {
      recordResult(target.hanzi, false);
      const dir = target.pinyin.includes("ng")
        ? "你把后鼻音读成了前鼻音(鼻音收太前)。试着把舌根抬高、声音往后送。"
        : "你把前鼻音读成了后鼻音(鼻音拖太后)。试着舌尖顶住上齿龈、口型收一点。";
      fb.className = "feedback bad show";
      fb.innerHTML = `❌ 听成了 ${heard}。${dir}`;
    } else {
      fb.className = "feedback warn show";
      fb.innerHTML = `🤔 没听准(识别为 ${heard})。环境太吵或读得太轻?用「▶ 回放我的」自己对比一下标准音。`;
    }
  }).catch(err => {
    fb.className = "feedback warn show";
    if (err === "no-speech") fb.innerHTML = "没听到声音,靠近麦克风再读一遍,或用「▶ 回放我的」自评。";
    else fb.innerHTML = "自动判分不可用,请用「▶ 回放我的」对比标准发音自评。";
  });
}

function sylHTML(s, cls, label) {
  return `
    <div class="syl ${cls}" data-which="${cls === "front" ? "n" : "ng"}" data-word="${s.word}">
      <div class="hz">${s.hanzi}</div>
      <div class="py">${s.pinyin}</div>
      <div class="wd">${s.word}</div>
      <span class="badge">${label}</span>
    </div>`;
}

document.getElementById("nextBtn").onclick = () => {
  const pairs = visiblePairs(NASAL_GROUPS[curGroup]);
  curPair = (curPair + 1) % pairs.length;
  renderDrill();
};
document.getElementById("prevBtn").onclick = () => {
  const pairs = visiblePairs(NASAL_GROUPS[curGroup]);
  curPair = (curPair - 1 + pairs.length) % pairs.length;
  renderDrill();
};
document.getElementById("onlyWrong").onchange = () => { curPair = 0; renderDrill(); };

/* ============ 句子跟读 ============ */
let curSent = 0;
function renderSentence() {
  const s = SENTENCES[curSent];
  const area = document.getElementById("sentenceArea");
  area.innerHTML = `
    <div class="card">
      <div class="sentence-focus">第 ${curSent + 1} / ${SENTENCES.length} 句 · 重点:${s.focus}</div>
      <div class="sentence-text">${s.text}</div>
      <div class="actions">
        <button class="btn-listen" id="sListen">▶ 听标准</button>
        <button class="btn-rec" id="sRec">${hasRec ? "🎙 跟读" : "🎙 不可用"}</button>
        <button class="btn-play" id="sPlay" disabled>▶ 回放</button>
      </div>
      <div class="transcript" id="sTrans"></div>
    </div>`;

  document.getElementById("sListen").onclick = () => speak(s.text);

  const sRec = document.getElementById("sRec");
  const sPlay = document.getElementById("sPlay");
  const trans = document.getElementById("sTrans");
  let recording = false;

  sRec.onclick = async () => {
    if (!recording) {
      const ok = await startRecording(url => {
        sPlay.disabled = false;
        sPlay.onclick = () => new Audio(url).play();
      });
      if (!ok) return;
      recording = true;
      sRec.classList.add("recording");
      sRec.textContent = "■ 停止";
      trans.classList.remove("show");
      if (hasASR) {
        recognizeOnce().then(alts => {
          trans.classList.add("show");
          trans.innerHTML = `<div class="label">识别到你说的是:</div>${alts[0]}<div class="label" style="margin-top:6px">对照上面原句,逐字检查前后鼻音是否一致。</div>`;
        }).catch(() => {});
      }
    } else {
      stopRecording();
      recording = false;
      sRec.classList.remove("recording");
      sRec.textContent = "🎙 跟读";
    }
  };
}
document.getElementById("nextSent").onclick = () => { curSent = (curSent + 1) % SENTENCES.length; renderSentence(); };
document.getElementById("prevSent").onclick = () => { curSent = (curSent - 1 + SENTENCES.length) % SENTENCES.length; renderSentence(); };

/* ============ 进度 ============ */
function renderStats() {
  const area = document.getElementById("statsArea");
  const rows = [];
  NASAL_GROUPS.forEach(g => g.pairs.forEach(p => {
    [p.n, p.ng].forEach(s => {
      const e = stats[s.hanzi];
      if (e && e.attempts > 0) rows.push({ ...s, ...e, err: errorRate(s.hanzi) });
    });
  }));
  if (!rows.length) {
    area.innerHTML = `<div class="empty">还没有练习记录。<br>去「字词训练」点字、录音,记录会自动出现在这里。</div>`;
    return;
  }
  rows.sort((a, b) => b.err - a.err || b.attempts - a.attempts);
  const totalAtt = rows.reduce((s, r) => s + r.attempts, 0);
  const totalCor = rows.reduce((s, r) => s + r.correct, 0);
  const overall = totalAtt ? Math.round((totalCor / totalAtt) * 100) : 0;

  area.innerHTML = `
    <div class="stat-card">
      <h3>总体准确率:${overall}%（共练 ${totalAtt} 次）</h3>
    </div>
    <div class="stat-card">
      <h3>最需要加强的音(按错误率排序)</h3>
      ${rows.map(r => {
        const acc = Math.round((r.correct / r.attempts) * 100);
        return `<div class="stat-row">
          <span><span class="hz">${r.hanzi}</span> <span style="color:var(--brand)">${r.pinyin}</span></span>
          <span style="color:var(--muted);font-size:13px">${r.correct}/${r.attempts}</span>
          <span class="rate-bar"><i style="width:${acc}%"></i></span>
        </div>`;
      }).join("")}
    </div>`;
}
document.getElementById("resetStats").onclick = () => {
  if (confirm("确定清空所有练习记录?")) { stats = {}; saveStats(stats); renderStats(); }
};

/* ============ 启动 ============ */
renderDrill();
renderSentence();

if (!hasASR) {
  showBanner("提示:自动判分需 Chrome / Edge / 安卓 Chrome。其它浏览器仍可「听标准 + 录音回放」自评。", true);
}

/* Service Worker:离线可用 */
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
