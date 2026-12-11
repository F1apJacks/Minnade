(() => {
  'use strict';

  // --- State ---
  let currentEvent = null;
  let currentBrush = 'o'; // 'o' | 'd' | 'x' | ''
  let draftAnswers = {};  // slotId -> 'o' | 'd' | 'x'
  let editingParticipantId = null;
  let verifiedPassword = null;

  // Drag / Touch swipe state
  let isDragging = false;
  let dragPaintVal = 'o';

  // Create form state
  let excludedDates = new Set();
  let timeSlots = ['10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'];

  const TIME_PRESETS = {
    daytime: ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'],
    evening: ['18:00', '19:00', '20:00', '21:00', '22:00'],
    allday: ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00'],
    blocks: ['午前', '午後', '夜']
  };

  const DAY_JA = ['日', '月', '火', '水', '木', '金', '土'];

  // --- Helpers ---
  const $ = (id) => document.getElementById(id);

  function showToast(msg, isError = false) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.toggle('error', isError);
    el.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  function escapeHtml(str) {
    if (!str) return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function symbolText(val) {
    if (val === 'o') return '○';
    if (val === 'd') return '△';
    if (val === 'x') return '×';
    return '－';
  }

  function formatIsoDate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseIsoDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  // --- Routing ---
  function navigateTo(path) {
    history.pushState({}, '', path);
    route();
  }

  function route() {
    const path = window.location.pathname;
    const match = path.match(/^\/e\/([a-zA-Z0-9_-]+)$/);

    $('createView').classList.add('hidden');
    $('eventView').classList.add('hidden');
    $('notFoundView').classList.add('hidden');

    if (match) {
      loadEventView(match[1]);
    } else if (path === '/' || path === '/index.html') {
      loadCreateView();
    } else {
      $('notFoundView').classList.remove('hidden');
    }
  }

  // --- Create Event View ---
  function initCreateView() {
    const today = new Date();
    const nextWeek = new Date(today);
    nextWeek.setDate(today.getDate() + 6);

    $('startDate').value = formatIsoDate(today);
    $('endDate').value = formatIsoDate(nextWeek);

    $('startDate').addEventListener('change', renderDatePreview);
    $('endDate').addEventListener('change', renderDatePreview);

    document.querySelectorAll('input[name="eventMode"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        const mode = document.querySelector('input[name="eventMode"]:checked').value;
        $('timeSlotConfig').classList.toggle('hidden', mode !== 'time');
      });
    });

    document.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.preset;
        timeSlots = [...TIME_PRESETS[key]];
        renderTimeChips();
      });
    });

    $('addTimeBtn').addEventListener('click', () => {
      const val = $('customTimeInput').value.trim();
      if (!val) return;
      if (!timeSlots.includes(val)) {
        timeSlots.push(val);
        renderTimeChips();
      }
      $('customTimeInput').value = '';
    });

    $('createEventForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const mode = document.querySelector('input[name="eventMode"]:checked').value;
      const payload = {
        title: $('eventTitle').value.trim(),
        description: $('eventDesc').value.trim(),
        startDate: $('startDate').value,
        endDate: $('endDate').value,
        mode,
        timeSlots: mode === 'time' ? timeSlots : [],
        excludedDates: Array.from(excludedDates)
      };

      const btn = $('createSubmitBtn');
      btn.disabled = true;
      try {
        const res = await fetch('/api/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || '作成に失敗しました。', true);
          return;
        }
        showToast('日程調整を作成しました！');
        navigateTo(`/e/${data.id}`);
      } catch {
        showToast('通信エラーが発生しました。', true);
      } finally {
        btn.disabled = false;
      }
    });

    renderTimeChips();
    renderDatePreview();
  }

  function loadCreateView() {
    $('createView').classList.remove('hidden');
    renderDatePreview();
    fetchRecentEvents();
  }

  function renderTimeChips() {
    const wrap = $('timeSlotChips');
    wrap.innerHTML = '';
    timeSlots.forEach((ts, idx) => {
      const chip = document.createElement('span');
      chip.className = 'time-chip';
      chip.innerHTML = `${escapeHtml(ts)} <button type="button" aria-label="削除">×</button>`;
      chip.querySelector('button').addEventListener('click', () => {
        timeSlots.splice(idx, 1);
        renderTimeChips();
      });
      wrap.appendChild(chip);
    });
  }

  function renderDatePreview() {
    const wrap = $('datePreviewList');
    const sVal = $('startDate').value;
    const eVal = $('endDate').value;
    if (!sVal || !eVal) {
      wrap.innerHTML = '<span class="muted">開始日と終了日を選択してください。</span>';
      return;
    }

    const start = parseIsoDate(sVal);
    const end = parseIsoDate(eVal);
    if (end < start) {
      wrap.innerHTML = '<span class="error-text">終了日は開始日以降にしてください。</span>';
      return;
    }

    const diffDays = Math.round((end - start) / 86400000) + 1;
    if (diffDays > 62) {
      wrap.innerHTML = '<span class="error-text">日程の幅は最大62日間までです。</span>';
      return;
    }

    wrap.innerHTML = '';
    for (let i = 0; i < diffDays; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const iso = formatIsoDate(d);
      const dow = d.getDay();
      const label = `${d.getMonth() + 1}/${d.getDate()}(${DAY_JA[dow]})`;

      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'date-pill';
      if (dow === 0 || dow === 6) pill.classList.add('weekend');
      if (excludedDates.has(iso)) pill.classList.add('excluded');
      pill.textContent = label;
      pill.addEventListener('click', () => {
        if (excludedDates.has(iso)) excludedDates.delete(iso);
        else excludedDates.add(iso);
        pill.classList.toggle('excluded');
      });
      wrap.appendChild(pill);
    }
  }

  async function fetchRecentEvents() {
    try {
      const res = await fetch('/api/events/recent');
      if (!res.ok) return;
      const list = await res.json();
      const wrap = $('recentEventsList');
      if (!list.length) {
        wrap.innerHTML = '<p class="muted">まだイベントはありません。</p>';
        return;
      }
      wrap.innerHTML = '';
      list.forEach((ev) => {
        const a = document.createElement('a');
        a.href = `/e/${ev.id}`;
        a.className = 'recent-item';
        a.innerHTML = `
          <div class="recent-item-title">${escapeHtml(ev.title)}</div>
          <div class="recent-item-meta">${escapeHtml(ev.startDate)} 〜 ${escapeHtml(ev.endDate)} ・ 回答 ${ev.participantCount}名</div>
        `;
        a.addEventListener('click', (e) => {
          e.preventDefault();
          navigateTo(`/e/${ev.id}`);
        });
        wrap.appendChild(a);
      });
    } catch {
      // ignore
    }
  }

  // --- Event View ---
  async function loadEventView(eventId) {
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(eventId)}`);
      if (!res.ok) {
        $('notFoundView').classList.remove('hidden');
        return;
      }
      currentEvent = await res.json();
      resetRespondForm();
      renderEventView();
      $('eventView').classList.remove('hidden');
    } catch {
      $('notFoundView').classList.remove('hidden');
    }
  }

  function isSlotLockedForCurrentEditor(slotId) {
    if (!currentEvent) return false;
    const sum = currentEvent.summaries[slotId];
    if (!sum || !sum.isLockedByNg) return false;

    // 自分自身の×だけが原因の場合は編集時にロックしない
    if (editingParticipantId && sum.ngParticipantIds.length === 1 && sum.ngParticipantIds[0] === editingParticipantId) {
      return false;
    }
    return true;
  }

  function renderEventView() {
    const ev = currentEvent;
    $('evTitle').textContent = ev.title;
    $('evModeBadge').textContent = ev.mode === 'time' ? '⏰ 時間帯調整' : '📆 日付調整';
    $('evTotalBadge').textContent = `回答者: ${ev.totalParticipants}名`;
    $('evTotalInline').textContent = `（全${ev.totalParticipants}名）`;
    $('evRange').textContent = `日程の幅: ${ev.startDate} 〜 ${ev.endDate}`;

    if (ev.description) {
      $('evDesc').textContent = ev.description;
      $('evDesc').classList.remove('hidden');
    } else {
      $('evDesc').classList.add('hidden');
    }

    renderBestBanner();
    renderSummaryTable();
    renderParticipantsBar();
    renderInputGrid();
  }

  function renderBestBanner() {
    const ev = currentEvent;
    const bestSlots = ev.slots.filter((s) => ev.summaries[s.Id || s.id]?.isBest);
    const banner = $('bestSlotsBanner');
    const list = $('bestSlotsList');

    if (ev.totalParticipants === 0 || bestSlots.length === 0) {
      banner.classList.add('hidden');
      return;
    }

    banner.classList.remove('hidden');
    list.innerHTML = '';
    bestSlots.forEach((slot) => {
      const sum = ev.summaries[slot.id];
      const chip = document.createElement('div');
      chip.className = 'best-slot-chip';
      const label = slot.timeLabel ? `${slot.displayDate} ${slot.timeLabel}` : slot.displayDate;
      chip.textContent = `★ ${label}（○ ${sum.okCount}名 / △ ${sum.maybeCount}名 / 計 ${sum.availableCount}名）`;
      list.appendChild(chip);
    });
  }

  function renderSummaryTable() {
    const ev = currentEvent;
    const wrap = $('summaryTableWrap');

    if (ev.mode === 'time') {
      renderTimeMatrixSummary(ev, wrap);
      return;
    }

    // 日付のみモード
    let html = `<table class="summary-table"><thead><tr>`;
    html += `<th class="col-date">日程</th>`;
    html += `<th>行ける人数 (○+△)</th>`;
    html += `<th>○ / △ / ×</th>`;
    ev.participants.forEach((p) => {
      html += `<th>${escapeHtml(p.name)}</th>`;
    });
    html += `</tr></thead><tbody>`;

    ev.slots.forEach((slot) => {
      const sum = ev.summaries[slot.id];
      const rowClasses = [];
      if (sum.isBest) rowClasses.push('is-best');
      if (sum.isLockedByNg) rowClasses.push('is-locked-row');

      const pct = ev.totalParticipants > 0 ? Math.round((sum.availableCount / ev.totalParticipants) * 100) : 0;

      html += `<tr class="${rowClasses.join(' ')}">`;
      html += `<td class="col-date">${escapeHtml(slot.displayDate)}`;
      if (sum.isBest) html += `<span class="best-tag">★ 最多</span>`;
      if (sum.isLockedByNg) html += `<span class="lock-tag" title="${escapeHtml(sum.ngParticipantNames.join(', '))}さんが×">🔒 ×あり</span>`;
      html += `</td>`;

      html += `<td><span class="count-pill">${sum.availableCount} / ${ev.totalParticipants}名</span>`;
      html += `<span class="avail-bar-wrap"><span class="avail-bar-fill" style="width:${pct}%"></span></span></td>`;

      html += `<td><span class="sym sym-o">○${sum.okCount}</span> / <span class="sym sym-d">△${sum.maybeCount}</span> / <span class="sym sym-x">×${sum.ngCount}</span></td>`;

      ev.participants.forEach((p) => {
        const val = p.answers[slot.id] || '';
        const cls = val ? `sym-${val}` : 'sym-none';
        html += `<td><span class="sym ${cls}">${symbolText(val)}</span></td>`;
      });

      html += `</tr>`;
    });

    html += `</tbody></table>`;
    wrap.innerHTML = html;
  }

  function renderTimeMatrixSummary(ev, wrap) {
    // 日付のユニークリストを作成
    const dates = [];
    const dateMap = new Map();
    ev.slots.forEach((s) => {
      if (!dateMap.has(s.date)) {
        dateMap.set(s.date, s.displayDate);
        dates.push(s.date);
      }
    });

    let html = `<table class="summary-table"><thead><tr><th class="col-date">時間 \\ 日付</th>`;
    dates.forEach((d) => {
      html += `<th>${escapeHtml(dateMap.get(d))}</th>`;
    });
    html += `</tr></thead><tbody>`;

    ev.timeSlots.forEach((ts) => {
      html += `<tr><td class="col-date">${escapeHtml(ts)}</td>`;
      dates.forEach((d) => {
        const slotId = `${d}T${ts}`;
        const sum = ev.summaries[slotId];
        if (!sum) {
          html += `<td>-</td>`;
          return;
        }
        const cls = ['matrix-cell'];
        if (sum.isBest) cls.push('is-best');
        if (sum.isLockedByNg) cls.push('is-locked');

        const title = sum.isLockedByNg
          ? `×あり: ${sum.ngParticipantNames.join(', ')} (○${sum.okCount} △${sum.maybeCount} ×${sum.ngCount})`
          : `行ける: ${sum.availableCount}名 (○${sum.okCount} △${sum.maybeCount})`;

        html += `<td class="${cls.join(' ')}" title="${escapeHtml(title)}">`;
        if (sum.isBest) {
          html += `<div class="matrix-score">★ ${sum.availableCount}名</div>`;
        } else if (sum.isLockedByNg) {
          html += `<div class="matrix-score">🔒 ×${sum.ngCount}</div>`;
        } else {
          html += `<div class="matrix-score">${sum.availableCount}名</div>`;
        }
        html += `<div class="matrix-sub">○${sum.okCount} △${sum.maybeCount}</div>`;
        html += `</td>`;
      });
      html += `</tr>`;
    });

    html += `</tbody></table>`;
    wrap.innerHTML = html;
  }

  function renderParticipantsBar() {
    const ev = currentEvent;
    const list = $('participantsList');
    if (ev.participants.length === 0) {
      list.innerHTML = '<span class="muted">まだ回答はありません。最初の回答者になりましょう！</span>';
      return;
    }

    list.innerHTML = '';
    ev.participants.forEach((p) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'participant-chip';
      const commentTxt = p.comment ? `「${escapeHtml(p.comment)}」` : '';
      chip.innerHTML = `<span>✏️ ${escapeHtml(p.Name || p.name)}</span>${commentTxt ? `<small class="muted">${commentTxt}</small>` : ''}`;
      chip.addEventListener('click', () => openEditPasswordModal(p));
      list.appendChild(chip);
    });
  }

  // --- Input Grid & Drag/Swipe Paint ---
  function renderInputGrid() {
    const ev = currentEvent;
    const wrap = $('inputGridWrap');

    if (ev.mode === 'date') {
      let html = `<table class="input-table"><thead><tr><th>日程</th><th>あなたの回答（クリック＆ドラッグ / なぞって変更）</th></tr></thead><tbody>`;
      ev.slots.forEach((slot) => {
        const locked = isSlotLockedForCurrentEditor(slot.id);
        const sum = ev.summaries[slot.id];
        const val = draftAnswers[slot.id] || '';
        const lockText = locked ? `🔒 ${escapeHtml(sum.ngParticipantNames.join(', '))}さんが×` : symbolText(val);
        html += `<tr>`;
        html += `<td class="row-label">${escapeHtml(slot.displayDate)}</td>`;
        html += `<td class="drag-cell date-mode-cell ${locked ? 'locked' : ''}" data-slot-id="${escapeHtml(slot.id)}" data-val="${locked ? '' : val}" data-locked="${locked}">${lockText}</td>`;
        html += `</tr>`;
      });
      html += `</tbody></table>`;
      wrap.innerHTML = html;
    } else {
      const dates = [];
      const dateMap = new Map();
      ev.slots.forEach((s) => {
        if (!dateMap.has(s.date)) {
          dateMap.set(s.date, s.displayDate);
          dates.push(s.date);
        }
      });

      let html = `<table class="input-table"><thead><tr><th>時間 \\ 日付</th>`;
      dates.forEach((d) => {
        html += `<th>${escapeHtml(dateMap.get(d))}</th>`;
      });
      html += `</tr></thead><tbody>`;

      ev.timeSlots.forEach((ts) => {
        html += `<tr><td class="row-label">${escapeHtml(ts)}</td>`;
        dates.forEach((d) => {
          const slotId = `${d}T${ts}`;
          const locked = isSlotLockedForCurrentEditor(slotId);
          const sum = ev.summaries[slotId];
          const val = draftAnswers[slotId] || '';
          const title = locked ? `${sum.ngParticipantNames.join(', ')}さんが×のため選択不可` : '';
          const cellText = locked ? '🔒 ×' : symbolText(val);
          html += `<td class="drag-cell ${locked ? 'locked' : ''}" data-slot-id="${escapeHtml(slotId)}" data-val="${locked ? '' : val}" data-locked="${locked}" title="${escapeHtml(title)}">${cellText}</td>`;
        });
        html += `</tr>`;
      });

      html += `</tbody></table>`;
      wrap.innerHTML = html;
    }

    attachDragHandlers(wrap);
  }

  function applyValueToCell(cell, val) {
    if (!cell || cell.dataset.locked === 'true') return;
    const slotId = cell.dataset.slotId;
    if (val) {
      draftAnswers[slotId] = val;
    } else {
      delete draftAnswers[slotId];
    }
    cell.dataset.val = val;
    cell.textContent = symbolText(val);
  }

  function attachDragHandlers(wrap) {
    wrap.querySelectorAll('.drag-cell').forEach((cell) => {
      cell.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();

        if (cell.dataset.locked === 'true') {
          showToast('先に他の人が × を選択しているため選択できません。', true);
          return;
        }

        isDragging = true;
        dragPaintVal = currentBrush;
        applyValueToCell(cell, dragPaintVal);
      });
    });
  }

  // Global pointermove / pointerup for smooth PC drag & mobile touch swipe
  window.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (target && target.classList && target.classList.contains('drag-cell')) {
      applyValueToCell(target, dragPaintVal);
    }
  });

  window.addEventListener('pointerup', () => {
    isDragging = false;
  });

  window.addEventListener('pointercancel', () => {
    isDragging = false;
  });

  // --- Respond & Edit Form ---
  function resetRespondForm() {
    editingParticipantId = null;
    verifiedPassword = null;
    draftAnswers = {};
    $('respondFormTitle').textContent = '出欠を回答する';
    $('submitResponseBtn').textContent = '回答を登録する';
    $('cancelEditBtn').classList.add('hidden');
    $('deleteResponseBtn').classList.add('hidden');
    $('partName').value = '';
    $('partPassword').value = '';
    $('partPassword').disabled = false;
    $('partComment').value = '';
  }

  function startEditParticipant(participant, password) {
    editingParticipantId = participant.id;
    verifiedPassword = password;
    draftAnswers = { ...participant.answers };

    $('respondFormTitle').textContent = `「${participant.name}」さんの回答を編集中`;
    $('submitResponseBtn').textContent = '回答を更新する';
    $('cancelEditBtn').classList.remove('hidden');
    $('deleteResponseBtn').classList.remove('hidden');

    $('partName').value = participant.name;
    $('partPassword').value = password;
    $('partPassword').disabled = true;
    $('partComment').value = participant.comment || '';

    renderInputGrid();
    $('respondSection').scrollIntoView({ behavior: 'smooth' });
  }

  function openEditPasswordModal(participant) {
    const modal = $('passwordModal');
    $('modalTitle').textContent = `「${participant.name}」さんの回答を編集`;
    $('modalPasswordInput').value = '';
    $('modalError').classList.add('hidden');
    modal.classList.remove('hidden');
    $('modalPasswordInput').focus();

    $('modalPasswordForm').onsubmit = async (e) => {
      e.preventDefault();
      const pw = $('modalPasswordInput').value;
      try {
        const res = await fetch(`/api/events/${encodeURIComponent(currentEvent.id)}/responses/${encodeURIComponent(participant.id)}/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: pw })
        });
        const data = await res.json();
        if (!res.ok) {
          $('modalError').textContent = data.error || 'パスワードが正しくありません。';
          $('modalError').classList.remove('hidden');
          return;
        }
        modal.classList.add('hidden');
        startEditParticipant(participant, pw);
      } catch {
        $('modalError').textContent = '通信エラーが発生しました。';
        $('modalError').classList.remove('hidden');
      }
    };
  }

  function initEventViewControls() {
    $('copyUrlBtn').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        showToast('共有URLをコピーしました！');
      } catch {
        showToast('URLのコピーに失敗しました。アドレスバーからコピーしてください。', true);
      }
    });

    document.querySelectorAll('.brush-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.brush-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        currentBrush = btn.dataset.val;
      });
    });

    $('fillAllOkBtn').addEventListener('click', () => {
      $('inputGridWrap').querySelectorAll('.drag-cell').forEach((cell) => {
        if (cell.dataset.locked !== 'true') {
          applyValueToCell(cell, 'o');
        }
      });
    });

    $('clearAllBtn').addEventListener('click', () => {
      $('inputGridWrap').querySelectorAll('.drag-cell').forEach((cell) => {
        if (cell.dataset.locked !== 'true') {
          applyValueToCell(cell, '');
        }
      });
    });

    $('cancelEditBtn').addEventListener('click', () => {
      resetRespondForm();
      renderInputGrid();
    });

    $('modalCancelBtn').addEventListener('click', () => {
      $('passwordModal').classList.add('hidden');
    });

    $('respondForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!currentEvent) return;

      const name = $('partName').value.trim();
      const password = editingParticipantId ? verifiedPassword : $('partPassword').value;
      const comment = $('partComment').value.trim();

      const btn = $('submitResponseBtn');
      btn.disabled = true;

      try {
        const url = editingParticipantId
          ? `/api/events/${encodeURIComponent(currentEvent.id)}/responses/${encodeURIComponent(editingParticipantId)}`
          : `/api/events/${encodeURIComponent(currentEvent.id)}/responses`;

        const method = editingParticipantId ? 'PUT' : 'POST';

        const res = await fetch(url, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            comment,
            password,
            answers: draftAnswers
          })
        });

        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || '登録に失敗しました。', true);
          // 競合時などは最新状態を再取得
          if (res.status === 409) {
            loadEventView(currentEvent.id);
          }
          return;
        }

        currentEvent = data;
        showToast(editingParticipantId ? '回答を更新しました！' : '回答を登録しました！');
        resetRespondForm();
        renderEventView();
      } catch {
        showToast('通信エラーが発生しました。', true);
      } finally {
        btn.disabled = false;
      }
    });

    $('deleteResponseBtn').addEventListener('click', async () => {
      if (!currentEvent || !editingParticipantId || !verifiedPassword) return;
      if (!confirm('この回答を削除してもよろしいですか？')) return;

      try {
        const res = await fetch(
          `/api/events/${encodeURIComponent(currentEvent.id)}/responses/${encodeURIComponent(editingParticipantId)}?password=${encodeURIComponent(verifiedPassword)}`,
          { method: 'DELETE' }
        );
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || '削除に失敗しました。', true);
          return;
        }
        currentEvent = data;
        showToast('回答を削除しました。');
        resetRespondForm();
        renderEventView();
      } catch {
        showToast('通信エラーが発生しました。', true);
      }
    });
  }

  // --- Boot ---
  document.addEventListener('DOMContentLoaded', () => {
    $('brandLink').addEventListener('click', (e) => {
      e.preventDefault();
      navigateTo('/');
    });
    $('navNewEvent').addEventListener('click', (e) => {
      e.preventDefault();
      navigateTo('/');
    });
    window.addEventListener('popstate', route);

    initCreateView();
    initEventViewControls();
    route();
  });
})();
