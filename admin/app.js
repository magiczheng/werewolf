import { DEFAULT_BOARDS, ROLE_KEYS, ROLE_META } from '/js/constants.js';

const get = id => document.getElementById(id);
const tabs = { overview: '运行概览', rooms: '房间', users: '用户', stats: '运营统计', settings: '运营设置', audit: '操作审计', operators: '管理员' };
const statuses = { lobby: '等待开局', playing: '对局进行中', finished: '已结算' };
const number = new Intl.NumberFormat('zh-CN');
const dateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Shanghai' });
// The initialization key in a URL fragment never travels in the URL or referrer.
const setupFragment = /^#setup=([a-f0-9]{64})$/i.exec(location.hash);
let setupKey = setupFragment?.[1];
if (setupKey) history.replaceState(null, '', location.pathname + location.search);

let view = 'overview';
let query = '';
let pages = [null];
let nextPage = null;
let requestId = 0;
let admin;
let operation;
let statsWindow = 7;
const roleName = { owner: '所有者', operator: '运营', viewer: '只读' };
const actorCanEdit = () => admin?.role === 'owner' || admin?.role === 'operator';
const actions = {
  sign_in: '登录后台', owner_password_set: '设置所有者密码', user_suspend: '暂停账号', user_restore: '恢复账号', user_revoke: '撤销会话',
  user_delete: '永久删除用户',
  room_close: '关闭房间', room_recover: '处理离线操作', settings_save: '保存运营设置',
  operator_create: '添加管理员', operator_remove: '移除管理员',
};


function node(tag, label, className) {
  const element = document.createElement(tag);
  if (label != null) element.textContent = label;
  if (className) element.className = className;
  return element;
}

function notice(message, warning = false, target = 'notice') {
  const banner = get(target);
  banner.hidden = !message;
  banner.textContent = message;
  banner.classList.toggle('warning', warning);
}

function showLogin(message = '', warning = !!message) {
  requestId++;
  admin = null;
  get('identity').textContent = '';
  get('dashboard').hidden = true;
  get('logout').hidden = true;
  get('change-password').hidden = true;
  get('change-password-form').reset();
  get('login').hidden = false;
  get('secret').value = '';
  for (const key of Object.keys(tabs)) if (key !== 'users') get(key).replaceChildren();
  get('user-list').replaceChildren();
  get('query').value = '';
  get('action-dialog').close();
  operation = null;
  query = '';
  pages = [null];
  nextPage = null;
  notice(message, warning, 'login-status');
}

async function api(path, body) {
  const response = await fetch('/admin/api/' + path, {
    cache: 'no-store', credentials: 'same-origin',
    ...(body && { method: 'POST', headers: {
      'Content-Type': 'application/json', 'X-Admin-Request': '1',
      ...(path === 'login' && setupKey && { 'X-Admin-Setup-Key': setupKey }),
    }, body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}

const timestamp = time => time ? dateTime.format(new Date(time)) : '—';

function renderOverview(data) {
  const metrics = [
    ['玩家账号', data.accounts], ['近 24 小时新增', data.newAccounts], ['关联微信', data.wechatAccounts],
    ['房间总数', data.rooms], ['进行中的对局', data.playing], ['暂停的账号', data.suspendedAccounts],
  ];
  const dashboard = node('div', null, 'metrics');
  for (const [label, value] of metrics) {
    const card = node('div', null, 'panel metric');
    card.append(node('span', label), node('strong', number.format(value)));
    dashboard.append(card);
  }
  const health = node('div', null, 'panel health');
  health.append(node('h2', '服务信息'));
  const details = node('dl');
  for (const [label, value] of [
    ['MySQL', data.database === 'ok' ? '连接正常' : '不可用'],
    ['应用版本', data.release.version],
    ['运行提交', data.release.revision.slice(0, 12)],
    ['启动时间', timestamp(Date.now() - data.uptime * 1000)],
  ]) details.append(node('dt', label), node('dd', value));
  health.append(details);
  get('overview').replaceChildren(dashboard, health);
}

function renderTable(target, heading, rows, empty) {
  if (!rows.length) {
    target.replaceChildren(node('p', empty, 'panel empty'));
    return;
  }
  const wrapper = node('div', null, 'panel table-panel');
  const table = node('table');
  table.setAttribute('role', 'table');
  table.setAttribute('aria-label', tabs[view]);
  const header = node('tr');
  header.setAttribute('role', 'row');
  for (const field of heading) {
    const cell = node('th', field);
    cell.scope = 'col';
    cell.setAttribute('role', 'columnheader');
    header.append(cell);
  }
  const head = node('thead');
  head.setAttribute('role', 'rowgroup');
  head.append(header);
  const body = node('tbody');
  body.setAttribute('role', 'rowgroup');
  for (const cells of rows) {
    const row = node('tr');
    row.setAttribute('role', 'row');
    cells.forEach((value, index) => {
      const label = heading[index];
      const cell = node('td', null, label === '操作' ? 'action-cell' : label === '原因' ? 'long-cell' : '');
      const caption = node('span', label, 'cell-label');
      caption.setAttribute('aria-hidden', 'true');
      cell.setAttribute('role', 'cell');
      cell.append(caption, value instanceof Node ? value : node('span', value ?? ''));
      row.append(cell);
    });
    body.append(row);
  }
  table.append(head, body);
  wrapper.append(table);
  target.replaceChildren(wrapper);
}

function button(label, callback, className = 'quiet') {
  const control = node('button', label, className);
  control.type = 'button';
  control.addEventListener('click', callback);
  return control;
}

function pill(label, alert = false) {
  return node('span', label, alert ? 'pill alert' : 'pill');
}

function actionRow(...buttons) {
  const row = node('div', null, 'actions');
  row.append(...buttons);
  return row;
}

function actionDialog(config) {
  operation = config;
  get('action-title').textContent = config.title;
  get('action-detail').textContent = config.detail;
  get('action-fields').replaceChildren(...(config.fields || []));
  get('reason').value = '';
  get('reason').hidden = get('reason-label').hidden = get('confirm').hidden = !!config.result;
  get('reason').required = !config.result;
  get('cancel').textContent = config.result ? '完成' : '取消';
  get('confirm').textContent = config.confirm || '确认执行';
  get('confirm').className = config.danger ? 'danger' : 'primary';
  notice('', false, 'action-status');
  const dialog = get('action-dialog');
  if (!dialog.open) dialog.showModal();
  get('cancel').focus();
}

function decision(path, action, args, detail, danger = false) {
  const title = actions[action];
  return button(title, () => actionDialog({
    title, detail, danger, confirm: title,
    send: reason => api(path, { ...args, reason }),
  }), danger ? 'danger' : 'quiet');
}

function renderRooms(rooms) {
  const heading = ['房间号', '状态', '当前阶段', '已入座', '在线成员', '最近活动'];
  if (actorCanEdit()) heading.push('操作');
  const rows = rooms.map(room => {
    const cells = [room.code, pill(statuses[room.status]), room.phase, room.seated + '/' + room.capacity,
      room.online, timestamp(room.updatedAt)];
    if (actorCanEdit()) {
      if (room.status === 'playing') cells.push(actionRow(decision('rooms/action', 'room_recover',
        { code: room.code, action: 'recover' }, '房间 ' + room.code + ' 仅按现有规则处理离线满 60 秒的待操作成员。')));
      else if (!room.online) cells.push(actionRow(decision('rooms/action', 'room_close',
        { code: room.code, action: 'close' }, '将移除房间 ' + room.code + ' 的存档。此操作无法撤销。', true)));
      else cells.push('—');
    }
    return cells;
  });
  renderTable(get('rooms'), heading, rows, '当前没有房间');
}

function renderUsers(users) {
  const heading = ['昵称', '登录邮箱', '微信', '账号状态', '创建时间'];
  if (actorCanEdit()) heading.push('操作');
  const rows = users.map(user => {
    const cells = [user.name, user.email || '—', user.wechatLinked ? '已关联' : '—',
      pill(user.suspended ? '已暂停' : '正常', user.suspended), timestamp(user.createdAt)];
    if (actorCanEdit()) {
      const display = user.name + '（账号 #' + user.id + '）';
      const action = user.suspended ? 'restore' : 'suspend';
      const controls = [decision('users/action', 'user_' + action, { id: user.id, action },
        (user.suspended ? '重新允许登录 ' : '结束当前会话并禁止再次登录 ') + display + '。', !user.suspended)];
      if (!user.suspended) controls.push(decision('users/action', 'user_revoke', { id: user.id, action: 'revoke' },
        '让 ' + display + ' 退出所有设备，并要求重新登录。'));
      if (admin.role === 'owner') controls.push(decision('users/delete', 'user_delete', { id: user.id, confirmed: true },
        '永久删除 ' + display + ' 的玩家账号、登录身份和头像，并退出所有设备。删除后无法恢复。', true));
      cells.push(actionRow(...controls));
    }
    return cells;
  });
  renderTable(get('user-list'), heading, rows, query ? '没有找到匹配的用户' : '当前没有用户');
}

function renderStats(data) {
  const toolbar = node('div', null, 'toolbar');
  const text = node('p', '北京时间 · 开局、结算和重连自本次上线起统计', 'subtle');
  const link = node('a', '下载 14 天 CSV', 'button quiet');
  link.href = '/admin/api/stats.csv';
  link.download = 'werewolf-stats.csv';
  const switchRange = button(statsWindow === 7 ? '查看 14 天' : '查看 7 天', () => {
    statsWindow = statsWindow === 7 ? 14 : 7;
    renderStats(data);
  });
  toolbar.append(text, actionRow(switchRange, link));
  const table = node('div');
  renderTable(table, ['日期', '新增账号', '开局', '结算', '对局重连'],
    data.days.slice(0, statsWindow).map(day => [day.day, day.accounts, day.started, day.finished, day.rejoined]), '暂无数据');
  get('stats').replaceChildren(toolbar, table);
}

function makeField(label, element, id) {
  const caption = node('label', label);
  element.id = id;
  caption.htmlFor = id;
  return [caption, element];
}

function choices(values, selected) {
  const select = node('select');
  for (const [value, label] of values) {
    const option = node('option', label);
    option.value = value;
    option.selected = String(value) === String(selected);
    select.append(option);
  }
  return select;
}

function renderSettings(data) {
  const form = node('form', null, 'panel settings-form');
  const pause = node('input');
  pause.type = 'checkbox';
  pause.checked = data.pauseCreation;
  const pauseRow = node('div', null, 'settings-row');
  pauseRow.append(...makeField('暂停创建房间（已有房间可继续）', pause, 'pause'));
  const announcement = node('textarea');
  announcement.maxLength = 220;
  announcement.rows = 3;
  announcement.placeholder = '留空时隐藏公告';
  announcement.value = data.announcement;
  const board = node('fieldset');
  board.append(node('legend', '房间推荐板子'));
  const playerCount = choices([['', '使用游戏内置板子'], ...Object.keys(DEFAULT_BOARDS).map(count => [count, count + ' 人局'])],
    data.board?.playerCount || '');
  const boardGrid = node('div', null, 'board-grid');
  const roles = {};
  for (const key of ROLE_KEYS) {
    const field = node('input');
    field.type = 'number';
    field.inputMode = 'numeric';
    field.min = 0;
    field.max = 16;
    const group = node('div');
    group.append(...makeField(ROLE_META[key].name, field, 'role-' + key));
    boardGrid.append(group);
    roles[key] = field;
  }
  function updateRoles(counts) {
    boardGrid.hidden = !playerCount.value;
    for (const key of ROLE_KEYS) roles[key].value = counts?.[key] || 0;
  }
  updateRoles(data.board?.roles);
  playerCount.addEventListener('change', () => updateRoles(DEFAULT_BOARDS[playerCount.value]));
  board.append(...makeField('默认人数', playerCount, 'count'), boardGrid);
  form.append(pauseRow, ...makeField('网页玩家公告', announcement, 'announcement'), board);
  if (actorCanEdit()) {
    const submit = node('button', '保存设置', 'primary');
    submit.type = 'submit';
    form.append(submit);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const payload = { pauseCreation: pause.checked, announcement: announcement.value, board: playerCount.value ? {
        playerCount: Number(playerCount.value), roles: Object.fromEntries(ROLE_KEYS.map(key => [key, Number(roles[key].value)])),
      } : null };
      actionDialog({ title: '保存运营设置', detail: '保存后应用于新创建的房间和网页玩家公告。', confirm: '保存设置',
        returnFocus: submit, send: reason => api('settings', { ...payload, reason }) });
    });
  } else {
    for (const control of form.querySelectorAll('input, textarea, select')) control.disabled = true;
  }
  get('settings').replaceChildren(form);
}

function renderOperators(entries) {
  const toolbar = node('div', null, 'toolbar');
  toolbar.append(node('p', '运营可处理账号和房间。只读可查看数据和设置。', 'subtle'));
  toolbar.append(button('添加管理员', () => {
    const username = node('input');
    username.maxLength = 32;
    username.pattern = '[a-z][a-z0-9_\\-]{2,31}';
    username.placeholder = '3～32 位小写字母、数字、短横或下划线';
    username.required = true;
    const role = choices([['viewer', roleName.viewer], ['operator', roleName.operator]], 'viewer');
    actionDialog({ title: '添加管理员', detail: '创建后只显示一次登录密钥。', confirm: '创建账号',
      fields: [...makeField('管理员账号', username, 'operator-name'), ...makeField('权限', role, 'operator-role')],
      send: reason => api('operators', { action: 'create', username: username.value, role: role.value, reason }),
    });
  }, 'primary'));
  const table = node('div');
  renderTable(table, ['管理员账号', '权限', '操作'], entries.map(entry => [
    entry.username, pill(roleName[entry.role]), entry.role === 'owner' ? '—' : actionRow(decision('operators', 'operator_remove',
      { username: entry.username, action: 'remove' }, '移除 ' + entry.username + ' 并终止该管理员的后台会话。', true)),
  ]), '暂无管理员');
  get('operators').replaceChildren(toolbar, table);
}

async function load() {
  const id = ++requestId;
  const active = view;
  notice('正在读取数据…');
  get('refresh').disabled = true;
  get('previous').disabled = true;
  get('next').disabled = true;
  nextPage = null;
  try {
    const path = active === 'audit' && pages.at(-1) ? 'audit?before=' + pages.at(-1) : active;
    const data = await api(path, active === 'users' ? { q: query, before: pages.at(-1) } : null);
    if (id !== requestId) return;
    if (active === 'overview') renderOverview(data);
    if (active === 'rooms') renderRooms(data.rooms);
    if (active === 'users') renderUsers(data.users);
    if (active === 'stats') renderStats(data);
    if (active === 'settings') renderSettings(data);
    if (active === 'operators') renderOperators(data.entries);
    if (active === 'audit') renderTable(get('audit'), ['动作', '时间（北京时间）', '管理员', '对象', '原因'],
      data.entries.map(entry => [actions[entry.action] || entry.action, timestamp(entry.at), entry.actor,
        entry.action.startsWith('user_') ? '账号 #' + entry.target : entry.target === 'operations' ? '运营设置' : entry.target,
        entry.reason || '—']), '暂无操作');
    nextPage = data.next || null;
    get('pager').hidden = !['users', 'audit'].includes(active) || (pages.length === 1 && !nextPage);
    get('page-number').textContent = '第 ' + pages.length + ' 页';
    notice('');
  } catch (error) {
    if (id !== requestId) return;
    if (error.status === 401) showLogin(get('dashboard').hidden ? '' : '登录已过期，请重新登录');
    else notice(error.message || '无法读取数据，请重试', true);
  } finally {
    if (id === requestId) {
      get('refresh').disabled = false;
      get('previous').disabled = pages.length < 2;
      get('next').disabled = !nextPage;
    }
  }
}

function select(next) {
  if (view !== next) { pages = [null]; get('pager').hidden = true; }
  view = next;
  get('title').textContent = tabs[next];
  for (const [key] of Object.entries(tabs)) get(key).hidden = key !== next;
  for (const button of document.querySelectorAll('[data-view]')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === next));
  }
  return load();
}

function showPasswordSetup(profile) {
  get('identity').textContent = profile.username + ' · ' + roleName[profile.role];
  get('login').hidden = true;
  get('dashboard').hidden = true;
  get('logout').hidden = false;
  get('secret').value = '';
  get('change-password').hidden = false;
  get('change-password-form').reset();
  notice('', false, 'password-status');
}

function showDashboard(profile) {
  admin = profile;
  get('identity').textContent = profile.username + ' · ' + roleName[profile.role];
  document.querySelector('[data-view="audit"]').hidden = !actorCanEdit();
  document.querySelector('[data-view="operators"]').hidden = profile.role !== 'owner';
  get('login').hidden = true;
  get('dashboard').hidden = false;
  get('logout').hidden = false;
  get('secret').value = '';
}

get('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button');
  button.disabled = true;
  notice('正在登录…', false, 'login-status');
  try {
    const profile = await api('login', { username: get('username').value.trim().toLowerCase(), secret: get('secret').value.trim() });
    if (profile.mustChangePassword) return showPasswordSetup(profile);
    showDashboard(profile);
    await select('overview');
  } catch (error) { notice(error.message || '登录失败，请重试', true, 'login-status'); }
  finally { button.disabled = false; }
});
get('change-password-form').addEventListener('submit', async event => {
  event.preventDefault();
  const password = get('new-password').value;
  const confirmation = get('confirm-password').value;
  if (password !== confirmation) return notice('两次输入的密码不一致', true, 'password-status');
  const button = event.currentTarget.querySelector('button');
  button.disabled = get('logout').disabled = true;
  notice('正在保存…', false, 'password-status');
  try {
    await api('change-password', { password, confirmation });
    setupKey = undefined;
    showLogin('密码已更新，请使用新密码登录', false);
    get('secret').focus();
  } catch (error) {
    if (error.status === 401 || error.status === 409) showLogin(error.message);
    else notice(error.message || '保存失败，请重试', true, 'password-status');
  } finally { button.disabled = get('logout').disabled = false; }
});
get('logout').addEventListener('click', async () => {
  get('logout').disabled = true;
  try { await api('logout', {}); showLogin(); }
  catch (error) {
    if (error.status === 401) showLogin();
    else notice(error.message || '退出失败，请重试', true, get('change-password').hidden ? 'notice' : 'password-status');
  } finally { get('logout').disabled = false; }
});
for (const button of document.querySelectorAll('[data-view]')) {
  button.addEventListener('click', () => select(button.dataset.view));
}
get('refresh').addEventListener('click', () => load());
get('search-form').addEventListener('submit', event => {
  event.preventDefault();
  query = get('query').value.trim();
  pages = [null];
  nextPage = null;
  void load();
});
get('previous').addEventListener('click', () => {
  if (pages.length > 1) { pages.pop(); void load(); }
});
get('next').addEventListener('click', () => {
  if (nextPage) { pages.push(nextPage); void load(); }
});

get('cancel').addEventListener('click', () => get('action-dialog').close());
get('action-dialog').addEventListener('cancel', event => {
  if (get('confirm').disabled) event.preventDefault();
});
get('action-dialog').addEventListener('close', () => {
  const previous = operation?.returnFocus;
  operation = null;
  if (previous?.isConnected) previous.focus();
  get('action-fields').replaceChildren();
});
get('action-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!operation?.send || get('confirm').disabled) return;
  const current = operation;
  get('confirm').disabled = get('cancel').disabled = true;
  const originalLabel = get('confirm').textContent;
  get('confirm').textContent = '正在处理…';
  notice('', false, 'action-status');
  try {
    const result = await current.send(get('reason').value);
    if (operation !== current) return;
    if (result.password) {
      const password = node('input');
      password.type = 'password';
      password.value = result.password;
      password.readOnly = true;
      password.autocomplete = 'off';
      const copy = button('复制密钥', async () => {
        try {
          await navigator.clipboard.writeText(password.value);
          copy.textContent = '已复制';
        } catch {
          password.type = 'text';
          password.select();
          notice('请手动复制选中的密钥', false, 'action-status');
        }
      });
      const reveal = button('显示密钥', () => {
        password.type = password.type === 'password' ? 'text' : 'password';
        reveal.textContent = password.type === 'password' ? '显示密钥' : '隐藏密钥';
      });
      actionDialog({ title: '管理员已创建', detail: '复制登录密钥交给对应管理员。关闭后将隐藏。',
        result: true, fields: [...makeField('登录密钥', password, 'generated-key'), actionRow(copy, reveal)] });
      await load();
    } else {
      get('action-dialog').close();
      const update = load();
      const id = requestId;
      await update;
      if (id === requestId && !get('dashboard').hidden && get('notice').hidden) notice('已完成 · ' + current.title);
    }
  } catch (error) {
    if (error.status === 401) showLogin('登录已过期，请重新登录');
    else if (operation === current) notice(error.message || '操作失败，请重试', true, 'action-status');
  } finally {
    get('confirm').disabled = get('cancel').disabled = false;
    if (operation === current) get('confirm').textContent = originalLabel;
  }
});

api('session').then(profile => {
  if (profile.mustChangePassword) return showPasswordSetup(profile);
  showDashboard(profile);
  return select('overview');
})
  .catch(error => showLogin(error.status === 401 ? '' : '暂时无法连接后台，请重试'));
