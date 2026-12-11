const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const notice = document.querySelector('#notice');
const state = { user: null, data: null, payroll: null, audit: null, users: null, demo: false, active: null, filters: {}, taskView: 'board' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const money = value => value == null ? 'Chưa tính' : new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value);
const quantity = new Intl.NumberFormat('vi-VN', {maximumFractionDigits: 6});
const payUnits = {money:'VND',number:'Số lượng',percent:'%'};
function payValue(code, value) {
  if (value == null) return 'Chưa nhập';
  const unit = state.data.pay_variables?.[code]?.unit;
  if (unit === 'money' || (!unit && !code.startsWith('cong_'))) return money(value);
  return quantity.format(value) + (unit === 'percent' ? '%' : '');
}
const date = value => value ? String(value).slice(0, 10).split('-').reverse().join('/') : '—';
const initials = value => String(value || '').split(/\s+/).slice(-2).map(s => s[0]).join('').toUpperCase();
const records = module => state.data?.records[module] || [];
const byId = (module, id) => records(module).find(i => i.id === Number(id));
const label = key => state.data?.labels[key] || key;
const period = () => state.data.today.slice(0, 7);
const path = module => Object.hasOwn(state.data.catalog, module) ? state.data.catalog[module].label : module;
const icons = {
  logo: '<path d="M5 19v-6m7 6V8m7 11V4" stroke-width="3"/>',
  home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-4v-6H8v6H4a1 1 0 0 1-1-1z"/>',
  overview: '<path d="M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z"/>',
  users: '<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v3m2-17a3 3 0 0 1 0 6m1 4a4 4 0 0 1 3 4v3"/>',
  box: '<path d="M4 5h16l2 12v3H2v-3zm-2 12h6l2 2h4l2-2h6"/>',
  doc: '<path d="M6 3h8l4 4v14H6zm8 0v5h5m-9 5h5m-5 4h5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  task: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 3 3 5-6"/>',
  pay: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 12h.01m10 0h.01"/><circle cx="12" cy="12" r="2"/>',
  org: '<path d="M12 8v5M5 17v-4h14v4"/><rect x="9" y="3" width="6" height="5" rx="1"/><rect x="2" y="17" width="6" height="4" rx="1"/><rect x="16" y="17" width="6" height="4" rx="1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
};
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${icons[name] || icons.doc}</svg>`;
const btn = (text, action, type = '', extra = '') => `<button type="button" class="btn ${type}" data-action="${action}" ${extra}>${text}</button>`;
const href = (text, key, type = 'secondary') => `<a class="btn ${type}" href="#${key}">${text}</a>`;
const badge = text => {
  const tone = /Đã duyệt|Hoàn thành|Hiệu lực|Đang làm việc|Đã chốt|Đủ dữ liệu/.test(text) ? 'ok'
    : /Thiếu|Từ chối|Quá hạn|Cần kiểm tra/.test(text) ? 'bad'
    : /Chờ|Sắp|Nháp/.test(text) ? 'warn' : '';
  return `<span class="tag ${tone}">${esc(text || '—')}</span>`;
};
const avatar = (value, i = 0) => `<span class="avatar ${['', 'alt', 'alt2'][i % 3]}" aria-hidden="true">${esc(initials(value))}</span>`;
const empty = (text = 'Không có dữ liệu phù hợp.') => `<p class="empty">${esc(text)}</p>`;

async function api(url, method = 'GET', values) {
  const headers = {};
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    if (state.user) headers['X-CSRF-Token'] = state.user.csrf;
  }
  const response = await fetch('/api/' + url, {
    method, headers, credentials: 'same-origin', body: method === 'GET' ? undefined : JSON.stringify(values ?? {}),
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && url !== 'login' && state.user) {
      state.user = state.data = state.payroll = state.audit = null;
      if (dialog.open) dialog.close();
      renderLogin(result.error);
    }
    const error = new Error(result.error || 'Không thể xử lý yêu cầu.');
    error.status = response.status;
    error.rows = result.rows;
    throw error;
  }
  return result;
}

let toastTimer;
function toast(message) {
  notice.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { notice.textContent = ''; }, 4200);
}

async function refresh() {
  state.data = await api('bootstrap');
  state.user = state.data.user;
  state.payroll = state.audit = state.users = null;
}

const views = {
  home: 'Bàn làm việc', overview: 'Tổng quan', inbox: 'Hộp việc cần xử lý', payroll: 'Tính lương',
  formula: 'Công thức lương', audit: 'Nhật ký & báo cáo', users: 'Tài khoản', document: 'Phân tích tài liệu',
};
const nav = [
  ['Không gian làm việc', [['home', 'Bàn làm việc', 'home'], ['overview', 'Tổng quan', 'overview'], ['inbox', 'Hộp việc cần xử lý', 'box']]],
  ['Nhân sự', [['employees', 'Nhân viên', 'users'], ['departments', 'Phòng ban', 'org'], ['positions', 'Chức vụ', 'org'], ['contracts', 'Hợp đồng', 'doc'], ['attendance', 'Chấm công', 'clock']]],
  ['Vận hành', [['operations', 'Nghiệp vụ nhân sự', 'doc'], ['training', 'Đào tạo', 'users'], ['debts', 'Công nợ', 'pay'], ['payroll', 'Tính lương', 'pay'], ['tasks', 'Giao việc', 'task'], ['document', 'Phân tích tài liệu', 'doc'], ['audit', 'Nhật ký & báo cáo', 'overview'], ['users', 'Tài khoản', 'users']]],
];
const operations = ['leave', 'overtime', 'allowances', 'advances', 'certificates', 'discipline'];
const page = () => location.hash.slice(1).split('/')[0] || 'home';
const personId = () => Number(location.hash.split('/')[1]);

function navLink(key, name, glyph, current) {
  return `<a href="#${key}" ${key === current ? 'aria-current="page"' : ''}>${glyph ? icon(glyph) : ''}${esc(name)}</a>`;
}

function shell(content, key) {
  const name = views[key] || path(key);
  app.innerHTML = `<div class="app-shell">
    <button class="scrim" data-action="menu" aria-label="Đóng menu"></button>
    <aside class="sidebar">
      <a class="brand" href="#home"><span class="brand-mark">${icon('logo')}</span> People Ops</a>
      <nav class="nav" aria-label="Điều hướng chính">${nav.map(([title, links]) => `<div class="nav-group"><p class="nav-title">${title}</p>${
        links.filter(([k]) => (k !== 'payroll' || state.user.payroll) && (k !== 'users' || state.user.role === 'admin') &&
          (k !== 'document' || state.user.department == null && (state.user.payroll || state.user.role === 'hr'))).map(([k, n, glyph]) => k === 'operations'
          ? `<details ${operations.includes(key) ? 'open' : ''}><summary>${icon(glyph)}${n}</summary><div class="subnav">${operations.filter(m => state.data.catalog[m]).map(m => navLink(m, path(m), '', key)).join('')}</div></details>`
          : navLink(k, n, glyph, ['formula','pay_inputs'].includes(key) ? 'payroll' : key === 'profile' ? 'employees' : key)).join('')}</div>`).join('')}</nav>
      <div class="sidebar-foot">${avatar(state.user.name)}<div><strong>${esc(state.user.name)}</strong><button class="logout" type="button" data-action="logout">Đăng xuất</button></div></div>
    </aside>
    <div class="layout-body"><header class="topbar"><div><button class="icon-button menu-toggle" type="button" data-action="menu" aria-label="Mở menu" aria-expanded="false">${icon('menu')}</button><strong>${esc(name)}</strong></div>
      <div><span class="muted date">${date(state.data.today)}</span>${href('Việc cần xử lý', 'inbox')}</div></header>
      <main class="workspace">${content}</main></div></div>`;
}

function heading(title, detail, actions = '') {
  return `<div class="page-head"><div><h1>${esc(title)}</h1><p>${esc(detail)}</p></div>${actions ? `<div class="actions">${actions}</div>` : ''}</div>`;
}

function renderLogin(message = '') {
  app.innerHTML = `<div class="login-shell"><section class="login-intro">
    <div class="brand"><span class="brand-mark">${icon('logo')}</span> People Ops</div>
    <div><h1>Không gian quản lý đội ngũ</h1><p>Xử lý yêu cầu, phân công và kiểm tra bảng lương.</p></div>
    <div>${state.demo ? 'Môi trường thử nghiệm · Dữ liệu mẫu' : 'Quản lý nhân sự'}</div>
    </section><form id="login-form" class="login-card"><h2>Đăng nhập</h2><p class="muted">Dùng tài khoản công việc để vào trang quản lý.</p>
    <div class="fields"><label>Email công việc<input name="email" type="email" autocomplete="username" required></label>
    <label>Mật khẩu<input name="password" type="password" autocomplete="current-password" required></label></div>
    <p class="error" role="alert">${esc(message)}</p><button class="btn" type="submit">Đăng nhập</button>
    ${state.demo ? btn('Điền tài khoản manager mẫu', 'fill-demo', 'secondary demo-fill') : '<p class="muted">Quên mật khẩu? Liên hệ quản trị viên để được đặt lại.</p>'}
    </form></div>`;
}

function holdForm(form, work) {
  const button = form.querySelector('[type=submit]');
  const error = form.querySelector('.error');
  button.disabled = true;
  error.textContent = '';
  return Promise.resolve().then(work).catch(e => { error.textContent = e.message; }).finally(() => { button.disabled = false; });
}

const approvalModules = ['leave', 'attendance', 'overtime', 'advances'];
const pending = () => approvalModules.flatMap(module => records(module)
  .filter(i => i.status === 'Chờ duyệt').map(row => ({ module, ...row })));
const taskOverdue = () => records('tasks').filter(row => row.status !== 'Hoàn thành' && row.end < state.data.today);
const contractSoon = () => {
  const next = new Date(state.data.today + 'T00:00:00Z');
  next.setUTCDate(next.getUTCDate() + 30);
  return records('contracts').filter(i => i.status === 'Hiệu lực' && i.end && i.end >= state.data.today && i.end <= next.toISOString().slice(0, 10));
};
const details = row => byId('employees', row.employee)?.name || byId('departments', row.department)?.name || 'Chưa phân công';
const contractParty = row => row.counterparty || byId('employees', row.employee)?.name;
const taskCreate = () => state.data.catalog.tasks.writable ? btn(icon('plus') + ' Giao việc mới', 'new', '', 'data-module="tasks"') : '';

function homeView(inbox = false) {
  const items = pending();
  const extra = inbox ? [] : records('tasks').filter(i => i.status === 'Chờ phân công')
    .map(row => ({ module: 'tasks', ...row }));
  const queue = [...items, ...extra];
  if (!queue.some(row => row.id === state.active)) state.active = queue[0]?.id;
  const item = queue.find(row => row.id === state.active);
  const run = state.payroll?.runs?.[0];
  const good = run?.snapshot.filter(i => !i.warnings.length).length;
  return heading(inbox ? 'Hộp việc cần xử lý' : 'Bàn làm việc',
    inbox ? 'Duyệt các yêu cầu trong phạm vi bạn quản lý.' : 'Xem việc đến hạn và xử lý yêu cầu ngay trong ngày.',
    inbox ? '' : taskCreate()) +
    (!inbox && state.user.payroll ? `<section class="banner"><div><strong>${run ? 'Kỳ lương ' + esc(run.period) : 'Kỳ lương hiện tại'}</strong><small>${run ? `${good}/${run.snapshot.length} hồ sơ đủ dữ liệu` : 'Chưa chạy bảng lương'} </small></div>${href('Rà soát kỳ lương', 'payroll')}</section>` : '') +
    `<section class="panel columns"><div><div class="panel-head"><h2>Việc cần xử lý</h2>${badge(queue.length + ' mục')}</div>
      <div class="queue">${queue.length ? queue.map((row, i) => `<button type="button" data-action="select" data-id="${row.id}" class="${row.id === item?.id ? 'selected' : ''}">${avatar(details(row), i)}<span class="queue-text"><strong>${esc(row.name)}</strong><small>${esc(details(row))} · ${esc(path(row.module))}</small></span>${badge(row.status)}</button>`).join('') : empty('Bạn đã xử lý hết các yêu cầu.')}</div></div>
      <div class="detail separated">${item ? `${badge(item.status)}<h2>${esc(item.name)}</h2><p class="muted">${esc(details(item))}</p><div class="facts">${item.module === 'leave'
        ? `<div><small>Ngày nghỉ</small><strong>${date(item.start)} – ${date(item.end)}</strong><small>${esc(item.days)} ngày phép</small></div><div><small>Số dư sau duyệt</small><strong>${esc(item.after_balance)} ngày</strong></div>`
        : `<div><small>Phân hệ</small><strong>${esc(path(item.module))}</strong></div><div><small>${item.end ? 'Hạn / ngày kết thúc' : 'Ngày ghi nhận'}</small><strong>${date(item.end || item.day || item.updated)}</strong></div>`}</div>
      <p>${esc(item.note || 'Hồ sơ chưa có ghi chú.')}</p><div class="actions">${item.module === 'tasks'
        ? btn('Mở và phân công', 'edit', '', `data-module="tasks" data-id="${item.id}"`)
        : approvalButtons(item.module, item)}${item.employee ? href('Xem hồ sơ', `profile/${item.employee}`) : ''}</div>`
      : empty('Chọn yêu cầu để xem chi tiết.')}</div></section>`;
}

function metric(name, val, caption, key) {
  return `<a class="panel metric" href="#${key}"><small>${esc(name)}</small><strong>${esc(val)}</strong><small>${esc(caption)}</small></a>`;
}

function overview() {
  const people = records('employees').filter(i => i.status !== 'Đã nghỉ');
  const departments = records('departments');
  const tasks = records('tasks');
  return heading('Tổng quan', 'Tình hình đội ngũ, hợp đồng và công việc trong phạm vi bạn quản lý.') +
    `<div class="metrics">${metric('Nhân viên', people.length, 'Đang làm việc hoặc thử việc', 'employees')}${metric('Phòng ban', departments.length, 'Cơ cấu tổ chức', 'departments')}${metric('Chờ xử lý', pending().length, 'Yêu cầu cần quyết định', 'inbox')}${metric('Hợp đồng sắp hết hạn', contractSoon().length, 'Trong 30 ngày tới', 'contracts')}</div>
    <div class="grid-split">
    <section class="panel"><div class="panel-head"><h2>Nhân sự theo phòng ban</h2></div><div class="panel-body">${departments.length ? departments.map(d => {
      const n = people.filter(i => i.department === d.id).length;
      return `<div class="bar-row"><span>${esc(d.name)}</span><progress max="${people.length || 1}" value="${n}" aria-label="${esc(d.name)}"></progress><strong>${n}</strong></div>`;
    }).join('') : empty()}</div></section>
    <section class="panel"><div class="panel-head"><h2>Tiến độ giao việc</h2>${href('Mở bảng việc', 'tasks')}</div><div class="panel-body">${['Chờ phân công', 'Đang thực hiện', 'Hoàn thành'].map(status => {
      const n = tasks.filter(i => i.status === status).length;
      return `<div class="bar-row"><span>${status}</span><progress max="${tasks.length || 1}" value="${n}" aria-label="${status}"></progress><strong>${n}</strong></div>`;
    }).join('')}<p class="muted">${taskOverdue().length} công việc quá hạn.</p></div></section></div>
    <section class="panel grid-footer"><div class="panel-head"><h2>Hợp đồng cần gia hạn</h2>${href('Tất cả hợp đồng', 'contracts')}</div>${contractSoon().length ? table(['Hợp đồng','Bên ký','Ngày hết hạn'], contractSoon().map(row => [esc(row.name),esc(contractParty(row) || '—'),date(row.end)])) : empty('Không có hợp đồng hết hạn trong 30 ngày tới.')}</section>`;
}

function table(headers, rows) {
  return rows.length ? `<div class="table-scroll"><table><thead><tr>${headers.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(value => `<td>${value}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : empty();
}

const columns = {
  departments: ['name','manager','description'], positions: ['name','department','description'],
  contracts: ['name','contract_type','party','department','end','status'], attendance: ['name','employee','day','hours','status'],
  leave: ['name','employee','start','end','days','status'], overtime: ['name','employee','day','hours','amount','status'],
  allowances: ['name','employee','period','amount'], advances: ['name','employee','period','amount','status'],
  certificates: ['name','employee','end'], discipline: ['name','employee','category','day'],
  training: ['name','category','department','start','status'], debts: ['name','category','department','amount','balance','end'],
  tasks: ['name','department','employee','end','priority','status'],
};
const refs = {department:'departments',employee:'employees',position:'positions',manager:'employees'};
function fieldText(key, value) {
  if (refs[key]) return esc(byId(refs[key], value)?.name || '—');
  if (['day','start','end'].includes(key)) return date(value);
  if (['amount','salary','balance'].includes(key)) return money(value);
  if (key === 'status') return badge(value);
  return esc(value ?? '—');
}

const descriptions = {
  employees:'Tìm theo tên, mã nhân viên, chức vụ hoặc phòng ban.',
  departments:'Cơ cấu tổ chức và người chịu trách nhiệm.',
  positions:'Chức vụ theo từng phòng ban.',
  contracts:'Quản lý bên ký, phòng ban phụ trách và hạn gia hạn.',
  attendance:'Đối chiếu ngày công và giờ làm đã xác nhận.',
  training:'Theo dõi chương trình, lớp, lịch học và kết quả đào tạo.',
  debts:'Quản lý khoản phải thu, phải trả và lịch sử thanh toán.',
  pay_inputs:'Nhập hoa hồng, doanh số và biến tùy chỉnh cho từng nhân viên trong kỳ.',
  tasks:'Phân công cho phòng ban hoặc chỉ định một nhân viên thực hiện.',
};

function matches(module, row) {
  const filters = state.filters[module] || {};
  const raw = [row.name, row.email, 'NV' + String(row.id).padStart(3,'0'), byId('departments',row.department)?.name, byId('positions',row.position)?.name];
  if (module === 'contracts') raw.push(contractParty(row), row.contract_type);
  if (module === 'pay_inputs') raw.push(byId('employees', row.employee)?.name, row.pay_variable);
  const norm = value => String(value || '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replaceAll('đ','d');
  return raw.some(value => norm(value).includes(norm(filters.search))) &&
    (!filters.department || row.department === Number(filters.department)) &&
    (!filters.contract_type || row.contract_type === filters.contract_type) &&
    (!filters.period || row.period === filters.period) &&
    (!filters.pay_variable || row.pay_variable === filters.pay_variable) &&
    (!filters.option || [row.status,row.category].includes(filters.option));
}

function approvalButtons(module, row) {
  if (row.status !== 'Chờ duyệt' || !state.data.catalog[module]?.writable) return '';
  const attrs = `data-module="${module}" data-id="${row.id}"`;
  return btn('Duyệt', 'decision', '', attrs + ' data-value="Đã duyệt"') +
    btn('Từ chối', 'decision', 'danger', attrs + ' data-value="Từ chối"');
}

function listSection(module) {
  const rows = records(module).filter(row => matches(module, row));
  if (module === 'employees') {
    return `<section class="panel"><div class="panel-head"><h2>Danh bạ nhân viên</h2><small>${rows.length} nhân viên</small></div><div class="directory">${rows.length ? rows.map((row, i) => `
      <a class="person" href="#profile/${row.id}">${avatar(row.name, i)}<span><strong>${esc(row.name)}</strong><small>${esc(byId('positions',row.position)?.name || 'Chưa có chức vụ')} · NV${String(row.id).padStart(3,'0')}</small></span><span class="department">${fieldText('department',row.department)}</span>${badge(row.status)}</a>`).join('') : empty()}</div></section>`;
  }
  if (module === 'tasks' && state.taskView === 'board') {
    return `<section class="kanban" aria-label="Bảng công việc">${state.data.catalog.tasks.choices.status.map(k => {
      const lane = rows.filter(i => i.status === k);
      return `<div class="lane"><h2>${esc(k)} · ${lane.length}</h2>${lane.length ? lane.map(i => `
        <button type="button" class="task" data-action="edit" data-module="tasks" data-id="${i.id}">
          <strong>${esc(i.name)}</strong><p>${esc(details(i))} · Hạn ${date(i.end)}</p>${badge(i.end < state.data.today && i.status !== 'Hoàn thành' ? 'Quá hạn' : i.priority)}
        </button>`).join('') : empty('Chưa có việc.')}</div>`;
    }).join('')}</section>`;
  }
  if (module === 'pay_inputs') {
    const content = table(['Nhân viên / Kỳ lương','Khoản lương','Thao tác'], rows.map(row => [
      `${fieldText('employee',row.employee)}<span class="cell-note">${esc(row.period)}</span>`,
      `${esc(state.data.pay_variables[row.pay_variable]?.label || row.pay_variable)}
        <span class="cell-note">${payValue(row.pay_variable,row.input_value)}</span>`,
      btn('Chi tiết','edit','secondary',`data-module="pay_inputs" data-id="${row.id}"`),
    ]));
    return `<section class="panel"><div class="panel-head"><h2>Giá trị đã nhập</h2><small>${rows.length} hồ sơ</small></div>${content}</section>`;
  }
  const keys = columns[module] || ['name'];
  return `<section class="panel"><div class="panel-head"><h2>${esc(path(module))}</h2><small>${rows.length} hồ sơ</small></div>
   ${table([...keys.map(k => ({balance:'Số dư',party:'Bên ký'}[k] || label(k))), 'Thao tác'],
    rows.map(i => [...keys.map(k => fieldText(k,k === 'party' ? contractParty(i) : i[k])), `<div class="actions">
    ${btn('Chi tiết', 'edit', 'secondary', `data-module="${module}" data-id="${i.id}"`)}
    ${approvalModules.includes(module) ? approvalButtons(module,i) : ''}
    ${module === 'debts' && i.balance > 0 && state.data.catalog.debts.writable ? btn('Thanh toán', 'payment', 'secondary', `data-id="${i.id}"`) : ''}
    </div>`]))}</section>`;
}

function listView(module) {
  const f = state.filters[module] || {};
  const opts = state.data.catalog[module].choices;
  const options = opts.category || opts.status || [];
  const choices = (items, current) => items.map(([k,s]) => `<option value="${esc(k)}" ${String(k) === String(current) ? 'selected' : ''}>${esc(s)}</option>`).join('');
  const action = !state.data.catalog[module].writable ? '' : module === 'tasks' ? taskCreate() :
    btn(icon('plus') + ({contracts:' Tạo hợp đồng',pay_inputs:' Nhập giá trị'}[module] || ' Tạo hồ sơ'), 'new', '', `data-module="${module}"`);
  const importAction = state.data.catalog[module].writable ? btn('Nhập Excel / Lark','import-open','secondary',`data-module="${module}"`) : '';
  const payActions = module === 'pay_inputs' ? href('Về bảng lương','payroll') + btn('Thêm biến lương','new-pay-variable','secondary') : '';
  return heading(path(module), descriptions[module] || 'Xem và cập nhật các hồ sơ thuộc phạm vi quản lý.', payActions + importAction + action) +
    `<div class="toolbar" data-filter="${module}"><input type="search" name="search" aria-label="Tìm kiếm" placeholder="${module === 'contracts' ? 'Tìm tên hợp đồng hoặc bên ký…' : 'Tìm theo tên hoặc mã…'}" value="${esc(f.search)}">
     ${module === 'departments' ? '' : `<select name="department" aria-label="Lọc phòng ban">${choices([['','Tất cả phòng ban'], ...records('departments').map(d=>[d.id,d.name])],f.department)}</select>`}
     ${opts.contract_type ? `<select name="contract_type" aria-label="Lọc loại hợp đồng">${choices([['','Tất cả loại hợp đồng'],...opts.contract_type.map(x=>[x,x])],f.contract_type)}</select>` : ''}
     ${module === 'pay_inputs' ? `<input type="month" name="period" aria-label="Lọc kỳ lương" value="${esc(f.period)}">
       <select name="pay_variable" aria-label="Lọc biến lương">${choices([['','Tất cả biến lương'],
       ...Object.entries(state.data.pay_variables).map(([code,v])=>[code,v.label])],f.pay_variable)}</select>` : ''}
     ${options.length ? `<select name="option" aria-label="${module === 'contracts' ? 'Lọc trạng thái' : 'Lọc trạng thái hoặc loại'}">${choices([['',module === 'contracts' ? 'Tất cả trạng thái' : 'Tất cả trạng thái / loại'],...options.map(x=>[x,x])],f.option)}</select>` : ''}
     ${module === 'tasks' ? btn(state.taskView === 'board' ? 'Xem dạng danh sách' : 'Xem Kanban','task-view','secondary') : ''}
    </div><div id="list-content">${listSection(module)}</div>`;
}

function profile() {
  const row = byId('employees', personId());
  if (!row) return heading('Hồ sơ nhân viên','Không tìm thấy nhân viên trong phạm vi của bạn.',href('Về danh bạ','employees'));
  const history = records('contracts').filter(i => i.employee === row.id);
  return heading(row.name, `NV${String(row.id).padStart(3,'0')} · Hồ sơ nhân viên`,
    (state.data.catalog.employees.writable ? btn('Sửa hồ sơ','edit','',`data-module="employees" data-id="${row.id}"`) : '') + href('Về danh bạ','employees')) +
    `<section class="panel columns"><div class="panel-body"><div class="actions">${avatar(row.name)}<h2>Thông tin công việc</h2>${badge(row.status)}</div><div class="facts">${['department','position','email','start',...(state.user.payroll ? ['salary'] : [])].map(key => `<div><small>${label(key)}</small><strong>${fieldText(key,row[key])}</strong></div>`).join('')}</div></div>
    <div class="panel-body separated"><h2>Hợp đồng</h2>${history.length ? history.map(i=>`<p>${esc(i.name)} · ${date(i.end)} ${badge(i.status)}</p>`).join('') : empty('Chưa có hợp đồng.')}${href('Mở danh sách hợp đồng','contracts')}</div></section>`;
}

const formulaValues = {luong_co_ban:18000000,cong_thuc_te:20,cong_chuan:22,phu_cap:500000,tang_ca:1000000,tam_ung:2000000,
  hoa_hong:2000000,doanh_so:40000000,ty_le_hoa_hong:5};
function payrollView() {
  const { runs, formulas } = state.payroll;
  const run = runs.find(i => i.id === state.run) || runs[0];
  const bad = run?.snapshot.filter(i => i.warnings.length).length || 0;
  return heading('Tính lương', 'Chạy thử, kiểm tra và chốt bảng lương theo kỳ.', btn('Đọc file lương','import-open','secondary','data-module="payroll"') + href('Dữ liệu kỳ lương','pay_inputs') + href('Thiết lập công thức','formula') + btn('Tính bảng lương','run')) +
    (run ? `<div class="banner ${bad ? 'warn' : ''}"><div><strong>${bad ? bad + ' hồ sơ cần kiểm tra trước khi chốt kỳ' : run.state === 'closed' ? 'Kỳ đã chốt' : 'Hồ sơ đã qua kiểm tra'}</strong>
    <small>${run.snapshot.length} nhân viên · ${run.auto_position ? 'Công thức theo chức vụ' : 'Công thức v' + (formulas.find(f=>f.id===run.formula)?.version ?? '—')}</small></div>
     ${run.state === 'draft' && !bad ? btn('Chốt kỳ lương', 'close-run','',`data-id="${run.id}"`) : ''}</div>
    <section class="panel"><div class="panel-head"><h2>Bảng lương</h2><select id="run-choice" aria-label="Chọn kỳ lương">${runs.map(i => `<option value="${i.id}" ${i.id===run.id?'selected':''}>${esc(i.period)} · ${i.state==='closed'?'Đã chốt':'Bản nháp'}</option>`).join('')}</select></div>
      ${table(['Nhân viên',...(run.auto_position ? ['Công thức áp dụng'] : []),'Công thực tế','Lương dự kiến','Trạng thái','Chi tiết'],run.snapshot.map(i=>[
        run.auto_position && i.position_name ? `<strong>${esc(i.name)}</strong><span class="cell-note">${esc(i.position_name)}</span>` : esc(i.name),
        ...(run.auto_position ? [esc(i.formula.name) + ' · v' + i.formula.version] : []),
        esc(i.values.cong_thuc_te),money(i.result),badge(i.warnings.length?'Cần kiểm tra':'Đủ dữ liệu'), btn('Xem cách tính','run-detail','secondary',`data-id="${i.employee}" data-run="${run.id}"`)]))}</section>`
      : `<section class="panel"><div class="panel-head"><h2>Chưa có kỳ lương</h2></div>${empty('Chọn kỳ lương và số ngày công chuẩn để chạy bảng lương theo chức vụ.')}</section>`);
}

function formulaView() {
  const formula = state.payroll.formulas[0];
  return heading('Công thức lương', 'Tùy chỉnh công thức, chạy thử và lưu thành phiên bản có hiệu lực.',btn('Đọc file lương','import-open','secondary','data-module="payroll"') + href('Dữ liệu kỳ lương','pay_inputs') + href('Về bảng lương','payroll')) +
    `<div class="grid-split"><section class="panel"><div class="panel-head"><h2>Trình soạn công thức</h2></div><form id="formula-form" class="panel-body">
    <div class="fields"><label>Tên công thức<input name="name" value="${esc(formula.name)}" required></label><label>Ngày hiệu lực<input name="effective" type="date" value="${state.data.today}" required></label>
    <label class="full">Áp dụng cho<select name="position"><option value="">Công thức chung</option>${records('positions').map(p=>`<option value="${p.id}" ${p.id===formula.position?'selected':''}>${esc(p.name)} · ${fieldText('department',p.department)}</option>`).join('')}</select></label>
    <label class="full">Biểu thức<textarea name="expression" class="expression" required maxlength="400">${esc(state.importExpression || formula.expression)}</textarea></label></div>
    <div class="variable-list">${Object.entries(state.payroll.variables).map(([key, value]) => btn(esc(value),'variable','secondary',`data-value="${esc(key)}"`)).join('')}</div>
    <p class="muted">Với biến phần trăm, nhập 5 cho 5% và chia cho 100 trong công thức.</p>
    <div class="actions">${btn('Chạy thử', 'formula-test', 'secondary')}<button class="btn" type="submit">Lưu phiên bản</button></div><p class="error" role="alert"></p>
    </form></section><section class="panel"><div class="panel-head"><h2>Phiên bản đã lưu</h2></div>
    ${table(['Công thức','Áp dụng cho','Hiệu lực'],state.payroll.formulas.map(i=>[`${esc(i.name)} · v${i.version}`,i.position ? fieldText('position',i.position) : 'Công thức chung',date(i.effective)]))}</section></div>`;
}

function auditView() {
  return heading('Nhật ký & báo cáo','Tra cứu thay đổi và xuất số liệu trong phạm vi được xem.',btn('Xuất danh bạ CSV','export','secondary')) +
    `<section class="panel"><div class="panel-head"><h2>Nhật ký thao tác</h2></div>${table(['Thao tác','Phân hệ','Người thực hiện','Thời điểm','Thay đổi'],
      state.audit.map(i=>[esc(i.action),esc(path(i.module)),esc(i.user),date(i.created)+' '+esc(i.created.slice(11,16)),
       `<details><summary>Xem chi tiết</summary><p>Trước</p><pre>${esc(JSON.stringify(i.before_data,null,2))}</pre><p>Sau</p><pre>${esc(JSON.stringify(i.after_data,null,2))}</pre></details>`]))}</section>`;
}

const roles = { manager:'Manager', hr:'Nhân sự', payroll:'Tính lương', admin:'Quản trị' };
function userView() {
  return heading('Tài khoản','Cấp quyền theo vai trò và phòng ban, đặt lại mật khẩu khi cần.',btn('Thêm tài khoản','user-edit')) +
    `<section class="panel">${table(['Họ tên','Email','Vai trò','Phòng ban','Trạng thái','Thao tác'],
      state.users.map(i=>[esc(i.name),esc(i.email),esc(roles[i.role]),fieldText('department',i.department),badge(i.active?'Hoạt động':'Đã khóa'),
      btn('Chỉnh sửa','user-edit','secondary',`data-id="${i.id}"`)]))}</section>`;
}

function editUser(id) {
  const row = state.users.find(i=>i.id===id) || {};
  const options = (entries, value) => entries.map(([k,s])=>`<option value="${esc(k)}" ${String(k)===String(value)?'selected':''}>${esc(s)}</option>`).join('');
  openDialog(id?'Chỉnh sửa tài khoản':'Thêm tài khoản',`<div class="fields">
    <label>Họ tên<input name="name" required value="${esc(row.name)}"></label>
    <label>Email<input name="email" type="email" required value="${esc(row.email)}"></label>
    <label>Vai trò<select name="role">${options(Object.entries(roles),row.role)}</select></label>
    <label>Phòng ban<select name="department">${options([['','Toàn công ty'],...records('departments').map(i=>[i.id,i.name])],row.department)}</select></label>
    <label>Quyền tính lương<select name="payroll">${options([['0','Mặc định theo vai trò'],['1','Được truy cập']],row.payroll)}</select></label>
    <label>Trạng thái<select name="active">${options([['1','Hoạt động'],['0','Khóa tài khoản']],row.active)}</select></label>
    <label class="full">${id?'Mật khẩu mới (để trống nếu giữ nguyên)':'Mật khẩu ban đầu'}<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" ${id?'':'required'}></label>
  </div>`, 'Lưu tài khoản',async data=>{await api('users'+(id?'/'+id:''),id?'PUT':'POST',data);await finish('Đã lưu tài khoản.');});
}

function render() {
  if (!state.user || !state.data) return;
  const current = page();
  if (current === 'home' || current === 'inbox') return shell(homeView(current === 'inbox'),current);
  if (current === 'overview') return shell(overview(),current);
  if (current === 'profile') return shell(profile(),current);
  if (current === 'payroll' || current === 'formula') {
    if (!state.user.payroll) return shell(heading('Tính lương','Tài khoản chưa có quyền xem bảng lương.'), current);
    return shell(state.payroll ? current === 'formula' ? formulaView() : payrollView() : empty('Đang tải bảng lương…'),current);
  }
  if (current === 'audit') return shell(state.audit ? auditView() : empty('Đang tải nhật ký…'), current);
  if (current === 'document') return shell(heading('Phân tích tài liệu','Tóm tắt và rà dữ liệu từ các tài liệu Excel, Lark, PDF có chữ hoặc DOCX.',btn('Cài đặt AI cloud','cloud-settings','secondary')) +
    `<section class="panel panel-body import-entry"><h2>Đọc tài liệu bằng AI cloud</h2><p class="muted">Xem trước trên máy và xác nhận nội dung gửi đi trước khi phân tích.</p>
    ${btn('Chọn tài liệu','import-open','','data-module="document"')}</section>`,current);
  if (current === 'users' && state.user.role === 'admin') return shell(state.users ? userView() : empty('Đang tải tài khoản…'),current);
  if (state.data.catalog[current]) return shell(listView(current),current);
  shell(heading('Trang không có sẵn','Chọn một mục trong menu.',href('Về bàn làm việc','home')),current);
}

async function loadPage() {
  if (!state.user) return;
  const current = page();
  render();
  if (['home','payroll','formula'].includes(current) && !state.payroll && state.user.payroll) state.payroll = await api('payroll');
  if (current === 'audit' && !state.audit) state.audit = await api('audit');
  if (current === 'users' && state.user.role === 'admin' && !state.users) state.users = await api('users');
  render();
}

function openDialog(title, html, submit, afterSave) {
  if (dialog.open) dialog.close();
  dialog.innerHTML = `<form><div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2><button class="icon-button" type="button" data-action="dismiss" aria-label="Đóng">${icon('close')}</button></div>
   <div class="dialog-body">${html}<p class="error" role="alert"></p></div>
   ${submit ? `<div class="dialog-foot">${btn('Hủy','dismiss','secondary')}<button class="btn" type="submit">${esc(submit)}</button></div>` : ''}</form>`;
  if (submit) {
    const form = dialog.querySelector('form');
    form.addEventListener('submit', e => { e.preventDefault(); holdForm(form,()=>afterSave(Object.fromEntries(new FormData(form)),form)); });
  }
  dialog.showModal();
}

let importState;
const formats = '.xlsx,.xls,.csv,.tsv,.docx,.pdf,.txt';
const file64 = file => new Promise((resolve,reject)=>{
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(',')[1]);
  reader.onerror = () => reject(new Error('Không đọc được file.'));
  reader.readAsDataURL(file);
});

function openImport(module) {
  importState = { module };
  const byteLimit = state.data.file_limit;
  const maxSize = byteLimit / 1_048_576;
  dialog.classList.add('wide');
  openDialog(module === 'payroll' ? 'Đọc file lương' : module === 'document' ? 'Phân tích tài liệu' : 'Nhập ' + path(module).toLowerCase(),
    `<div class="import-entry"><p>Với Lark Sheets hoặc Lark Base, tải xuống Excel hoặc CSV rồi chọn file đã xuất.</p>
    <label>Chọn file · tối đa ${maxSize} MB<input type="file" name="import-file" accept="${module==='payroll'||module==='document'?formats:'.xlsx,.xls,.csv,.tsv'}" required></label></div>`,
    'Đọc file',async (_,form)=>{
      const file=form.elements['import-file'].files[0];
      if(!file || file.size>byteLimit) throw new Error(`Chọn file có dung lượng tối đa ${maxSize} MB.`);
      importState.upload = {module,name:file.name,content:await file64(file)};
      importState.preview = await api('import/preview','POST',importState.upload);
      importState.mapping = {...importState.preview.mapping};
      importPreview();
    });
}

function formulaChoices(items) {
  return items.length ? items.map((item,i)=>`<article class="formula-suggestion">
    <strong>${item.checked ? `Khớp ${item.matched}/${item.checked} dòng có kết quả` : 'Trích công thức gốc · cần chạy thử'}</strong>
    <code>${esc(item.expression)}</code><small>${item.evidence.map(esc).join(' · ')}</small>
    ${item.checked && item.matched !== item.checked ? '<p class="error">Có kết quả lệch. Rà lại dữ liệu trước khi sử dụng.</p>' : ''}
    ${btn('Mở trong trình công thức','import-formula','secondary',`data-id="${i}"`)}</article>`).join('') :
    '<p class="muted">Chưa tìm thấy biểu thức có thể kiểm chứng. Bảng chỉ có số liệu thường không đủ để suy ra một công thức duy nhất.</p>';
}

function importPreview() {
  const {preview,upload,module,mapping,ai} = importState;
  const isSheet = preview.type==='sheet';
  const provider = preview.cloud_provider;
  const gemini = provider === 'Gemini';
  const groqBackup = preview.has_groq_backup;
  const allowCommit = isSheet && !['payroll','document'].includes(module);
  const formulas = ai?.formulas?.length ? ai.formulas : preview.formulas || [];
  importState.formulas=formulas;
  const excerpt = isSheet ?
    `<div class="actions import-selectors"><label>Trang tính<select id="import-sheet">${preview.tabs.map(tab=>`<option ${tab===preview.sheet?'selected':''}>${esc(tab)}</option>`).join('')}</select></label>
    <label>Dòng tiêu đề<input type="number" id="import-header" min="1" max="10" value="${preview.header}"></label>${btn('Đọc lại trang tính','import-rescan','secondary')}</div>
    <p class="muted">Xem trước ${preview.rows.length}/${preview.count} dòng.</p>
    ${table(['Dòng', ...preview.headers.map((h,i)=>h || 'Cột '+(i+1))],preview.rows.map(row=>[String(row.row),...row.values.map((v,i)=>esc(v ?? row.formulas?.[i] ?? '—'))]))}` :
    gemini ? `<label>Phần văn bản gửi Gemini<textarea id="cloud-excerpt" rows="6" maxlength="2800">${esc(importState.cloudExcerpt ?? preview.excerpt)}</textarea></label>` :
    `<div class="source-excerpt"><h3>Văn bản trích từ tài liệu</h3><pre>${esc(preview.excerpt)}</pre></div>`;
  const selectors = allowCommit ? `<h3>Ánh xạ cột</h3><div class="fields import-fields">${Object.entries(preview.fields).map(([field,title])=>
    `<label>${esc(title)}${preview.required.includes(field)?' *':''}<select name="map-${field}"><option value="">Bỏ qua</option>${preview.headers.map((h,i)=>
      `<option value="${i}" ${mapping[field]===i?'selected':''}>${esc(h || 'Cột '+(i+1))}</option>`).join('')}</select></label>`).join('')}</div>` : '';
  openDialog(allowCommit?'Xem trước và nhập':module==='payroll'?'Phân tích file lương':'Phân tích tài liệu',
    `<div class="import-entry"><div class="actions"><strong>${esc(upload.name)}</strong>${btn('Phân tích bằng ' + provider,'import-analyze','secondary')}${btn('Cài đặt AI cloud','cloud-settings','secondary','data-import="1"')}</div>
    <p class="muted">${isSheet ? 'AI nhận tiêu đề, số dòng và ví dụ công thức. Giá trị các dòng chỉ dùng để đối chiếu trên máy.' : 'AI nhận phần văn bản bên dưới.'}</p>
    ${isSheet ? `<details><summary>Xem thông tin dự kiến gửi ${esc(provider)}</summary><pre class="cloud-source">${esc(JSON.stringify(preview.cloud_preview,null,2))}</pre></details>` : ''}
    ${gemini ? '<p class="muted">Với Gemini Free, chỉ gửi nội dung đã loại bỏ thông tin cá nhân và nội dung mật. <a href="https://aistudio.google.com/docs/terms#data-use-unpaid" target="_blank" rel="noopener noreferrer">Điều khoản dữ liệu</a></p>' : ''}
    <label class="cloud-consent"><input type="checkbox" id="cloud-consent">${groqBackup ?
      'Tôi đồng ý gửi nội dung đã rà soát đến Gemini và dùng Groq nếu Gemini hết hạn mức.' :
      gemini ? 'Tôi xác nhận nội dung đã rà soát có thể gửi Gemini.' : 'Tôi đồng ý gửi nội dung xem trước đến Groq để phân tích.'}</label>
    <div id="ai-status" role="status"></div>
    ${ai ? `<section class="source-excerpt"><h3>Nhận xét từ AI</h3><p class="muted">${ai.provider !== provider ? `Đã dùng ${esc(ai.provider)} vì ${esc(provider)} hết hạn mức.` : esc(ai.provider)}</p>${ai.kind ? `<p class="muted">Loại tài liệu dự đoán: ${esc(ai.kind)}</p>` : ''}<p>${esc(ai.summary || 'Chưa có tóm tắt.')}</p>${ai.warnings.length?`<ul>${ai.warnings.map(w=>`<li>${esc(w)}</li>`).join('')}</ul>`:''}
    ${Object.keys(ai.mapping).length?btn('Áp dụng gợi ý ánh xạ','import-map','secondary'):''}</section>` : ''}
    ${excerpt}${module==='payroll'?`<section class="import-entry"><h3>Công thức tìm được</h3>${formulaChoices(formulas)}</section>`:''}${selectors}</div>`,
    allowCommit ? 'Xác nhận nhập' : null, async(_,form)=>{
      readMapping(form);
      try {
        const result=await api('import/commit','POST',{...upload,mapping:importState.mapping});
        await finish(`Đã nhập ${result.created} hồ sơ.`);
      } catch(e) {
        if(e.rows) e.message += '\n' + e.rows.map(i=>`Dòng ${i.row}: ${i.message}`).join('\n');
        throw e;
      }
    });
  dialog.querySelector('#cloud-excerpt')?.addEventListener('input', event => {
    importState.cloudExcerpt = event.target.value;
    dialog.querySelector('#cloud-consent').checked = false;
  });
}

function readMapping(form = dialog.querySelector('form')) {
  const selects = [...form.querySelectorAll('select[name^="map-"]')];
  if (selects.length) importState.mapping = Object.fromEntries(selects.filter(el=>el.value !== '').map(el=>[el.name.slice(4),Number(el.value)]));
}

async function cloudSettings(returnToImport) {
  if (returnToImport) readMapping();
  const settings = await api('import/cloud');
  const primaryGemini = settings.provider === 'Gemini';
  if (returnToImport) importState.preview.has_groq_backup = primaryGemini && settings.groq_configured;
  const content = `<div class="import-entry"><p><strong>${esc(settings.provider)} Cloud</strong> · ${esc(settings.model)}</p>
    <p class="muted">${settings.configured ? 'Đã có khóa API.' : 'Chưa có khóa API. Tạo khóa bằng tài khoản Free của bạn.'}</p>
    ${primaryGemini ? `<p><strong>Groq dự phòng</strong> · ${settings.groq_configured ? 'Đã cấu hình' : 'Chưa có khóa API'}</p>` : ''}
    ${settings.can_configure ? '<p><a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer">Mở trang tạo khóa Groq</a></p>' : ''}
    ${settings.can_configure ? `
    <label>Khóa API Groq<input name="key" type="password" autocomplete="new-password" placeholder="gsk_…" required></label>
    <small>Khóa chỉ lưu trong bộ nhớ đến khi People Ops khởi động lại. Dùng biến môi trường để cấu hình khi khởi động.</small>
    ${settings.groq_configured ? btn('Xóa khóa Groq khỏi phiên chạy','cloud-remove','danger',returnToImport?'data-import="1"':'') : ''}` :
    '<p class="muted">Khóa Groq được quản lý trên máy chủ.</p>'}
    ${returnToImport ? btn('Về xem trước','import-back','secondary') : ''}</div>`;
  openDialog('Cài đặt AI cloud', content, settings.can_configure ? 'Lưu khóa' : null, async values => {
    const updated = await api('import/cloud','PUT',{key:values.key.trim()});
    if (returnToImport) {
      importState.preview.has_groq_backup = primaryGemini && updated.groq_configured;
      importPreview();
    } else dialog.close();
    toast('Đã lưu khóa Groq cho phiên chạy.');
  });
}

dialog.addEventListener('close', () => {
  if (!dialog.open) dialog.classList.remove('wide');
});

function editorField(key, value, config) {
  const mandatory = config.required.includes(key) ? 'required' : '';
  const full = ['name','note','description'].includes(key) ? ' class="full"' : '';
  const related = refs[key];
  const choices = related ? records(related).map(i => [i.id, i.name]) : key === 'pay_variable' ?
    Object.entries(state.data.pay_variables).map(([code,v]) => [code, v.label + ' (' + payUnits[v.unit] + ')']) :
    config.choices[key]?.map(v => [v,v]);
  let control;
  if (choices) {
    control = `<select name="${key}" ${mandatory}><option value="">Chọn ${esc(label(key).toLowerCase())}</option>${choices.map(([id,name]) => `<option value="${esc(id)}" ${String(id)===String(value)?'selected':''}>${esc(name)}</option>`).join('')}</select>`;
  } else if (['note','description'].includes(key)) {
    control = `<textarea name="${key}" maxlength="1600">${esc(value)}</textarea>`;
  } else {
    const type = {start:'date',end:'date',day:'date',period:'month',email:'email',hours:'number',amount:'number',salary:'number',days:'number',allowance_days:'number',input_value:'number'}[key] || 'text';
    const step = key === 'input_value' ? 'any' : ['hours','days','allowance_days'].includes(key) ? '0.25' : '1';
    control = `<input type="${type}" name="${key}" value="${esc(value)}" ${mandatory} ${type==='number' ? `min="0" step="${step}"` : 'maxlength="1600"'}>`;
  }
  return `<label${full}>${esc(label(key))}${control}</label>`;
}

function edit(module, id) {
  const row = byId(module,id) || {};
  const source = state.data.catalog[module];
  const config = {...source, fields:source.fields.filter(key => key!=='status' || !approvalModules.includes(module))};
  const defaults = {status:config.choices.status?.[0],priority:'Bình thường',
    period:state.filters[module]?.period || period(),contract_type:config.choices.contract_type?.[0],
    pay_variable:state.filters[module]?.pay_variable};
  const fields = config.fields.map(key => editorField(key,row[key] ?? defaults[key],config)).join('');
  const status = row.status && approvalModules.includes(module) ? `<p>${badge(row.status)}</p>` : '';
  const payments = module === 'debts' && row.id ? `<h3>Lịch sử thanh toán</h3><p>Số dư ${money(row.balance)}</p>${table(['Ngày','Số tiền','Ghi chú'],(row.payments||[]).map(i=>[date(i.created),money(i.amount),esc(i.note)]))}` : '';
  const attachments = module === 'contracts' && row.id ? `<h3>Tệp hợp đồng</h3>${(row.attachments||[]).map(file=>`<p><a href="/api/contracts/${row.id}/files/${file.id}">${esc(file.name)}</a></p>`).join('')}
    ${source.writable ? btn('Thêm tệp', 'attachment', 'secondary', `data-id="${row.id}"`) : ''}` : '';
  openDialog((id?(source.writable?'Chỉnh sửa':'Chi tiết'):'Tạo') + ' · ' + path(module), status + `<fieldset ${source.writable ? '' : 'disabled'} class="fields">${fields}</fieldset>` + payments + attachments, source.writable ? 'Lưu hồ sơ' : null, async data => {
    if (!id && module === 'tasks' && data.employee && data.status==='Chờ phân công') data.status='Đang thực hiện';
    await api('records/'+module+(id?'/'+id:''),id?'PUT':'POST',data);
    await finish(module === 'contracts' ? 'Đã lưu hợp đồng.' : 'Đã lưu hồ sơ.');
  });
  if (module === 'contracts') {
    const form = dialog.querySelector('form');
    const kind = form.elements.contract_type;
    kind.required = true;
    const updateFields = () => {
      const staff = kind.value === config.choices.contract_type[0];
      for (const key of ['employee','counterparty','department','amount']) {
        const input = form.elements[key];
        const show = key === 'employee' ? staff : !staff;
        input.closest('label').hidden = !show;
        input.disabled = !show;
        input.required = show && key !== 'amount';
      }
    };
    kind.addEventListener('change', updateFields);
    updateFields();
  }
  if (module === 'pay_inputs') {
    const form = dialog.querySelector('form');
    const variable = form.elements.pay_variable;
    const input = form.elements.input_value;
    const updateUnit = () => {
      const unit = state.data.pay_variables[variable.value]?.unit;
      input.step = unit === 'money' ? '1' : 'any';
      input.max = unit === 'percent' ? '100' : '1000000000000';
      input.placeholder = unit === 'percent' ? 'Ví dụ 5 cho 5%' : '';
    };
    variable.addEventListener('change', updateUnit);
    updateUnit();
  }
}

function newPayVariable() {
  openDialog('Thêm biến lương', `<div class="fields">
    <label>Tên biến<input name="label" maxlength="100" required placeholder="Ví dụ Thưởng dự án"></label>
    <label>Mã dùng trong công thức<input name="code" maxlength="40" pattern="[a-z][a-z0-9_]{1,39}" required placeholder="thuong_du_an"></label>
    <label>Đơn vị<select name="unit">${Object.entries(payUnits).map(([key,text])=>`<option value="${key}">${text}</option>`).join('')}</select></label>
    </div>`, 'Lưu biến', async data => {
    await api('payroll/variables','POST',data);
    await finish('Đã thêm biến lương.');
  });
}

function uploadContract(id) {
  const byteLimit = state.data.file_limit;
  const maxSize = byteLimit / 1_048_576;
  openDialog('Đính kèm hợp đồng',`<label>Tệp hợp đồng, tối đa ${maxSize} MB<input type="file" name="file" accept=".pdf,.docx,.jpg,.jpeg,.png" required></label>`, 'Lưu tệp', async (data,form)=>{
    const file=form.elements.file.files[0];
    if(!file || file.size>byteLimit) throw new Error(`Chọn tệp có dung lượng tối đa ${maxSize} MB.`);
    const content=await file64(file);
    await api(`contracts/${id}/files`,'POST',{name:file.name,content}); await finish('Đã lưu tệp hợp đồng.');
  });
}

async function finish(message) {
  if (dialog.open) dialog.close();
  await refresh();
  await loadPage();
  toast(message);
}

function decision(module, id, value) {
  const row = byId(module,id);
  openDialog(value === 'Đã duyệt' ? 'Duyệt yêu cầu' : 'Từ chối yêu cầu',
    `<p>${esc(row.name)} · ${esc(details(row))}</p>`, 'Xác nhận', async () => {
      await api(`records/${module}/${id}/approve`,'POST',{status:value});
      await finish('Đã xử lý yêu cầu.');
    });
}

function payment(id) {
  const row=byId('debts',id);
  openDialog('Ghi nhận thanh toán', `<p>Số dư ${money(row.balance)}</p><div class="fields">
    <label class="full">Số tiền<input name="amount" type="number" min="1" max="${row.balance}" required></label>
    <label class="full">Ghi chú<input name="note" maxlength="500"></label></div>`,'Lưu thanh toán', async data=>{
    await api('debts/'+id+'/payments','POST',data); await finish('Đã ghi nhận thanh toán.');
  });
}

function runDialog() {
  openDialog('Tính bảng lương',`<div class="fields"><label>Kỳ lương<input type="month" name="period" value="${period()}" required></label>
   <label>Ngày công chuẩn<input type="number" name="standard" value="22" min="1" max="31" step="0.5" required></label>
   <label class="full">Công thức<select name="formula"><option value="">Tự chọn theo chức vụ</option>${state.payroll.formulas.filter(i=>!i.position).map(i=>`<option value="${i.id}">${esc(i.name)} v${i.version} · ${date(i.effective)}</option>`).join('')}</select></label></div>
   <p class="muted">Chức vụ có công thức riêng sẽ được ưu tiên. Các vị trí còn lại dùng công thức chung đang có hiệu lực.</p>`, 'Tính và rà soát',async data=>{
     data.auto_position = !data.formula;
     const result=await api('runs','POST',data); state.run=result.id; await finish('Đã tính bảng lương nháp.');
   });
}

function runDetail(id, employee) {
  const run=state.payroll.runs.find(i=>i.id===id);
  const item=run.snapshot.find(i=>i.employee===employee);
  const formula=item.formula || state.payroll.formulas.find(i=>i.id===run.formula);
  openDialog('Chi tiết lương · '+item.name,`<p class="muted">Kỳ ${esc(run.period)} · ${esc(formula.name)} v${formula.version}</p><pre>${esc(formula.expression)}</pre>
    ${table(['Thông tin đầu vào','Giá trị'],Object.entries(item.values).map(([key,val])=>[esc(state.payroll.variables[key] || key),payValue(key,val)]))}
    <p><strong>Lương thực nhận ${money(item.result)}</strong></p>${item.warnings.map(w=>`<p class="error">${esc(w)}</p>`).join('')}`);
}

function formulaTest() {
  const expression=app.querySelector('[name=expression]').value;
  const keys = new Set(expression.match(/\b[a-z][a-z0-9_]*\b/g) || []);
  const variables = Object.entries(state.payroll.variables).filter(([key]) => keys.has(key));
  openDialog('Chạy thử công thức',`<div class="fields">${variables.map(([key,title])=>{
    const percent = state.data.pay_variables?.[key]?.unit === 'percent';
    return `<label>${esc(title)}${percent ? ' (%)' : ''}<input type="number" name="${key}" min="0" step="any"
      ${percent ? 'max="100"' : ''} value="${formulaValues[key] ?? 0}" required></label>`;
  }).join('')}</div><p id="test-value" role="status"></p>`,'Tính thử',async (values,form)=>{
    const result=await api('formulas/test','POST',{expression,values});
    form.querySelector('#test-value').textContent='Kết quả: '+money(result.result);
  });
}

function exportCsv() {
  const safe = value => {
    const raw = String(value ?? '');
    return '"' + (/^[=+\-@\t\r]/.test(raw) ? "'" : '') + raw.replaceAll('"','""') + '"';
  };
  const rows=[['Mã','Nhân viên','Phòng ban','Email','Trạng thái'], ...records('employees').map(i=>[
    'NV'+String(i.id).padStart(3,'0'),i.name,byId('departments',i.department)?.name,i.email,i.status,
  ])];
  const url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(row=>row.map(safe).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a'); link.href=url; link.download='danh-ba-nhan-vien.csv'; link.click();
  setTimeout(()=>URL.revokeObjectURL(url), 2000);
}

document.addEventListener('click', async event => {
  const button=event.target.closest('[data-action]');
  if (!button) return;
  const {action,module,id,value,run}=button.dataset;
  try {
    switch(action) {
      case 'menu': {
        const open=app.querySelector('.sidebar').classList.toggle('open');
        app.querySelector('.scrim').classList.toggle('open',open);
        app.querySelector('.menu-toggle').setAttribute('aria-expanded',open);
        break;
      }
      case 'fill-demo': {
        const form=app.querySelector('#login-form');
        form.email.value='manager@example.test'; form.password.value='PeopleOps-Demo-2026!'; break;
      }
      case 'logout':
        await api('logout','POST'); state.user=state.data=state.payroll=state.audit=null; state.filters={}; renderLogin(); break;
      case 'dismiss': dialog.close(); break;
      case 'new': edit(module); break;
      case 'new-pay-variable': newPayVariable(); break;
      case 'edit': edit(module,Number(id)); break;
      case 'decision': decision(module,Number(id),value); break;
      case 'payment': payment(Number(id)); break;
      case 'attachment': uploadContract(Number(id)); break;
      case 'user-edit': editUser(Number(id)); break;
      case 'import-open': openImport(module); break;
      case 'cloud-settings': await cloudSettings(button.dataset.import === '1'); break;
      case 'cloud-remove':
        await api('import/cloud','PUT',{key:''});
        toast('Đã xóa khóa Groq khỏi bộ nhớ.');
        await cloudSettings(button.dataset.import === '1');
        break;
      case 'import-back': importPreview(); break;
      case 'import-rescan': {
        const sheet=dialog.querySelector('#import-sheet').value;
        const header=dialog.querySelector('#import-header').value;
        const upload={...importState.upload,sheet,header};
        button.disabled=true;
        try {
          const preview=await api('import/preview','POST',upload);
          Object.assign(importState,{upload,preview,mapping:{...preview.mapping},ai:null});
          importPreview();
        } finally {button.disabled=false;}
        break;
      }
      case 'import-analyze': {
        if (!dialog.querySelector('#cloud-consent').checked) {
          dialog.querySelector('#ai-status').textContent='Xem lại và xác nhận nội dung gửi đi trước khi phân tích.';
          dialog.querySelector('#cloud-consent').focus();
          break;
        }
        readMapping();
        const requestState=importState;
        const status=dialog.querySelector('#ai-status');
        status.textContent='Đang phân tích bằng ' + requestState.preview.cloud_provider + '…';
        button.disabled=true;
        try {
          const ai=await api('import/analyze','POST',{...requestState.upload,confirm_cloud:true,
            cloud_provider:requestState.preview.cloud_provider,
            confirm_groq_fallback:requestState.preview.has_groq_backup,
            cloud_excerpt:dialog.querySelector('#cloud-excerpt')?.value});
          if(importState===requestState && status.isConnected && dialog.open) {requestState.ai=ai; importPreview();}
        } catch(e) {
          status.textContent=e.message;
        } finally {button.disabled=false;}
        break;
      }
      case 'import-map':
        readMapping();
        importState.mapping={...importState.mapping,...importState.ai.mapping};
        importPreview();
        break;
      case 'import-formula':
        state.importExpression=importState.formulas[Number(id)].expression;
        dialog.close();
        if(page()==='formula') render(); else location.hash='formula';
        toast('Đã mở công thức nháp. Chạy thử trước khi lưu.');
        break;
      case 'select': state.active=Number(id); render(); break;
      case 'task-view': state.taskView=state.taskView==='board'?'list':'board'; render(); break;
      case 'run': runDialog(); break;
      case 'run-detail': runDetail(Number(run),Number(id)); break;
      case 'close-run':
        openDialog('Chốt bảng lương','<p>Phiên bản công thức và dữ liệu đã rà soát sẽ được lưu cùng kỳ lương.</p>','Chốt kỳ',async()=>{
          await api(`runs/${id}/close`,'POST'); await finish('Đã chốt bảng lương.');
        }); break;
      case 'formula-test': formulaTest(); break;
      case 'variable': {
        const input=app.querySelector('[name=expression]');
        input.setRangeText(value,input.selectionStart,input.selectionEnd,'end'); input.focus(); break;
      }
      case 'export': exportCsv(); break;
    }
  } catch (e) { toast(e.message); }
});

document.addEventListener('submit', event=>{
  const form=event.target;
  if (form.id==='login-form') {
    event.preventDefault();
    holdForm(form,async()=>{
      state.user=await api('login','POST',Object.fromEntries(new FormData(form)));
      await refresh();
      if (!location.hash) history.replaceState(null,'','#home');
      await loadPage();
    });
  } else if(form.id==='formula-form') {
    event.preventDefault();
    holdForm(form,async()=>{await api('formulas','POST',Object.fromEntries(new FormData(form)));state.importExpression=null;await finish('Đã lưu phiên bản công thức.');});
  }
});

const filterChanged = event => {
  const module=event.target.closest('[data-filter]')?.dataset.filter;
  if(!module) return;
  const f=state.filters[module] ||= {};
  f[event.target.name]=event.target.value;
  document.querySelector('#list-content').innerHTML=listSection(module);
};
document.addEventListener('input',event=>{if (event.target.type==='search') filterChanged(event);});
document.addEventListener('change',event=>{
  if(event.target.id==='run-choice'){state.run=Number(event.target.value);render();}
  else if(event.target.tagName==='SELECT' || event.target.type==='month') filterChanged(event);
});
window.addEventListener('hashchange',()=>loadPage().catch(error=>toast(error.message)));

try {
  state.demo=(await api('health')).demo;
  state.user=await api('session');
  await refresh();
  await loadPage();
} catch(error) {
  renderLogin(error.status===401?'':error.message);
}
