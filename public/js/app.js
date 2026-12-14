(() => {
  'use strict';

  // --- State ---
  let currentEvent = null;
  let currentBrush = 'o'; // 'o' | 'd' | 'x' | ''
  let draftAnswers = {};
  let editingParticipantId = null;
  let verifiedPassword = null;
  const now = new Date();
  let verifiedAdminPassword = null;
  let adminCalYear = now.getFullYear();
  let adminCalMonth = now.getMonth();
  let adminRangeStart = '';
  let adminRangeEnd = '';
  let adminCalDragging = false;
  let adminCalTapStep = 0;
  let adminTimeSlots = ['18:00', '19:00', '20:00', '21:00'];

  // Drag / Touch swipe state for table
  let isDragging = false;
  let dragPaintVal = 'o';

  // Create calendar state
  let calYear = now.getFullYear();
  let calMonth = now.getMonth();
  let rangeStart = formatIsoDate(now);
  let rangeEnd = formatIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 4));
  let calDragging = false;
  let calTapStep = 0;

  let timeSlots = ['18:00', '19:00', '20:00', '21:00'];
  const TIME_PRESETS = {
    daytime: ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'],
    evening: ['18:00', '19:00', '20:00', '21:00', '22:00'],
    allday: ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00'],
    blocks: ['午前', '午後', '夜']
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg, isError = false) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.toggle('error', isError);
    el.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add('hidden'), 3000);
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

  function toIso(y, m, d) {
    return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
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

  // --- Create Event View (Calendar Range Picker) ---
  function renderCalendar() {
    $('calMonthTitle').textContent = `${calYear}年 ${calMonth + 1}月`;
    const firstDay = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const minIso = rangeStart <= rangeEnd ? rangeStart : rangeEnd;
    const maxIso = rangeStart <= rangeEnd ? rangeEnd : rangeStart;

    const grid = $('calendarGrid');
    let html = ['日', '月', '火', '水', '木', '金', '土']
      .map((h) => `<div class="cal-dow">${h}</div>`)
      .join('');

    for (let i = 0; i < firstDay; i++) {
      html += '<div></div>';
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = toIso(calYear, calMonth, d);
      const inRange = iso >= minIso && iso <= maxIso;
      html += `<button type="button" data-iso="${iso}" class="cal-day ${inRange ? 'in-range' : ''}">${d}</button>`;
    }
    grid.innerHTML = html;

    const sDt = new Date(minIso + 'T00:00:00');
    const eDt = new Date(maxIso + 'T00:00:00');
    const daysCount = Math.round((eDt - sDt) / 86400000) + 1;
    $('calRangeBadge').textContent = `${sDt.getMonth() + 1}/${sDt.getDate()} 〜 ${eDt.getMonth() + 1}/${eDt.getDate()}（${daysCount}日間）`;

    grid.querySelectorAll('.cal-day').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const iso = btn.dataset.iso;
        calDragging = true;
        if (calTapStep === 0) {
          rangeStart = iso;
          rangeEnd = iso;
          calTapStep = 1;
        } else {
          rangeEnd = iso;
          calTapStep = 0;
        }
        renderCalendar();
      });
    });
  }

  window.addEventListener('pointermove', (e) => {
    if (calDragging) {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (el && el.classList && el.classList.contains('cal-day') && el.closest('#calendarGrid')) {
        const iso = el.dataset.iso;
        if (iso !== rangeEnd) {
          rangeEnd = iso;
          calTapStep = 0;
          renderCalendar();
        }
      }
    }
    if (adminCalDragging) {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (el && el.classList && el.classList.contains('cal-day') && el.closest('#adminCalendarGrid')) {
        const iso = el.dataset.iso;
        if (iso !== adminRangeEnd) {
          adminRangeEnd = iso;
          adminCalTapStep = 0;
          renderAdminCalendar();
        }
      }
    }
  });

  window.addEventListener('pointerup', () => {
    calDragging = false;
    adminCalDragging = false;
    isDragging = false;
  });

  window.addEventListener('pointercancel', () => {
    calDragging = false;
    adminCalDragging = false;
    isDragging = false;
  });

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

  function initCreateView() {
    $('prevMonthBtn').addEventListener('click', () => {
      calMonth--;
      if (calMonth < 0) {
        calMonth = 11;
        calYear--;
      }
      renderCalendar();
    });

    $('nextMonthBtn').addEventListener('click', () => {
      calMonth++;
      if (calMonth > 11) {
        calMonth = 0;
        calYear++;
      }
      renderCalendar();
    });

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
      const startDate = rangeStart <= rangeEnd ? rangeStart : rangeEnd;
      const endDate = rangeStart <= rangeEnd ? rangeEnd : rangeStart;

      const payload = {
        title: $('eventTitle').value.trim(),
        description: $('eventDesc').value.trim(),
        startDate,
        endDate,
        mode,
        timeSlots: mode === 'time' ? timeSlots : [],
        lockNgByOthers: $('lockNgByOthers').checked,
        adminPassword: $('adminPassword').value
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
        showToast('日程調整を作成しました。共有リンクを送って使えます。');
        navigateTo(`/e/${data.id}`);
      } catch {
        showToast('通信エラーが発生しました。', true);
      } finally {
        btn.disabled = false;
      }
    });

    renderTimeChips();
    renderCalendar();
  }

  function loadCreateView() {
    $('createView').classList.remove('hidden');
    renderCalendar();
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
    if (!currentEvent || !currentEvent.lockNgByOthers) return false;
    const sum = currentEvent.summaries[slotId];
    if (!sum || !sum.isLockedByNg) return false;
    if (editingParticipantId && sum.ngParticipantIds.length === 1 && sum.ngParticipantIds[0] === editingParticipantId) {
      return false;
    }
    return true;
  }

  function renderEventView() {
    const ev = currentEvent;
    $('evTitle').textContent = ev.title;
    $('evModeBadge').textContent = ev.mode === 'time' ? '時間帯あり' : '日付のみ';
    $('evTotalBadge').textContent = `回答 ${ev.totalParticipants}名`;
    $('evLockBadge').textContent = ev.lockNgByOthers ? '先着×不可: 有効' : '先着×不可: 無効';
    $('evRange').textContent = `期間: ${ev.startDate} 〜 ${ev.endDate}`;
    $('shareUrlInput').value = window.location.href;

    if (ev.description) {
      $('evDesc').textContent = ev.description;
      $('evDesc').classList.remove('hidden');
    } else {
      $('evDesc').classList.add('hidden');
    }

    renderBestBanner();
    renderUnifiedTable();
  }

  function renderBestBanner() {
    const ev = currentEvent;
    const bestSlots = ev.slots.filter((s) => ev.summaries[s.id]?.isBest);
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
      const chip = document.createElement('span');
      chip.className = 'best-chip';
      const label = slot.timeLabel ? `${slot.displayDate} ${slot.timeLabel}` : slot.displayDate;
      chip.textContent = `${label} (${sum.availableCount}/${ev.totalParticipants}名)`;
      list.appendChild(chip);
    });
  }

  function renderUnifiedTable() {
    const ev = currentEvent;
    const wrap = $('unifiedTableWrap');

    let html = `<table class="unified-table"><thead><tr>`;
    html += `<th class="col-slot">日程</th>`;
    html += `<th>行ける人数</th>`;
    html += `<th class="col-you-head">${editingParticipantId ? '編集中' : 'あなた'}</th>`;
    ev.participants.forEach((p) => {
      html += `<th><button type="button" class="part-edit-btn" data-pid="${escapeHtml(p.id)}">${escapeHtml(p.name)}</button></th>`;
    });
    html += `</tr></thead><tbody>`;

    ev.slots.forEach((slot) => {
      const sum = ev.summaries[slot.id];
      const locked = isSlotLockedForCurrentEditor(slot.id);
      const label = slot.timeLabel ? `${slot.displayDate} ${slot.timeLabel}` : slot.displayDate;

      html += `<tr class="${sum.isBest ? 'is-best' : ''}">`;
      html += `<td class="col-slot">${escapeHtml(label)}${sum.isBest ? '<span class="best-badge">最多</span>' : ''}</td>`;
      html += `<td><span class="count-main">${sum.availableCount}</span>/${ev.totalParticipants}<span class="count-sub">(○${sum.okCount} △${sum.maybeCount})</span></td>`;

      if (locked) {
        const ngNames = sum.ngParticipantNames.join(', ');
        html += `<td class="locked-cell" data-locked="true" title="${escapeHtml(ngNames)}さんが×のため選択不可">不可</td>`;
      } else {
        const val = draftAnswers[slot.id] || '';
        html += `<td class="drag-cell" data-slot-id="${escapeHtml(slot.id)}" data-val="${val}" data-locked="false">${symbolText(val)}</td>`;
      }

      ev.participants.forEach((p) => {
        const val = p.answers[slot.id] || '';
        const cls = val ? `sym-${val}` : 'sym-none';
        html += `<td class="${cls}">${symbolText(val)}</td>`;
      });

      html += `</tr>`;
    });

    html += `</tbody></table>`;
    wrap.innerHTML = html;

    wrap.querySelectorAll('.part-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = ev.participants.find((x) => x.id === btn.dataset.pid);
        if (p) openEditPasswordModal(p);
      });
    });

    wrap.querySelectorAll('.locked-cell').forEach((cell) => {
      cell.addEventListener('pointerdown', () => {
        showToast('他の人が「×」を選択しているため入力できません。', true);
      });
    });

    wrap.querySelectorAll('.drag-cell').forEach((cell) => {
      cell.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        isDragging = true;
        dragPaintVal = currentBrush;
        applyValueToCell(cell, dragPaintVal);
      });
    });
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

  window.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (target && target.classList && target.classList.contains('drag-cell')) {
      applyValueToCell(target, dragPaintVal);
    }
  });

  // --- Respond & Edit Controls ---
  function resetRespondForm() {
    editingParticipantId = null;
    verifiedPassword = null;
    draftAnswers = {};
    $('editingBanner').classList.add('hidden');
    $('partName').value = '';
    $('partPassword').value = '';
    $('partPassword').disabled = false;
  }

  function startEditParticipant(participant, password) {
    editingParticipantId = participant.id;
    verifiedPassword = password;
    draftAnswers = { ...participant.answers };

    $('editingBannerText').textContent = `「${participant.name}」さんの予定を編集中`;
    $('editingBanner').classList.remove('hidden');

    $('partName').value = participant.name;
    $('partPassword').value = password;
    $('partPassword').disabled = true;

    renderUnifiedTable();
  }

  function openEditPasswordModal(participant) {
    const modal = $('passwordModal');
    $('modalTitle').textContent = `「${participant.name}」さんの予定を変更`;
    $('modalPasswordInput').value = '';
    $('modalError').classList.add('hidden');
    modal.classList.remove('hidden');
    $('modalPasswordInput').focus();

    $('modalPasswordForm').onsubmit = async (e) => {
      e.preventDefault();
      const pw = $('modalPasswordInput').value;
      try {
        const res = await fetch(
          `/api/events/${encodeURIComponent(currentEvent.id)}/responses/${encodeURIComponent(participant.id)}/verify`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: pw })
          }
        );
        const data = await res.json();
        if (!res.ok) {
          $('modalError').textContent = data.error || '編集パスワードが正しくありません。';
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
        showToast('共有リンクをコピーしました。');
      } catch {
        $('shareUrlInput').select();
        showToast('URLを選択しました。コピーして共有してください。');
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
      $('unifiedTableWrap').querySelectorAll('.drag-cell').forEach((cell) => {
        applyValueToCell(cell, 'o');
      });
    });

    $('cancelEditBtn').addEventListener('click', () => {
      resetRespondForm();
      renderUnifiedTable();
    });

    $('modalCancelBtn').addEventListener('click', () => {
      $('passwordModal').classList.add('hidden');
    });

    // --- Admin Controls (Full Create-Parity Editor) ---
    function renderAdminCalendar() {
      $('adminCalMonthTitle').textContent = `${adminCalYear}年 ${adminCalMonth + 1}月`;
      const firstDay = new Date(adminCalYear, adminCalMonth, 1).getDay();
      const daysInMonth = new Date(adminCalYear, adminCalMonth + 1, 0).getDate();
      const minIso = adminRangeStart <= adminRangeEnd ? adminRangeStart : adminRangeEnd;
      const maxIso = adminRangeStart <= adminRangeEnd ? adminRangeEnd : adminRangeStart;

      const grid = $('adminCalendarGrid');
      let html = ['日', '月', '火', '水', '木', '金', '土']
        .map((h) => `<div class="cal-dow">${h}</div>`)
        .join('');

      for (let i = 0; i < firstDay; i++) html += '<div></div>';
      for (let d = 1; d <= daysInMonth; d++) {
        const iso = toIso(adminCalYear, adminCalMonth, d);
        const inRange = iso >= minIso && iso <= maxIso;
        html += `<button type="button" data-iso="${iso}" class="cal-day ${inRange ? 'in-range' : ''}">${d}</button>`;
      }
      grid.innerHTML = html;

      const sDt = new Date(minIso + 'T00:00:00');
      const eDt = new Date(maxIso + 'T00:00:00');
      const daysCount = Math.round((eDt - sDt) / 86400000) + 1;
      $('adminCalRangeBadge').textContent = `${sDt.getMonth() + 1}/${sDt.getDate()} 〜 ${eDt.getMonth() + 1}/${eDt.getDate()}（${daysCount}日間）`;

      grid.querySelectorAll('.cal-day').forEach((btn) => {
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          const iso = btn.dataset.iso;
          adminCalDragging = true;
          if (adminCalTapStep === 0) {
            adminRangeStart = iso;
            adminRangeEnd = iso;
            adminCalTapStep = 1;
          } else {
            adminRangeEnd = iso;
            adminCalTapStep = 0;
          }
          renderAdminCalendar();
        });
      });
    }

    function renderAdminTimeChips() {
      const wrap = $('adminTimeSlotChips');
      wrap.innerHTML = '';
      adminTimeSlots.forEach((ts, idx) => {
        const chip = document.createElement('span');
        chip.className = 'time-chip';
        chip.innerHTML = `${escapeHtml(ts)} <button type="button" aria-label="削除">×</button>`;
        chip.querySelector('button').addEventListener('click', () => {
          adminTimeSlots.splice(idx, 1);
          renderAdminTimeChips();
        });
        wrap.appendChild(chip);
      });
    }

    function openAdminEditModal(adminPw) {
      verifiedAdminPassword = adminPw;
      $('adminEditTitle').value = currentEvent.title;
      $('adminEditDesc').value = currentEvent.description || '';
      $('adminNewPassword').value = '';
      $('adminEditLock').checked = Boolean(currentEvent.lockNgByOthers);

      adminRangeStart = currentEvent.startDate;
      adminRangeEnd = currentEvent.endDate;
      const startDt = new Date(currentEvent.startDate + 'T00:00:00');
      adminCalYear = startDt.getFullYear();
      adminCalMonth = startDt.getMonth();
      adminCalTapStep = 0;
      renderAdminCalendar();

      const mode = currentEvent.mode === 'time' ? 'time' : 'date';
      document.querySelectorAll('input[name="adminEventMode"]').forEach((r) => {
        r.checked = r.value === mode;
      });
      adminTimeSlots = currentEvent.timeSlots && currentEvent.timeSlots.length > 0
        ? [...currentEvent.timeSlots]
        : ['18:00', '19:00', '20:00', '21:00'];
      $('adminTimeSlotConfig').classList.toggle('hidden', mode !== 'time');
      renderAdminTimeChips();

      $('adminModal').classList.remove('hidden');
    }

    $('adminPrevMonthBtn').addEventListener('click', () => {
      adminCalMonth--;
      if (adminCalMonth < 0) {
        adminCalMonth = 11;
        adminCalYear--;
      }
      renderAdminCalendar();
    });

    $('adminNextMonthBtn').addEventListener('click', () => {
      adminCalMonth++;
      if (adminCalMonth > 11) {
        adminCalMonth = 0;
        adminCalYear++;
      }
      renderAdminCalendar();
    });

    document.querySelectorAll('input[name="adminEventMode"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        const mode = document.querySelector('input[name="adminEventMode"]:checked').value;
        $('adminTimeSlotConfig').classList.toggle('hidden', mode !== 'time');
      });
    });

    document.querySelectorAll('.admin-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.preset;
        adminTimeSlots = [...TIME_PRESETS[key]];
        renderAdminTimeChips();
      });
    });

    $('adminAddTimeBtn').addEventListener('click', () => {
      const val = $('adminCustomTimeInput').value.trim();
      if (!val) return;
      if (!adminTimeSlots.includes(val)) {
        adminTimeSlots.push(val);
        renderAdminTimeChips();
      }
      $('adminCustomTimeInput').value = '';
    });

    $('openAdminBtn').addEventListener('click', () => {
      if (!currentEvent) return;
      if (!currentEvent.hasAdminPassword) {
        showToast('このイベントには管理者パスワードが設定されていないため、管理画面はロックされています。', true);
        return;
      }
      const modal = $('passwordModal');
      $('modalTitle').textContent = '管理者設定を開く';
      $('modalPasswordInput').value = '';
      $('modalError').classList.add('hidden');
      modal.classList.remove('hidden');
      $('modalPasswordInput').focus();

      $('modalPasswordForm').onsubmit = async (e) => {
        e.preventDefault();
        const pw = $('modalPasswordInput').value;
        try {
          const res = await fetch(`/api/events/${encodeURIComponent(currentEvent.id)}/admin/verify`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: pw })
          });
          const data = await res.json();
          if (!res.ok) {
            $('modalError').textContent = data.error || '管理者パスワードが正しくありません。';
            $('modalError').classList.remove('hidden');
            return;
          }
          modal.classList.add('hidden');
          openAdminEditModal(pw);
        } catch {
          $('modalError').textContent = '通信エラーが発生しました。';
          $('modalError').classList.remove('hidden');
        }
      };
    });

    $('adminCancelBtn').addEventListener('click', () => {
      $('adminModal').classList.add('hidden');
    });

    $('adminEditForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!currentEvent) return;
      const mode = document.querySelector('input[name="adminEventMode"]:checked').value;
      const startDate = adminRangeStart <= adminRangeEnd ? adminRangeStart : adminRangeEnd;
      const endDate = adminRangeStart <= adminRangeEnd ? adminRangeEnd : adminRangeStart;
      const newAdminPassword = $('adminNewPassword').value.trim();

      const btn = $('adminSaveBtn');
      btn.disabled = true;
      try {
        const res = await fetch(`/api/events/${encodeURIComponent(currentEvent.id)}/admin`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            password: verifiedAdminPassword || '',
            title: $('adminEditTitle').value.trim(),
            description: $('adminEditDesc').value.trim(),
            startDate,
            endDate,
            mode,
            timeSlots: mode === 'time' ? adminTimeSlots : [],
            lockNgByOthers: $('adminEditLock').checked,
            newAdminPassword
          })
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || '設定の更新に失敗しました。', true);
          return;
        }
        currentEvent = data;
        if (newAdminPassword) verifiedAdminPassword = newAdminPassword;
        $('adminModal').classList.add('hidden');
        renderEventView();
        showToast('管理者設定を更新しました。');
      } catch {
        showToast('通信エラーが発生しました。', true);
      } finally {
        btn.disabled = false;
      }
    });

    $('adminDeleteEventBtn').addEventListener('click', async () => {
      if (!currentEvent) return;
      if (!confirm('この日程調整イベントを完全に削除してもよろしいですか？')) return;
      try {
        const res = await fetch(
          `/api/events/${encodeURIComponent(currentEvent.id)}/admin?password=${encodeURIComponent(verifiedAdminPassword || '')}`,
          { method: 'DELETE' }
        );
        if (!res.ok) {
          const data = await res.json();
          showToast(data.error || '削除に失敗しました。', true);
          return;
        }
        $('adminModal').classList.add('hidden');
        showToast('イベントを削除しました。');
        navigateTo('/');
      } catch {
        showToast('通信エラーが発生しました。', true);
      }
    });

    $('submitResponseBtn').addEventListener('click', async () => {
      if (!currentEvent) return;
      const name = $('partName').value.trim();
      const password = editingParticipantId ? verifiedPassword : $('partPassword').value;

      if (!name || !password) {
        showToast('下の入力欄に氏名と編集パスワードを入力してください。', true);
        return;
      }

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
            comment: null,
            password,
            answers: draftAnswers
          })
        });

        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || '保存に失敗しました。', true);
          if (res.status === 409) loadEventView(currentEvent.id);
          return;
        }

        currentEvent = data;
        showToast(editingParticipantId ? '予定を更新しました。' : '予定を保存しました。');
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
      if (!confirm('この予定を削除してもよろしいですか？')) return;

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
        showToast('予定を削除しました。');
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
