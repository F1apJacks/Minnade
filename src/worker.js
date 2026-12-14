const DAY_OF_WEEK_JA = ['日', '月', '火', '水', '木', '金', '土'];
let schemaMigrated = false;

async function ensureSchema(db) {
  if (schemaMigrated) return;
  const alters = [
    'ALTER TABLE events ADD COLUMN lock_ng_by_others INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE events ADD COLUMN admin_password_hash TEXT',
    'ALTER TABLE events ADD COLUMN admin_salt TEXT'
  ];
  for (const sql of alters) {
    try {
      await db.prepare(sql).run();
    } catch {
      // 既にカラムが存在する場合は無視
    }
  }
  schemaMigrated = true;
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function generateShortId(length = 8) {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function generateSalt() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password, salt) {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function parseIsoDateUtc(iso) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return dt;
}

function formatUtcIsoDate(dt) {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildSlotsFromDatesAndTimes(isoDates, mode, timeSlots) {
  const uniqueDates = Array.from(new Set(isoDates)).sort();
  const slots = [];
  for (const iso of uniqueDates) {
    const dt = parseIsoDateUtc(iso);
    if (!dt) continue;
    const dow = DAY_OF_WEEK_JA[dt.getUTCDay()];
    const displayDate = `${dt.getUTCMonth() + 1}/${dt.getUTCDate()}(${dow})`;
    if (mode === 'date') {
      slots.push({ id: iso, date: iso, timeLabel: null, displayDate });
    } else {
      for (const ts of timeSlots) {
        slots.push({ id: `${iso}T${ts}`, date: iso, timeLabel: ts, displayDate });
      }
    }
  }
  return { uniqueDates, slots };
}

function buildEventDetailDto(eventRow, participantRows) {
  const timeSlots = JSON.parse(eventRow.time_slots_json || '[]');
  const slots = JSON.parse(eventRow.slots_json || '[]');
  const lockNgByOthers = eventRow.lock_ng_by_others === undefined ? true : Number(eventRow.lock_ng_by_others) !== 0;

  const participants = participantRows.map((p) => ({
    id: p.id,
    name: p.name,
    comment: p.comment || null,
    answers: JSON.parse(p.answers_json || '{}'),
    updatedAt: p.updated_at
  }));

  const summaries = {};
  let bestScore = 0;
  let maxOk = 0;

  for (const slot of slots) {
    let ok = 0;
    let maybe = 0;
    let ng = 0;
    const ngIds = [];
    const ngNames = [];

    for (const p of participants) {
      const val = p.answers[slot.id];
      if (val === 'o') ok++;
      else if (val === 'd') maybe++;
      else if (val === 'x') {
        ng++;
        ngIds.push(p.id);
        ngNames.push(p.name);
      }
    }

    if (ok > maxOk) maxOk = ok;
    const score = ok * 2 + maybe;
    if (ng === 0 && (ok > 0 || maybe > 0) && score > bestScore) {
      bestScore = score;
    }

    summaries[slot.id] = {
      slotId: slot.id,
      okCount: ok,
      maybeCount: maybe,
      ngCount: ng,
      availableCount: ok + maybe,
      isLockedByNg: lockNgByOthers && ng > 0,
      ngParticipantIds: ngIds,
      ngParticipantNames: ngNames,
      isBest: false
    };
  }

  if (participants.length > 0) {
    if (bestScore > 0) {
      for (const s of Object.values(summaries)) {
        if (s.ngCount === 0 && s.okCount * 2 + s.maybeCount === bestScore) {
          s.isBest = true;
        }
      }
    } else {
      const allSums = Object.values(summaries);
      const maxAvail = Math.max(0, ...allSums.map((s) => s.availableCount));
      if (maxAvail > 0) {
        const maxOkInMaxAvail = Math.max(
          0,
          ...allSums.filter((s) => s.availableCount === maxAvail).map((s) => s.okCount)
        );
        for (const s of allSums) {
          if (s.availableCount === maxAvail && s.okCount === maxOkInMaxAvail) {
            s.isBest = true;
          }
        }
      }
    }
  }

  return {
    id: eventRow.id,
    title: eventRow.title,
    description: eventRow.description || null,
    startDate: eventRow.start_date,
    endDate: eventRow.end_date,
    mode: eventRow.mode,
    lockNgByOthers,
    hasAdminPassword: Boolean(eventRow.admin_password_hash),
    timeSlots,
    slots,
    participants,
    summaries,
    totalParticipants: participants.length,
    maxOkCount: maxOk,
    createdAt: eventRow.created_at
  };
}

async function fetchEventDetail(db, eventId) {
  const eventRow = await db.prepare('SELECT * FROM events WHERE id = ?').bind(eventId).first();
  if (!eventRow) return null;
  const { results } = await db
    .prepare('SELECT * FROM participants WHERE event_id = ? ORDER BY rowid ASC')
    .bind(eventId)
    .all();
  return buildEventDetailDto(eventRow, results || []);
}

function getSlotsLockedByNg(participantRows, excludeParticipantId = null) {
  const locked = new Set();
  for (const p of participantRows) {
    if (excludeParticipantId && p.id === excludeParticipantId) continue;
    const answers = JSON.parse(p.answers_json || '{}');
    for (const [slotId, val] of Object.entries(answers)) {
      if (val === 'x') locked.add(slotId);
    }
  }
  return locked;
}

async function verifyAdminPassword(eventRow, password) {
  if (!eventRow.admin_password_hash || !eventRow.admin_salt) return false;
  if (!password) return false;
  const actual = await hashPassword(password, eventRow.admin_salt);
  return timingSafeEqual(actual, eventRow.admin_password_hash);
}

async function handleApi(request, env, url) {
  const db = env.DB;
  await ensureSchema(db);

  const path = url.pathname;
  const method = request.method;

  // POST /api/events
  if (method === 'POST' && path === '/api/events') {
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'リクエスト形式が不正です。' }, 400);
    }

    const title = (body.title || '').trim();
    if (!title) return jsonResponse({ error: 'イベント名を入力してください。' }, 400);

    const adminPassword = (body.adminPassword || '').trim();
    if (!adminPassword) return jsonResponse({ error: '管理者パスワードを設定してください。' }, 400);

    const startDt = parseIsoDateUtc(body.startDate);
    const endDt = parseIsoDateUtc(body.endDate);
    if (!startDt || !endDt) {
      return jsonResponse({ error: '開始日と終了日を正しく選択してください。' }, 400);
    }
    if (endDt < startDt) {
      return jsonResponse({ error: '終了日は開始日以降の日付を選択してください。' }, 400);
    }

    const dayCount = Math.round((endDt - startDt) / 86400000) + 1;
    if (dayCount > 62) {
      return jsonResponse({ error: '日程の幅は最大62日間までです。' }, 400);
    }

    const mode = body.mode === 'time' ? 'time' : 'date';
    const lockNgByOthers = body.lockNgByOthers === false ? 0 : 1;
    const timeSlots = Array.from(
      new Set((body.timeSlots || []).map((t) => String(t).trim()).filter(Boolean))
    );

    if (mode === 'time' && timeSlots.length === 0) {
      return jsonResponse({ error: '時間帯モードでは1つ以上の時間枠を選択してください。' }, 400);
    }

    const excluded = new Set(body.excludedDates || []);
    const isoDates = [];
    for (let i = 0; i < dayCount; i++) {
      const dt = new Date(startDt.getTime() + i * 86400000);
      const iso = formatUtcIsoDate(dt);
      if (!excluded.has(iso)) isoDates.push(iso);
    }

    const { slots } = buildSlotsFromDatesAndTimes(isoDates, mode, timeSlots);
    if (slots.length === 0) {
      return jsonResponse({ error: '有効な候補日程が1つもありません。' }, 400);
    }

    const id = generateShortId(8);
    const createdAt = new Date().toISOString();
    const desc = body.description && body.description.trim() ? body.description.trim() : null;
    const adminSalt = generateSalt();
    const adminHash = await hashPassword(adminPassword, adminSalt);

    await db
      .prepare(
        `INSERT INTO events (id, title, description, start_date, end_date, mode, time_slots_json, slots_json, lock_ng_by_others, admin_password_hash, admin_salt, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        title,
        desc,
        formatUtcIsoDate(startDt),
        formatUtcIsoDate(endDt),
        mode,
        JSON.stringify(timeSlots),
        JSON.stringify(slots),
        lockNgByOthers,
        adminHash,
        adminSalt,
        createdAt
      )
      .run();

    const detail = await fetchEventDetail(db, id);
    return jsonResponse(detail, 201);
  }

  // GET /api/events/:id
  const eventMatch = path.match(/^\/api\/events\/([a-zA-Z0-9_-]+)$/);
  if (method === 'GET' && eventMatch) {
    const detail = await fetchEventDetail(db, eventMatch[1]);
    if (!detail) return jsonResponse({ error: 'イベントが見つかりませんでした。' }, 404);
    return jsonResponse(detail);
  }

  // POST /api/events/:id/admin/verify
  const adminVerifyMatch = path.match(/^\/api\/events\/([a-zA-Z0-9_-]+)\/admin\/verify$/);
  if (method === 'POST' && adminVerifyMatch) {
    const eventRow = await db.prepare('SELECT * FROM events WHERE id = ?').bind(adminVerifyMatch[1]).first();
    if (!eventRow) return jsonResponse({ error: 'イベントが見つかりません。' }, 404);

    let body = {};
    try {
      body = await request.json();
    } catch {}

    const ok = await verifyAdminPassword(eventRow, body.password || '');
    if (!ok) return jsonResponse({ error: '管理者パスワードが正しくありません。' }, 403);
    return jsonResponse({ valid: true });
  }

  // PUT or DELETE /api/events/:id/admin
  const adminMatch = path.match(/^\/api\/events\/([a-zA-Z0-9_-]+)\/admin$/);
  if (adminMatch && (method === 'PUT' || method === 'DELETE')) {
    const eventId = adminMatch[1];
    const eventRow = await db.prepare('SELECT * FROM events WHERE id = ?').bind(eventId).first();
    if (!eventRow) return jsonResponse({ error: 'イベントが見つかりません。' }, 404);

    if (method === 'DELETE') {
      const password = url.searchParams.get('password') || '';
      const ok = await verifyAdminPassword(eventRow, password);
      if (!ok) return jsonResponse({ error: '管理者パスワードが正しくありません。' }, 403);

      await db.prepare('DELETE FROM participants WHERE event_id = ?').bind(eventId).run();
      await db.prepare('DELETE FROM events WHERE id = ?').bind(eventId).run();
      return jsonResponse({ deleted: true });
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'リクエスト形式が不正です。' }, 400);
    }

    const ok = await verifyAdminPassword(eventRow, body.password || '');
    if (!ok) return jsonResponse({ error: '管理者パスワードが正しくありません。' }, 403);

    const title = (body.title || '').trim();
    if (!title) return jsonResponse({ error: 'イベント名を入力してください。' }, 400);

    const desc = body.description && body.description.trim() ? body.description.trim() : null;
    const lockNgByOthers = body.lockNgByOthers === false ? 0 : 1;
    const mode = body.mode === 'time' ? 'time' : 'date';
    const existingTimeSlots = JSON.parse(eventRow.time_slots_json || '[]');
    const timeSlots = mode === 'time'
      ? Array.from(new Set((Array.isArray(body.timeSlots) ? body.timeSlots : existingTimeSlots).map((t) => String(t).trim()).filter(Boolean)))
      : [];

    if (mode === 'time' && timeSlots.length === 0) {
      return jsonResponse({ error: '時間帯モードでは1つ以上の時間枠を選択してください。' }, 400);
    }

    let isoDates = [];
    if (body.startDate && body.endDate) {
      const startDt = parseIsoDateUtc(body.startDate);
      const endDt = parseIsoDateUtc(body.endDate);
      if (!startDt || !endDt) {
        return jsonResponse({ error: '開始日と終了日を正しく選択してください。' }, 400);
      }
      if (endDt < startDt) {
        return jsonResponse({ error: '終了日は開始日以降の日付を選択してください。' }, 400);
      }
      const dayCount = Math.round((endDt - startDt) / 86400000) + 1;
      if (dayCount > 62) {
        return jsonResponse({ error: '日程の幅は最大62日間までです。' }, 400);
      }
      const excluded = new Set(body.excludedDates || []);
      for (let i = 0; i < dayCount; i++) {
        const dt = new Date(startDt.getTime() + i * 86400000);
        const iso = formatUtcIsoDate(dt);
        if (!excluded.has(iso)) isoDates.push(iso);
      }
    } else if (Array.isArray(body.dates)) {
      isoDates = body.dates;
    }

    const { uniqueDates, slots } = buildSlotsFromDatesAndTimes(isoDates, mode, timeSlots);
    if (slots.length === 0) {
      return jsonResponse({ error: '1つ以上の有効な日程を残してください。' }, 400);
    }

    const startDate = uniqueDates[0];
    const endDate = uniqueDates[uniqueDates.length - 1];

    let adminHash = eventRow.admin_password_hash;
    let adminSalt = eventRow.admin_salt;
    const newAdminPw = (body.newAdminPassword || '').trim();
    if (newAdminPw) {
      adminSalt = generateSalt();
      adminHash = await hashPassword(newAdminPw, adminSalt);
    }

    await db
      .prepare(
        `UPDATE events
         SET title = ?, description = ?, start_date = ?, end_date = ?, mode = ?, time_slots_json = ?, slots_json = ?, lock_ng_by_others = ?, admin_password_hash = ?, admin_salt = ?
         WHERE id = ?`
      )
      .bind(
        title,
        desc,
        startDate,
        endDate,
        mode,
        JSON.stringify(timeSlots),
        JSON.stringify(slots),
        lockNgByOthers,
        adminHash,
        adminSalt,
        eventId
      )
      .run();

    const detail = await fetchEventDetail(db, eventId);
    return jsonResponse(detail);
  }

  // POST /api/events/:id/responses
  const respCreateMatch = path.match(/^\/api\/events\/([a-zA-Z0-9_-]+)\/responses$/);
  if (method === 'POST' && respCreateMatch) {
    const eventId = respCreateMatch[1];
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'リクエスト形式が不正です。' }, 400);
    }

    const name = (body.name || '').trim();
    const password = body.password || '';
    if (!name) return jsonResponse({ error: '氏名を入力してください。' }, 400);
    if (!password) return jsonResponse({ error: '編集パスワードを設定してください。' }, 400);

    const eventRow = await db.prepare('SELECT * FROM events WHERE id = ?').bind(eventId).first();
    if (!eventRow) return jsonResponse({ error: '指定されたイベントが見つかりません。' }, 404);

    const lockEnabled = eventRow.lock_ng_by_others === undefined ? true : Number(eventRow.lock_ng_by_others) !== 0;

    const { results: existingParticipants } = await db
      .prepare('SELECT * FROM participants WHERE event_id = ?')
      .bind(eventId)
      .all();

    if ((existingParticipants || []).some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      return jsonResponse(
        { error: '同じ氏名が既に登録されています。変更する場合は表の名前をタップしてください。' },
        409
      );
    }

    const validSlotIds = new Set(JSON.parse(eventRow.slots_json || '[]').map((s) => s.id));
    const lockedByOthers = lockEnabled ? getSlotsLockedByNg(existingParticipants || [], null) : new Set();

    const sanitizedAnswers = {};
    for (const [slotId, val] of Object.entries(body.answers || {})) {
      if (!validSlotIds.has(slotId)) continue;
      if (val !== 'o' && val !== 'd' && val !== 'x') continue;
      if (lockedByOthers.has(slotId)) {
        return jsonResponse(
          { error: '既に他の参加者が×を選択している日程は選択できません。画面を更新して確認してください。' },
          409
        );
      }
      sanitizedAnswers[slotId] = val;
    }

    const pid = generateShortId(8);
    const salt = generateSalt();
    const hash = await hashPassword(password, salt);
    const comment = body.comment && body.comment.trim() ? body.comment.trim() : null;
    const updatedAt = new Date().toISOString();

    await db
      .prepare(
        `INSERT INTO participants (id, event_id, name, comment, password_hash, salt, answers_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(pid, eventId, name, comment, hash, salt, JSON.stringify(sanitizedAnswers), updatedAt)
      .run();

    const detail = await fetchEventDetail(db, eventId);
    return jsonResponse(detail, 200);
  }

  // POST /api/events/:id/responses/:pid/verify
  const verifyMatch = path.match(/^\/api\/events\/([a-zA-Z0-9_-]+)\/responses\/([a-zA-Z0-9_-]+)\/verify$/);
  if (method === 'POST' && verifyMatch) {
    const [, eventId, pid] = verifyMatch;
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'リクエスト形式が不正です。' }, 400);
    }

    const participant = await db
      .prepare('SELECT * FROM participants WHERE id = ? AND event_id = ?')
      .bind(pid, eventId)
      .first();
    if (!participant) return jsonResponse({ error: '参加者が見つかりません。' }, 404);

    const actual = await hashPassword(body.password || '', participant.salt);
    if (!timingSafeEqual(actual, participant.password_hash)) {
      return jsonResponse({ error: '編集パスワードが正しくありません。' }, 403);
    }
    return jsonResponse({ valid: true });
  }

  // PUT or DELETE /api/events/:id/responses/:pid
  const respItemMatch = path.match(/^\/api\/events\/([a-zA-Z0-9_-]+)\/responses\/([a-zA-Z0-9_-]+)$/);
  if (respItemMatch && (method === 'PUT' || method === 'DELETE')) {
    const [, eventId, pid] = respItemMatch;

    const eventRow = await db.prepare('SELECT * FROM events WHERE id = ?').bind(eventId).first();
    if (!eventRow) return jsonResponse({ error: 'イベントが見つかりません。' }, 404);

    const lockEnabled = eventRow.lock_ng_by_others === undefined ? true : Number(eventRow.lock_ng_by_others) !== 0;

    const { results: existingParticipants } = await db
      .prepare('SELECT * FROM participants WHERE event_id = ?')
      .bind(eventId)
      .all();

    const participant = (existingParticipants || []).find((p) => p.id === pid);
    if (!participant) return jsonResponse({ error: '参加者が見つかりません。' }, 404);

    if (method === 'DELETE') {
      const password = url.searchParams.get('password') || '';
      const actual = await hashPassword(password, participant.salt);
      if (!timingSafeEqual(actual, participant.password_hash)) {
        return jsonResponse({ error: '編集パスワードが正しくありません。' }, 403);
      }

      await db.prepare('DELETE FROM participants WHERE id = ? AND event_id = ?').bind(pid, eventId).run();
      const detail = await fetchEventDetail(db, eventId);
      return jsonResponse(detail);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'リクエスト形式が不正です。' }, 400);
    }

    const name = (body.name || '').trim();
    const password = body.password || '';
    if (!name) return jsonResponse({ error: '氏名を入力してください。' }, 400);
    if (!password) return jsonResponse({ error: '編集パスワードを入力してください。' }, 400);

    const actual = await hashPassword(password, participant.salt);
    if (!timingSafeEqual(actual, participant.password_hash)) {
      return jsonResponse({ error: '編集パスワードが正しくありません。' }, 403);
    }

    if ((existingParticipants || []).some((p) => p.id !== pid && p.name.toLowerCase() === name.toLowerCase())) {
      return jsonResponse({ error: '同じ氏名が既に他の参加者に登録されています。' }, 409);
    }

    const validSlotIds = new Set(JSON.parse(eventRow.slots_json || '[]').map((s) => s.id));
    const lockedByOthers = lockEnabled ? getSlotsLockedByNg(existingParticipants || [], pid) : new Set();

    const sanitizedAnswers = {};
    for (const [slotId, val] of Object.entries(body.answers || {})) {
      if (!validSlotIds.has(slotId)) continue;
      if (val !== 'o' && val !== 'd' && val !== 'x') continue;
      if (lockedByOthers.has(slotId)) {
        return jsonResponse({ error: '他の参加者が×を選択している日程は変更・選択できません。' }, 409);
      }
      sanitizedAnswers[slotId] = val;
    }

    const comment = body.comment && body.comment.trim() ? body.comment.trim() : null;
    const updatedAt = new Date().toISOString();

    await db
      .prepare(
        `UPDATE participants
         SET name = ?, comment = ?, answers_json = ?, updated_at = ?
         WHERE id = ? AND event_id = ?`
      )
      .bind(name, comment, JSON.stringify(sanitizedAnswers), updatedAt, pid, eventId)
      .run();

    const detail = await fetchEventDetail(db, eventId);
    return jsonResponse(detail);
  }

  return jsonResponse({ error: 'Not Found' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (err) {
        return jsonResponse({ error: 'サーバー内部エラーが発生しました。' }, 500);
      }
    }

    const assetResponse = await env.ASSETS.fetch(request);
    if (assetResponse.status === 404 && !url.pathname.includes('.')) {
      const indexUrl = new URL('/index.html', url.origin);
      return env.ASSETS.fetch(new Request(indexUrl, request));
    }
    return assetResponse;
  }
};
