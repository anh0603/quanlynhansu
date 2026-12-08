const express = require('express');
const multer = require('multer');
const Papa = require('papaparse');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const seed = require('./seed');

const demoMode = process.env.HR_DEMO_READ_ONLY === '1';
const folder = path.resolve(process.env.HR_DATA_DIR || path.join(__dirname, '../.local-data'));
const uploads = path.join(folder, 'uploads');
const database = path.join(folder, 'records.json');
if (!demoMode) fs.mkdirSync(uploads, { recursive: true });
let state = !demoMode && fs.existsSync(database)
  ? JSON.parse(fs.readFileSync(database, 'utf8'))
  : { records: seed, nextIds: {} };

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

function rows(name) {
  return state.records[name] || [];
}

function commit(name, records, nextId = state.nextIds[name]) {
  const updated = {
    records: { ...state.records, [name]: records },
    nextIds: { ...state.nextIds, [name]: nextId },
  };
  const tempFile = database + '.tmp';
  fs.writeFileSync(tempFile, JSON.stringify(updated, null, 2));
  fs.renameSync(tempFile, database);
  state = updated;
}

function byId(name, id) {
  return rows(name).find((row) => String(row.id) === String(id));
}

function getById(name, id) {
  return byId(name, id) || fail('Không tìm thấy bản ghi', 404);
}

const numericStatus = new Set(['positions', 'roles', 'allowances', 'qualifications']);
const required = {
  department: ['departmentName'], positions: ['positionName', 'departmentId'],
  employees: ['employeeCode', 'employeeName'], contracts: ['contractCode', 'employeeCode'],
  'reward-disciplines': ['rdCode', 'employeeCode'], qualifications: ['qualificationName', 'employeeId'],
  allowances: ['allowanceCategory', 'positionId'], overtime: ['employeeId', 'hours', 'multiplier'],
  timeOff: ['employeeId', 'dateStart', 'dateEnd'], salaryAdvances: ['employeeId', 'money'],
  timesheets: ['employee_name'],
};
const unique = { department: 'departmentName', employees: 'employeeCode', contracts: 'contractCode', 'reward-disciplines': 'rdCode' };
const links = {
  positions: { departmentId: 'department' },
  employees: { departmentId: 'department', positionId: 'positions', roleId: 'roles' },
  allowances: { positionId: 'positions' },
  qualifications: { employeeId: 'employees' },
  overtime: { employeeId: 'employees' },
  timeOff: { employeeId: 'employees' },
  salaryAdvances: { employeeId: 'employees' },
};
const isActive = (status) => [1, '1', true, 'true'].includes(status);
const normalize = (value) => String(value ?? '').trim().toLocaleLowerCase('vi');
const today = () => new Date().toISOString().slice(0, 10);

function describe(name, row) {
  const result = { ...row };
  for (const [field, table] of Object.entries(links[name] || {})) {
    const label = field.replace(/Id$/, 'Name');
    const reference = byId(table, row[field]);
    if (reference) result[label] = reference[label];
  }
  if (name === 'employees') {
    result.qualificationName = rows('qualifications').find((item) => item.employeeId === row.id && item.status)?.qualificationName || '';
    result.contractName = rows('contracts').find((item) => item.employeeCode === row.employeeCode && item.status)?.contractCode || '';
  }
  return result;
}

function prepare(name, values, previous, id, records) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) fail('Dữ liệu không hợp lệ');
  const now = new Date().toISOString();
  const { password, createAt, createdAt, ...fields } = values;
  const row = { ...previous, ...fields, id };
  if (required[name]) {
    for (const key of required[name]) {
      if (!normalize(row[key])) fail(`Thiếu thông tin ${key}`);
    }
    const active = isActive(row.status ?? true);
    row.status = numericStatus.has(name) ? Number(active) : active;
  }
  if (name === 'timesheets') row.status = fields.status ?? previous?.status ?? 'Active';
  if (name === 'exam') row.status ??= false;
  const key = unique[name];
  if (key && records.some((item) => item.id !== id && normalize(item[key]) === normalize(row[key]))) {
    fail(`Giá trị ${key} đã tồn tại`, 409);
  }
  for (const [field, table] of Object.entries(links[name] || {})) {
    if (row[field]) row[field] = getById(table, row[field]).id;
  }
  if (row.employeeCode && ['contracts', 'reward-disciplines'].includes(name)
    && !rows('employees').some((item) => item.employeeCode === row.employeeCode)) {
    fail('Không tìm thấy mã nhân viên');
  }
  if (name === 'department') row.departmentId = id;
  if (name === 'overtime') {
    row.overTimeId = id;
    row.overtimeDate ||= today();
  }
  if (name === 'salaryAdvances') {
    row.salaryAdvanceId = id;
    row.salaryAdvanceDate ||= today();
  }
  if (name === 'timeOff') {
    row.timeOffId = id;
    row.dayNumber = (Date.parse(row.dateEnd) - Date.parse(row.dateStart)) / 86400000 + 1;
    if (!Number.isInteger(row.dayNumber) || row.dayNumber < 1) fail('Khoảng ngày nghỉ không hợp lệ');
  }
  if (name === 'timesheets') {
    const emp = rows('employees').find((item) => item.employeeName === row.employee_name);
    row.employee_id = emp?.id ?? row.employee_id ?? '';
    row.date ||= today();
  }
  if (name === 'exam') row.createdAt = previous?.createdAt ?? createdAt;
  if (required[name]) {
    row.createAt = previous?.createAt || now;
    row.updateAt = now;
    row.createdAt = row.createAt;
    row.updatedAt = now;
  }
  return row;
}

const attachments = {
  employees: ['employeeDTO', 'file', 'image'],
  qualifications: ['qualificationDTO', 'image', 'image'],
  contracts: ['contractDTO', 'contentContract', 'contentContract'],
  'reward-disciplines': ['decisionDTO', 'rdImages', 'rdImages'],
};
const extensions = new Map([
  ['image/jpeg', '.jpg'], ['image/png', '.png'], ['image/gif', '.gif'],
  ['image/webp', '.webp'], ['application/pdf', '.pdf'],
  ['application/msword', '.doc'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx'],
]);
const multipart = multer({ limits: { fileSize: 10 * 1024 * 1024, files: 2, fields: 20 } });

function save(req, name, id) {
  const previous = id === undefined ? undefined : getById(name, id);
  const records = rows(name);
  const nextId = state.nextIds[name] || Math.max(0, ...records.map((row) => row.id)) + 1;
  const [dto, fileField, property] = attachments[name] || [];
  const dtoFile = req.files?.find((file) => file.fieldname === dto);
  const file = req.files?.find((part) => part.fieldname === fileField);
  let values = req.body;
  if (dtoFile) {
    try { values = JSON.parse(dtoFile.buffer.toString('utf8')); }
    catch { fail('Thông tin biểu mẫu không hợp lệ'); }
  }
  if (property) {
    values = { ...values };
    delete values[property];
  }
  const row = prepare(name, values, previous, previous?.id ?? nextId, records);
  let savedFile;
  if (file) {
    const ext = extensions.get(file.mimetype);
    if (!ext || (property === 'image' && !file.mimetype.startsWith('image/'))) {
      fail('Định dạng tệp không được hỗ trợ');
    }
    const filename = randomUUID() + ext;
    savedFile = path.join(uploads, filename);
    fs.writeFileSync(savedFile, file.buffer);
    row[property] = '/uploads/' + filename;
  }
  try {
    if (previous) commit(name, records.map((item) => item.id === row.id ? row : item));
    else commit(name, [...records, row], nextId + 1);
  } catch (error) {
    if (savedFile) fs.rmSync(savedFile, { force: true });
    throw error;
  }
  return describe(name, row);
}

function filter(name, query) {
  const keyword = normalize(query.keyword || query.search);
  const status = query.status;
  return rows(name).map((row) => describe(name, row)).filter((row) => {
    const matchesText = !keyword || Object.values(row).some((value) => normalize(value).includes(keyword));
    const matchesStatus = !status || (required[name] && name !== 'timesheets'
      ? isActive(row.status) === isActive(status) : normalize(row.status ?? row.trang_thai) === normalize(status));
    const program = query.program || query.training_program_id;
    const matchesProgram = !program || String(row.training_program_id ?? row.id_ctdt) === String(program);
    return matchesText && matchesStatus && matchesProgram;
  });
}

function paginate(records, query, oneBased = false, defaultSize = 10) {
  const offset = Number(oneBased);
  const number = Math.max(0, Math.trunc(Number(query.pageNo ?? query.page) || offset) - offset);
  const size = Math.max(1, Math.min(10000, Math.trunc(Number(query.pageSize ?? query.size ?? query.limit) || defaultSize)));
  const totalPages = Math.max(1, Math.ceil(records.length / size));
  return { content: records.slice(number * size, (number + 1) * size), number, page: number + offset, totalPages, totalElements: records.length };
}

const csvFields = {
  employees: (r) => ({
    employeeCode: r['Mã nhân viên'], employeeName: r['Tên nhân viên'], email: r['Email'] || '',
  }),
  positions: (r) => ({
    positionName: r['Tên Chức Vụ'],
    departmentId: rows('department').find((item) => item.departmentName === r['Phòng Ban'])?.id,
  }),
  allowances: (r) => ({
    allowanceCategory: r['Loại phụ cấp'], allowanceSalary: Number(r['Lương phụ cấp']),
    positionId: rows('positions').find((item) => item.positionName === r['Tên chức vụ'])?.id,
  }),
  qualifications: (r) => ({
    qualificationName: r['Tên bằng cấp'], expiryDate: r['Thời hạn'],
    employeeId: rows('employees').find((item) => item.employeeCode === r['Mã nhân viên'] || item.employeeName === r['Tên nhân viên'])?.id,
  }),
};

function importCsv(req, name) {
  if (!req.file || path.extname(req.file.originalname).toLowerCase() !== '.csv') fail('Vui lòng chọn tệp CSV');
  const result = Papa.parse(req.file.buffer.toString('utf8'), { header: true, skipEmptyLines: 'greedy' });
  if (result.errors.length || !result.data.length) fail('Tệp CSV trống hoặc không đúng định dạng');
  const records = [...rows(name)];
  let nextId = state.nextIds[name] || Math.max(0, ...records.map((row) => row.id)) + 1;
  for (const row of result.data) {
    const fields = csvFields[name](row);
    if (!Object.values(fields).every((value) => value !== undefined && !Number.isNaN(value))) {
      fail('CSV có dữ liệu thiếu hoặc tham chiếu đến bản ghi chưa tồn tại');
    }
    fields.status = !['Inactive', 'Hết hạn', '0'].includes(row['Trạng thái']);
    records.push(prepare(name, fields, undefined, nextId++, records));
  }
  commit(name, records, nextId);
  return { imported: result.data.length };
}

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  if (demoMode && !['GET', 'HEAD'].includes(req.method)) {
    return res.status(403).json({ message: 'Bản demo sử dụng dữ liệu mẫu và chỉ hỗ trợ xem.' });
  }
  const origin = req.get('origin');
  if (origin && !['GET', 'HEAD'].includes(req.method) && origin !== `http://${req.get('host')}`) {
    return res.status(403).json({ message: 'Yêu cầu phải đến từ ứng dụng local' });
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});
app.use(express.json());
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
if (!demoMode) app.use('/uploads', express.static(uploads, { fallthrough: false }));
const hr = express.Router();
const wrap = (res, data, code = 200) => res.status(code).json({ code, data });

for (const name of ['employees', 'positions', 'allowances', 'qualifications', 'contracts', 'reward-disciplines', 'roles']) {
  const base = '/' + name;
  hr.get([base, base + '/search', base + '/all'], (req, res) => {
    const records = filter(name, req.query);
    if (req.path.endsWith('/all')) return wrap(res, records);
    const query = { ...req.query };
    if (query.pageNo && ['positions', 'allowances', 'qualifications', 'employees'].includes(name)) {
      query.pageNo = Math.max(0, Number(query.pageNo) - 1);
    }
    const page = paginate(records, query, false, name === 'employees' && req.path === base ? 10000 : 10);
    return wrap(res, { ...page, page: { number: page.number, totalPages: page.totalPages }, contracts: page.content });
  });
  if (name === 'roles') continue;
  hr.get(base + '/:id', (req, res) => wrap(res, describe(name, getById(name, req.params.id))));
  hr.post(base + '/create', multipart.any(), (req, res) => wrap(res, save(req, name), 201));
  hr.put([base + '/:id', base + '/update/:id'], multipart.any(), (req, res) => wrap(res, save(req, name, req.params.id)));
  hr.put(base + '/delete/:id', (req, res) => {
    const row = getById(name, req.params.id);
    const updated = { ...row, status: numericStatus.has(name) ? 0 : false, updateAt: new Date().toISOString() };
    commit(name, rows(name).map((item) => item.id === row.id ? updated : item));
    return wrap(res, describe(name, updated));
  });
  if (csvFields[name]) {
    hr.post(base + '/upload/excel', multipart.single('file'), (req, res) => wrap(res, importCsv(req, name), 201));
  }
}

const adminRoutes = {
  department: ['getAllDepartment', 'getDepartment', 'addDepartment', 'updateDepartment', 'deleteDepartment'],
  overtime: ['getAllOvertime', 'getOvertimeById', 'addOvertime', 'updateOvertime', 'deleteOvertime'],
  timeOff: ['getTimeOff', 'getTimeOff', 'addTimeOff', 'updateTimeOff', 'deleteTimeOff'],
  salaryAdvances: ['getAllSalaryAdvance', 'getSalaryAdvances', 'addSalaryAdvance', 'updateSalaryAdvance', 'deleteSalaryAdvance'],
};
for (const [name, [list, detail, add, edit, remove]] of Object.entries(adminRoutes)) {
  const base = '/' + name + '/';
  hr.get(base + list, (req, res) => wrap(res, filter(name, req.query)));
  hr.get(base + detail + '/:id', (req, res) => wrap(res, [getById(name, req.params.id)]));
  hr.post(base + add, (req, res) => wrap(res, save(req, name), 201));
  hr.post(base + edit + '/:id', (req, res) => wrap(res, save(req, name, req.params.id)));
  hr.delete(base + remove + '/:id', (req, res) => {
    const row = getById(name, req.params.id);
    if (Object.entries(links).some(([table, relations]) =>
      Object.entries(relations).some(([field, target]) =>
        target === name && rows(table).some((item) => item[field] === row.id)))) {
      fail('Bản ghi đang được sử dụng', 409);
    }
    commit(name, rows(name).filter((item) => item.id !== row.id));
    res.sendStatus(204);
  });
}
hr.get('/salaryAdvances/getAllSalaryAdvances', (req, res) => wrap(res, paginate(rows('salaryAdvances'), req.query)));
app.use('/hr', hr);

const paged = new Set(['subject', 'khoa_hoc', 'lich_hoc', 'students', 'tuitiofee']);
app.get('/api/class-students/:id', (req, res) => {
  res.json({ students: rows('students').filter((row) => String(row.classId) === req.params.id) });
});
app.get('/api/tuition-students', (req, res) => {
  res.json(rows('students').map(({ id, student_name }) => ({ id, name: student_name })));
});
app.get('/api/tuition-programs', (req, res) => {
  res.json(rows('trainin_program').map(({ id, programName }) => ({ id, name: programName })));
});
app.get('/api/payment-methods', (req, res) => {
  res.json([{ id: 'cash', name: 'Tiền mặt' }, { id: 'transfer', name: 'Chuyển khoản' }]);
});
for (const name of [...paged, 'class', 'classes', 'Bao_luu', 'trainin_program', 'exam', 'timesheets', 'list_debt', 'options']) {
  const base = '/api/' + name;
  app.get(base, (req, res) => {
    const records = filter(name, req.query);
    if (paged.has(name)) return res.json(paginate(records, req.query, true));
    if (req.query.page) return res.json(paginate(records, req.query, true).content);
    return res.json(records);
  });
  app.get(base + '/:id', (req, res) => res.json(getById(name, req.params.id)));
  app.post(base, (req, res) => res.status(201).json(save(req, name)));
  app.put(base + '/:id', (req, res) => res.json(save(req, name, req.params.id)));
  app.delete(base + '/:id', (req, res) => {
    const row = getById(name, req.params.id);
    commit(name, rows(name).filter((item) => item.id !== row.id));
    res.sendStatus(204);
  });
}

app.use((req, res) => res.status(404).json({ message: 'Không tìm thấy đường dẫn' }));
app.use((error, req, res, next) => {
  const status = error.status || (error instanceof multer.MulterError ? 400 : 500);
  if (status >= 500) console.error(error);
  res.status(status).json({ message: status >= 500 ? 'Không thể lưu hoặc đọc dữ liệu' : error.message });
});

if (require.main === module) {
  const port = Number(process.env.HR_API_PORT || 9002);
  app.listen(port, '127.0.0.1', () => console.log(`HR API listening on http://127.0.0.1:${port}`));
}

module.exports = app;
