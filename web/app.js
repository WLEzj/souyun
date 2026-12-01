"use strict";

/* ---------- 数据源 ---------- */
const R = window.RHYME_DATA;
const ORDER = R ? R.order : [];
const orderIndex = new Map(ORDER.map((r, i) => [r, i]));

/* ---------- DOM ---------- */
const $ = (id) => document.getElementById(id);
const textInput = $("textInput");
const queryBtn = $("queryBtn");
const exampleBtn = $("exampleBtn");
const clearBtn = $("clearBtn");
const dataWarning = $("dataWarning");
const statPanel = $("statPanel");
const statGrid = $("statGrid");
const toneRow = $("toneRow");
const overviewPanel = $("overviewPanel");
const overviewGrid = $("overviewGrid");
const filterGroup = $("filterGroup");
const unusedHint = $("unusedHint");
const resultsPanel = $("resultsPanel");
const groupList = $("groupList");
const copyBtn = $("copyBtn");
const detailsPanel = $("detailsPanel");
const detailsBody = $("detailsBody");
const recordPanel = $("recordPanel");
const recordLabel = $("recordLabel");
const recordBtn = $("recordBtn");
const usedCount = $("usedCount");
const clearHistoryBtn = $("clearHistoryBtn");
const historyList = $("historyList");
const toastEl = $("toast");
const tileTooltip = $("tileTooltip");

/* ---------- 本地存储 ---------- */
const LS_USED = "souyun_used_rhymes_v1";
const LS_HISTORY = "souyun_history_v1";

function loadUsed() {
  try {
    return JSON.parse(localStorage.getItem(LS_USED)) || {};
  } catch {
    return {};
  }
}
function saveUsed(obj) {
  localStorage.setItem(LS_USED, JSON.stringify(obj));
}
function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(LS_HISTORY)) || [];
  } catch {
    return [];
  }
}
function saveHistory(arr) {
  localStorage.setItem(LS_HISTORY, JSON.stringify(arr));
}

/* ---------- 工具 ---------- */
function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

let toastTimer = null;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 2200);
}

/* ---------- 韵部元信息（按 106 部顺序推导） ---------- */
function metaOf(index) {
  if (index < 15) return { seg: "上平", cls: "seg-ping", tone: "平", ping: true };
  if (index < 30) return { seg: "下平", cls: "seg-ping", tone: "平", ping: true };
  if (index < 59) return { seg: "上声", cls: "seg-shang", tone: "上", ping: false };
  if (index < 89) return { seg: "去声", cls: "seg-qu", tone: "去", ping: false };
  return { seg: "入声", cls: "seg-ru", tone: "入", ping: false };
}

/* ---------- 拆字 ---------- */
function splitTerms(text) {
  const seen = new Set();
  const out = [];
  for (const ch of text) {
    if (/[一-鿿]/.test(ch) && !seen.has(ch)) {
      seen.add(ch);
      out.push(ch);
    }
  }
  return out;
}

/* ---------- 查韵（本地字典） ---------- */
function lookupChar(ch) {
  const variants = [];
  // 数据以简体字为键；繁体输入先转简体（t2s）再查，简体输入直接查。
  if (R.t2s && R.t2s[ch]) {
    for (const v of R.t2s[ch]) variants.push(v);
  }
  variants.push(ch);

  const rhymes = new Set();
  for (const v of variants) {
    const list = R.chars[v];
    if (list) {
      for (const r of list) rhymes.add(r);
    }
  }
  return [...rhymes].sort((a, b) => (orderIndex.get(a) ?? 1e6) - (orderIndex.get(b) ?? 1e6));
}

function analyze(terms) {
  const details = terms.map((ch) => ({ ch, rhymes: lookupChar(ch) }));
  const groupsMap = new Map();
  for (const d of details) {
    for (const r of d.rhymes) {
      if (!groupsMap.has(r)) groupsMap.set(r, []);
      groupsMap.get(r).push(d.ch);
    }
  }
  const groups = ORDER.filter((r) => groupsMap.has(r)).map((r) => ({
    rhyme: r,
    chars: groupsMap.get(r),
  }));
  return { terms, details, groups };
}

/* ---------- 状态 ---------- */
let lastResult = null;
let currentHitRhymes = [];
let currentFilter = "all";

/* ---------- 渲染：统计 ---------- */
function renderStats(result) {
  const total = result.terms.length;
  const found = result.details.filter((d) => d.rhymes.length).length;
  const multi = result.details.filter((d) => d.rhymes.length > 1).length;
  const hitRhymes = result.groups.length;

  statGrid.innerHTML = [
    ["拆分单字", total],
    ["命中单字", found],
    ["命中韵部", hitRhymes],
    ["多音字", multi],
  ]
    .map(
      ([name, value]) =>
        `<div class="stat-item"><span class="name">${name}</span><span class="value">${value}</span></div>`,
    )
    .join("");

  const segs = { 上平: new Set(), 下平: new Set(), 上声: new Set(), 去声: new Set(), 入声: new Set() };
  for (const d of result.details) {
    for (const r of d.rhymes) segs[metaOf(orderIndex.get(r)).seg].add(d.ch);
  }
  const pingSet = new Set([...segs["上平"], ...segs["下平"]]);
  const zeSet = new Set([...segs["上声"], ...segs["去声"], ...segs["入声"]]);

  let html = `<span class="tone-chip ping">平 <b>${pingSet.size}</b></span>`;
  html += `<span class="tone-chip ze">仄 <b>${zeSet.size}</b></span>`;
  for (const seg of ["上平", "下平", "上声", "去声", "入声"]) {
    html += `<span class="tone-chip">${seg} <b>${segs[seg].size}</b></span>`;
  }
  toneRow.innerHTML = html;
}

/* ---------- 渲染：韵部总览 ---------- */
function computeLastUsedMap() {
  const map = {};
  for (const h of loadHistory()) {
    if (!h || !h.time) continue;
    for (const r of h.rhymes || []) {
      if (!map[r] || h.time > map[r]) map[r] = h.time;
    }
  }
  return map;
}

function formatDate(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

function renderOverview() {
  const used = loadUsed();
  const lastUsedMap = computeLastUsedMap();
  const hits = new Set(currentHitRhymes);
  let unusedTotal = 0;

  overviewGrid.innerHTML = ORDER.map((r) => {
    const i = orderIndex.get(r);
    const m = metaOf(i);
    const isHit = hits.has(r);
    const count = used[r] || 0;
    const isUsed = count > 0;
    if (!isUsed) unusedTotal += 1;

    const state = isHit ? "hit" : isUsed ? "used" : "fresh";
    const mark = isHit ? "中" : isUsed ? "✓" : "";
    const show = filterMatch(state, isUsed);
    const last = lastUsedMap[r] ? formatDate(lastUsedMap[r]) : "";

    return `<button class="tile ${m.cls} ${state} ${show ? "" : "filtered-out"}"
      data-rhyme="${escapeHtml(r)}"
      data-seg="${m.seg}（${m.ping ? "平" : "仄"}）"
      data-usage="${isUsed ? `已用 ${count} 次` : "未使用"}"
      data-last="${last ? `最近使用：${last}` : ""}">
      <span class="tile-mark">${mark}</span>
      <span class="tile-rhyme">${escapeHtml(r)}</span>
      <span class="tile-tone">${m.tone}</span>
    </button>`;
  }).join("");

  unusedHint.textContent = `还有 ${unusedTotal} 个韵部从未使用`;
}

function filterMatch(state, isUsed) {
  switch (currentFilter) {
    case "hit":
      return state === "hit";
    case "unused":
      return !isUsed;
    case "used":
      return isUsed;
    default:
      return true;
  }
}

/* ---------- 韵部总览：悬浮提示 ---------- */
function showTooltip(tile, event) {
  const r = tile.dataset.rhyme || "";
  const seg = tile.dataset.seg || "";
  const usage = tile.dataset.usage || "";
  const last = tile.dataset.last || "";

  let html = `<div class="tip-title">${escapeHtml(r)}<span class="tip-meta">${escapeHtml(seg)}</span></div>`;
  html += `<div>${escapeHtml(usage)}</div>`;
  if (last) html += `<div class="tip-last">${escapeHtml(last)}</div>`;

  tileTooltip.innerHTML = html;
  tileTooltip.hidden = false;
  moveTooltip(event);
}

function moveTooltip(event) {
  const pad = 16;
  let x = event.clientX + pad;
  let y = event.clientY + pad;
  const rect = tileTooltip.getBoundingClientRect();
  if (x + rect.width > window.innerWidth - 8) x = event.clientX - rect.width - pad;
  if (y + rect.height > window.innerHeight - 8) y = event.clientY - rect.height - pad;
  tileTooltip.style.left = `${Math.max(8, x)}px`;
  tileTooltip.style.top = `${Math.max(8, y)}px`;
}

function hideTooltip() {
  tileTooltip.hidden = true;
}

/* ---------- 渲染：分组结果 ---------- */
function renderGroups(result) {
  if (!result.groups.length) {
    groupList.innerHTML = '<p class="panel-note">没有命中任何韵部。</p>';
    return;
  }
  const detailMap = new Map(result.details.map((d) => [d.ch, d.rhymes.length]));

  groupList.innerHTML = result.groups
    .map((g) => {
      const m = metaOf(orderIndex.get(g.rhyme));
      return `<article class="group-item">
        <div class="group-head">
          <span class="group-rhyme">${escapeHtml(g.rhyme)}</span>
          <span class="group-tone">${m.seg} · ${m.ping ? "平" : "仄"}</span>
        </div>
        <div class="group-terms">
          ${g.chars
            .map((ch) => {
              const isMulti = (detailMap.get(ch) || 0) > 1;
              return `<span class="chip ${isMulti ? "multi" : ""}">${escapeHtml(ch)}</span>`;
            })
            .join("")}
        </div>
      </article>`;
    })
    .join("");
}

/* ---------- 渲染：逐字明细 ---------- */
function renderDetails(result) {
  detailsBody.innerHTML = result.details
    .map((d) => {
      if (!d.rhymes.length) {
        return `<tr>
          <td><span class="big-char">${escapeHtml(d.ch)}</span></td>
          <td>—</td><td>—</td><td>—</td>
          <td><span class="badge miss">未命中</span></td>
        </tr>`;
      }
      const rhymes = d.rhymes.join("、");
      const tones = d.rhymes.map((r) => metaOf(orderIndex.get(r)).tone).join("、");
      const flags = d.rhymes.map((r) => metaOf(orderIndex.get(r)).ping);
      const allPing = flags.every(Boolean);
      const allZe = flags.every((v) => !v);
      const pz = allPing
        ? '<span class="pingze-ping">平</span>'
        : allZe
          ? '<span class="pingze-ze">仄</span>'
          : "平 / 仄";
      const badge =
        d.rhymes.length > 1
          ? '<span class="badge multi">多音</span>'
          : '<span class="badge ok">已命中</span>';

      return `<tr>
        <td><span class="big-char">${escapeHtml(d.ch)}</span></td>
        <td>${escapeHtml(rhymes)}</td>
        <td>${escapeHtml(tones)}</td>
        <td>${pz}</td>
        <td>${badge}</td>
      </tr>`;
    })
    .join("");
}

/* ---------- 渲染：历史记录 ---------- */
function renderHistory() {
  const used = loadUsed();
  const totalUsed = Object.keys(used).length;
  usedCount.textContent = `已使用 ${totalUsed} / ${ORDER.length} 个韵部`;

  const hist = loadHistory();
  if (!hist.length) {
    historyList.innerHTML = '<p class="panel-note">还没有记录，查韵后可点击「记为已用一期」。</p>';
    return;
  }
  historyList.innerHTML = hist
    .map(
      (h, idx) => `<div class="history-item">
        <span class="h-label">${escapeHtml(h.label || `第 ${idx + 1} 期`)}</span>
        <span class="h-rhymes">${escapeHtml(h.rhymes.join("、"))}</span>
        <button class="h-del" data-idx="${idx}">删除</button>
      </div>`,
    )
    .join("");
}

/* ---------- 记一期 ---------- */
function recordPeriod() {
  if (!lastResult || !currentHitRhymes.length) {
    toast("先查韵，再记一期");
    return;
  }
  const label = recordLabel.value.trim();
  const used = loadUsed();
  for (const r of currentHitRhymes) used[r] = (used[r] || 0) + 1;
  saveUsed(used);

  const hist = loadHistory();
  hist.unshift({ label, rhymes: currentHitRhymes.slice(), time: Date.now() });
  saveHistory(hist);

  recordLabel.value = "";
  renderOverview();
  renderHistory();
  toast(`已记录一期（${currentHitRhymes.length} 个韵部）`);
}

function rebuildUsedFromHistory() {
  const used = {};
  for (const h of loadHistory()) {
    for (const r of h.rhymes) used[r] = (used[r] || 0) + 1;
  }
  saveUsed(used);
}

function deleteHistoryItem(idx) {
  const hist = loadHistory();
  hist.splice(idx, 1);
  saveHistory(hist);
  rebuildUsedFromHistory();
  renderHistory();
  renderOverview();
  toast("已删除该期记录");
}

/* ---------- 复制 ---------- */
function buildCopyText(groups) {
  return groups.map((g) => `${g.rhyme}：${g.chars.join("，")}`).join("\n");
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

/* ---------- 主流程 ---------- */
function runQuery() {
  if (!R) {
    toast("韵部数据未生成");
    return;
  }
  const terms = splitTerms(textInput.value);
  if (!terms.length) {
    toast("请输入或粘贴文本");
    return;
  }

  lastResult = analyze(terms);
  currentHitRhymes = lastResult.groups.map((g) => g.rhyme);

  statPanel.hidden = false;
  overviewPanel.hidden = false;
  resultsPanel.hidden = false;
  detailsPanel.hidden = false;
  recordPanel.hidden = false;
  recordBtn.disabled = currentHitRhymes.length === 0;

  renderStats(lastResult);
  renderGroups(lastResult);
  renderDetails(lastResult);
  renderOverview();
  renderHistory();
  toast(`已拆分 ${terms.length} 字，命中 ${lastResult.groups.length} 个韵部`);
}

function clearAll() {
  textInput.value = "";
  lastResult = null;
  currentHitRhymes = [];
  recordBtn.disabled = true;
  statPanel.hidden = true;
  resultsPanel.hidden = true;
  detailsPanel.hidden = true;
  renderOverview();
  renderHistory();
  toast("已清空");
}

/* ---------- 事件绑定 ---------- */
queryBtn.addEventListener("click", runQuery);
clearBtn.addEventListener("click", clearAll);
recordBtn.addEventListener("click", recordPeriod);

exampleBtn.addEventListener("click", () => {
  textInput.value = "海内存知己，天涯若比邻。";
  runQuery();
});

textInput.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    runQuery();
  }
});

copyBtn.addEventListener("click", async () => {
  if (!lastResult || !lastResult.groups.length) {
    toast("没有可复制的结果");
    return;
  }
  const ok = await copyText(buildCopyText(lastResult.groups));
  toast(ok ? "已复制到剪贴板" : "复制失败，请手动复制");
});

clearHistoryBtn.addEventListener("click", () => {
  if (!confirm("确定清除全部已用韵部记录吗？此操作不可撤销。")) return;
  saveUsed({});
  saveHistory([]);
  renderHistory();
  renderOverview();
  toast("已清除全部记录");
});

filterGroup.addEventListener("click", (event) => {
  const btn = event.target.closest(".filter");
  if (!btn) return;
  currentFilter = btn.dataset.filter;
  filterGroup.querySelectorAll(".filter").forEach((b) => b.classList.toggle("active", b === btn));
  renderOverview();
});

overviewGrid.addEventListener("mouseover", (event) => {
  const tile = event.target.closest(".tile");
  if (!tile) return;
  showTooltip(tile, event);
});

overviewGrid.addEventListener("mousemove", (event) => {
  if (tileTooltip.hidden) return;
  if (!event.target.closest(".tile")) return;
  moveTooltip(event);
});

overviewGrid.addEventListener("mouseout", (event) => {
  const tile = event.target.closest(".tile");
  if (tile && tile.contains(event.relatedTarget)) return;
  hideTooltip();
});

historyList.addEventListener("click", (event) => {
  const btn = event.target.closest(".h-del");
  if (!btn) return;
  deleteHistoryItem(Number(btn.dataset.idx));
});

/* ---------- 初始化 ---------- */
function init() {
  if (!R) {
    dataWarning.hidden = false;
    queryBtn.disabled = true;
    return;
  }
  recordBtn.disabled = true;
  overviewPanel.hidden = false;
  recordPanel.hidden = false;
  renderOverview();
  renderHistory();
}

init();
