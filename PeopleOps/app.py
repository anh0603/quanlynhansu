import base64
import binascii
import hashlib
import hmac
import json
import keyword
import logging
import os
import re
import secrets
from threading import Lock
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from flask import Flask, abort, g, jsonify, request, send_file, session
from io import BytesIO
from werkzeug.exceptions import HTTPException
from werkzeug.security import check_password_hash, generate_password_hash

from payroll import DEFAULT, VARIABLES, calculate, used_variables
import document_import as importer
import storage

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get("PEOPLEOPS_DATA", ROOT / ".data"))
ON_VERCEL = os.getenv("VERCEL") == "1"
FILE_LIMIT = (3 if ON_VERCEL else 4) * 1_048_576
POSTGRES_DSN = os.getenv("PEOPLEOPS_DATABASE_URL") or os.getenv("DATABASE_URL")
if ON_VERCEL:
    if not POSTGRES_DSN or not os.getenv("PEOPLEOPS_SECRET"):
        raise RuntimeError("Cần cấu hình cơ sở dữ liệu và PEOPLEOPS_SECRET trên Vercel.")
else:
    DATA.mkdir(parents=True, exist_ok=True)
DEMO = os.environ.get("PEOPLEOPS_DEMO") == "1"
ZONE = timezone(timedelta(hours=7))


def configured_gemini_key():
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if key:
        return key
    source_file = DATA / "gemini-env-path"
    if not source_file.is_file():
        return ""
    try:
        source = Path(source_file.read_text(encoding="utf-8-sig").strip())
        for line in source.read_text(encoding="utf-8-sig").splitlines():
            name, _, value = line.partition("=")
            if name.strip() == "GEMINI_API_KEY":
                return value.strip().strip("'\"")
    except (OSError, ValueError):
        logging.warning("Không đọc được tệp cấu hình Gemini trên máy.")
        return ""
    logging.warning("Tệp cấu hình AI thiếu GEMINI_API_KEY.")
    return ""


def configured_groq_key():
    key = os.getenv("GROQ_API_KEY", "").strip()
    if key:
        return key
    try:
        key = (DATA / "groq.key").read_text(encoding="ascii").strip()
    except FileNotFoundError:
        return ""
    except (OSError, ValueError):
        logging.warning("Không đọc được khóa Groq trên máy.")
        return ""
    return key if re.fullmatch(r"gsk_[A-Za-z0-9_-]{16,180}", key) else ""


app = Flask(__name__)
secret_file = DATA / "session.key"
if "PEOPLEOPS_SECRET" not in os.environ and not secret_file.exists():
    try:
        with secret_file.open("x", encoding="ascii") as file:
            file.write(secrets.token_hex(48))
    except FileExistsError:
        pass
groq_key = configured_groq_key()
app.config.update(
    SECRET_KEY=os.environ.get("PEOPLEOPS_SECRET") or secret_file.read_text(encoding="ascii"),
    SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=ON_VERCEL or os.environ.get("PEOPLEOPS_HTTPS") == "1",
    PERMANENT_SESSION_LIFETIME=timedelta(hours=8), MAX_CONTENT_LENGTH=6_000_000,
    GROQ_API_KEY=groq_key,
    GROQ_KEY_MANAGED=bool(groq_key),
    GEMINI_API_KEY=configured_gemini_key(),
)

# Each field is shown by both the server validator and the record editor.
MODULES = {
    "departments": ("Phòng ban", "name description manager"),
    "positions": ("Chức vụ", "name department description"),
    "employees": ("Nhân viên", "name department position email salary allowance_days start status"),
    "contracts": ("Hợp đồng", "contract_type name employee counterparty department amount start end status note"),
    "attendance": ("Chấm công", "name employee day hours status note"),
    "leave": ("Nghỉ phép", "name employee start end days status note"),
    "overtime": ("Tăng ca", "name employee day hours amount status note"),
    "allowances": ("Phụ cấp", "name employee period amount note"),
    "advances": ("Tạm ứng", "name employee period amount status note"),
    "pay_inputs": ("Dữ liệu kỳ lương", "employee period pay_variable input_value note"),
    "certificates": ("Bằng cấp", "name employee end note"),
    "discipline": ("Khen thưởng & kỷ luật", "name employee day category note"),
    "training": ("Đào tạo", "name category start end department employee status note"),
    "debts": ("Công nợ", "name department category amount end note"),
    "tasks": ("Giao việc", "name department employee end priority status note"),
}
FIELDS = {
    "name": "Tên", "description": "Mô tả", "manager": "Người phụ trách", "department": "Phòng ban",
    "position": "Chức vụ", "employee": "Nhân viên", "email": "Email", "salary": "Lương cơ bản",
    "start": "Ngày bắt đầu", "end": "Hạn / ngày kết thúc", "status": "Trạng thái", "note": "Ghi chú",
    "day": "Ngày", "hours": "Số giờ", "amount": "Số tiền", "period": "Kỳ (YYYY-MM)",
    "category": "Loại", "priority": "Ưu tiên", "days": "Số ngày nghỉ", "allowance_days": "Số ngày phép năm",
    "contract_type": "Loại hợp đồng", "counterparty": "Tên đối tác",
    "pay_variable": "Biến lương", "input_value": "Giá trị",
}
PAY_UNITS = {"money": "VND", "number": "Số lượng", "percent": "%"}
DEFAULT_PAY_VARIABLES = (
    ("hoa_hong", "Hoa hồng", "money"),
    ("doanh_so", "Doanh số", "money"),
    ("ty_le_hoa_hong", "Tỷ lệ hoa hồng", "percent"),
)
CONTRACT_TYPES = ("Nhân sự", "Dịch vụ", "Khoán việc", "Cộng tác viên", "Chủ nhà")
CHOICES = {
    ("employees", "status"): ["Đang làm việc", "Thử việc", "Đã nghỉ"],
    ("contracts", "status"): ["Hiệu lực", "Hết hiệu lực", "Bản nháp"],
    ("contracts", "contract_type"): list(CONTRACT_TYPES),
    ("attendance", "status"): ["Chờ duyệt", "Đã duyệt", "Từ chối"],
    ("leave", "status"): ["Chờ duyệt", "Đã duyệt", "Từ chối"],
    ("overtime", "status"): ["Chờ duyệt", "Đã duyệt", "Từ chối"],
    ("advances", "status"): ["Chờ duyệt", "Đã duyệt", "Từ chối"],
    ("training", "status"): ["Dự kiến", "Đang diễn ra", "Hoàn thành", "Bảo lưu"],
    ("training", "category"): ["Chương trình", "Khóa học", "Môn học", "Lớp", "Học viên", "Lịch học", "Lịch thi", "Điểm danh", "Kết quả", "Bảo lưu"],
    ("tasks", "status"): ["Chờ phân công", "Đang thực hiện", "Hoàn thành"],
    ("tasks", "priority"): ["Bình thường", "Cao", "Khẩn cấp"],
    ("debts", "category"): ["Phải thu", "Phải trả"],
    ("discipline", "category"): ["Khen thưởng", "Kỷ luật"],
}
REQUIRED = {
    "departments": {"name"}, "positions": {"name", "department"},
    "employees": {"name", "department", "start", "status"}, "contracts": {"name", "start", "status"},
    "attendance": {"name", "employee", "day", "hours"}, "leave": {"name", "employee", "start", "end"},
    "overtime": {"name", "employee", "day", "hours", "amount"}, "allowances": {"name", "employee", "period", "amount"},
    "advances": {"name", "employee", "period", "amount"}, "certificates": {"name", "employee"},
    "pay_inputs": {"employee", "period", "pay_variable", "input_value"},
    "discipline": {"name", "employee", "day", "category"}, "training": {"name", "category", "department", "status"},
    "debts": {"name", "department", "category", "amount", "end"},
    "tasks": {"name", "department", "end", "priority", "status"},
}
APPROVAL = {"attendance", "leave", "overtime", "advances"}
PAY_DATA = {"allowances", "advances", "pay_inputs"}


def db():
    if "db" not in g:
        g.db = storage.connect(DATA / "people.sqlite3", POSTGRES_DSN)
    return g.db


def begin_write(connection):
    if POSTGRES_DSN:
        connection.execute("SELECT pg_advisory_xact_lock(83031410)")
    else:
        connection.execute("BEGIN IMMEDIATE")


@app.teardown_appcontext
def close_db(error=None):
    if connection := g.pop("db", None):
        connection.close()


def now():
    return datetime.now(ZONE).isoformat(timespec="seconds")


def put_record(module, values, record_id=None):
    department = values.get("department")
    with_reference = values.get("employee")
    if with_reference:
        employee = get_record("employees", with_reference)
        department = employee["department"]
    args = (module, department, json.dumps(values, ensure_ascii=False), now())
    if record_id is None:
        return db().execute("INSERT INTO records(module, department, data, updated) VALUES(?,?,?,?) RETURNING id", args).fetchone()[0]
    db().execute("UPDATE records SET module=?, department=?, data=?, updated=? WHERE id=?", (*args, record_id))
    return record_id


def row_data(row):
    data = json.loads(row["data"])
    if row["module"] == "contracts":
        data.setdefault("contract_type", CONTRACT_TYPES[0])
    return {**data, "id": row["id"], "department": row["department"], "updated": row["updated"]}


def get_record(module, record_id):
    item = db().execute("SELECT * FROM records WHERE module=? AND id=?", (module, record_id)).fetchone()
    if item is None:
        abort(404, "Không tìm thấy hồ sơ.")
    return row_data(item)


def init():
    c = db()
    schema = """
        CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
          hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('manager','hr','payroll','admin')),
          department INTEGER, payroll INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
        CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY, module TEXT NOT NULL, department INTEGER,
          data TEXT NOT NULL, updated TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS records_scope ON records(module,department);
        CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, "user" TEXT NOT NULL, action TEXT NOT NULL,
          module TEXT NOT NULL, record_id INTEGER NOT NULL, department INTEGER, before_data TEXT, after_data TEXT, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS formulas(id INTEGER PRIMARY KEY, name TEXT NOT NULL, expression TEXT NOT NULL,
          effective TEXT NOT NULL, version INTEGER NOT NULL UNIQUE, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS pay_variables(code TEXT PRIMARY KEY, label TEXT NOT NULL, unit TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, period TEXT NOT NULL UNIQUE, standard REAL NOT NULL,
          formula INTEGER NOT NULL REFERENCES formulas, state TEXT NOT NULL CHECK(state IN ('draft','closed')),
          snapshot TEXT NOT NULL, created TEXT NOT NULL, closed TEXT);
        CREATE TABLE IF NOT EXISTS debt_payments(id INTEGER PRIMARY KEY, debt INTEGER NOT NULL REFERENCES records,
          amount INTEGER NOT NULL CHECK(amount>0), note TEXT NOT NULL, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS attachments(id INTEGER PRIMARY KEY, record INTEGER NOT NULL REFERENCES records,
          name TEXT NOT NULL, content BLOB NOT NULL, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS login_limits(email TEXT PRIMARY KEY, attempts INTEGER NOT NULL, reset TEXT NOT NULL);
    """
    if POSTGRES_DSN:
        begin_write(c)
        schema = schema.replace("id INTEGER PRIMARY KEY", "id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY")
        schema = schema.replace("content BLOB", "content BYTEA").replace("amount INTEGER", "amount BIGINT")
    else:
        c.execute("PRAGMA journal_mode=WAL")
    c.executescript(schema)
    if not POSTGRES_DSN:
        begin_write(c)
    for table, column, definition in (
        ("formulas", "position", "INTEGER"),
        ("runs", "auto_position", "INTEGER NOT NULL DEFAULT 0"),
    ):
        if POSTGRES_DSN:
            c.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {column} {definition}")
        elif column not in {row["name"] for row in c.execute(f"PRAGMA table_info({table})")}:
            c.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")
    c.execute("INSERT INTO formulas(name,expression,effective,version,created) VALUES(?,?,?,?,?) ON CONFLICT(version) DO NOTHING",
              ("Lương thực nhận", DEFAULT, "2000-01-01", 1, now()))
    for code, label, unit in DEFAULT_PAY_VARIABLES:
        c.execute("INSERT INTO pay_variables(code,label,unit) VALUES(?,?,?) ON CONFLICT(code) DO NOTHING", (code, label, unit))
    email = os.getenv("PEOPLEOPS_ADMIN_EMAIL")
    password = os.getenv("PEOPLEOPS_ADMIN_PASSWORD")
    if email and password:
        if len(password) < 12:
            raise RuntimeError("Mật khẩu khởi tạo phải ít nhất 12 ký tự.")
        c.execute("INSERT INTO users(email,name,hash,role,payroll) VALUES(?,?,?,?,1) ON CONFLICT(email) DO NOTHING",
                  (email.strip().lower(), "Quản trị People Ops", generate_password_hash(password), "admin"))
    if DEMO:
        c.execute("INSERT INTO users(email,name,hash,role,payroll) VALUES(?,?,?,?,1) ON CONFLICT(email) DO NOTHING",
                  ("manager@example.test", "Minh Anh", generate_password_hash("PeopleOps-Demo-2026!"), "manager"))
        if not c.execute("SELECT 1 FROM records LIMIT 1").fetchone():
            seed()
    c.commit()


def seed():
    today = datetime.now(ZONE).date()
    period = today.isoformat()[:7]
    tech = put_record("departments", {"name": "Kỹ thuật"})
    hr = put_record("departments", {"name": "Nhân sự"})
    sales = put_record("departments", {"name": "Kinh doanh"})
    eng = put_record("positions", {"name": "Kỹ sư phần mềm", "department": tech})
    an = put_record("employees", {"name": "Nguyễn Minh An", "department": tech, "position": eng, "salary": 18000000, "start": "2024-03-12", "email": "an@example.test", "status": "Đang làm việc"})
    ha = put_record("employees", {"name": "Trần Thu Hà", "department": hr, "salary": 16000000, "start": "2024-06-07", "email": "ha@example.test", "status": "Đang làm việc"})
    chi = put_record("employees", {"name": "Phạm Lan Chi", "department": sales, "salary": 17000000, "start": "2026-11-01", "email": "chi@example.test", "status": "Thử việc"})
    put_record("contracts", {"name": "Hợp đồng xác định thời hạn", "employee": an, "start": "2024-03-12", "end": (today + timedelta(days=19)).isoformat(), "status": "Hiệu lực"})
    put_record("leave", {"name": "Nghỉ phép năm", "employee": an, "start": (today + timedelta(days=2)).isoformat(), "end": (today + timedelta(days=3)).isoformat(), "status": "Chờ duyệt", "note": "Việc gia đình. Đã bàn giao công việc cho nhóm Kỹ thuật."})
    for emp in [an, chi]:
        put_record("attendance", {"name": "Ngày công", "employee": emp, "day": today.isoformat(), "hours": 8, "status": "Đã duyệt"})
    put_record("attendance", {"name": "Bổ sung giờ ra", "employee": ha, "day": today.isoformat(), "hours": 8, "status": "Chờ duyệt"})
    put_record("overtime", {"name": "Tăng ca cuối kỳ", "employee": chi, "day": today.isoformat(), "hours": 4, "amount": 1000000, "status": "Chờ duyệt"})
    put_record("allowances", {"name": "Phụ cấp đi lại", "employee": an, "period": period, "amount": 500000})
    put_record("advances", {"name": "Tạm ứng đầu tháng", "employee": an, "period": period, "amount": 2000000, "status": "Đã duyệt"})
    put_record("tasks", {"name": "Kiểm kê thiết bị", "department": tech, "end": (today + timedelta(days=2)).isoformat(), "status": "Chờ phân công", "priority": "Cao", "note": "Đối chiếu số lượng thiết bị theo danh sách bàn giao."})
    put_record("tasks", {"name": "Rà soát ngày công", "department": hr, "employee": ha, "end": (today + timedelta(days=1)).isoformat(), "status": "Đang thực hiện", "priority": "Bình thường"})
    put_record("tasks", {"name": "Chuẩn bị lịch hội nhập", "department": sales, "employee": chi, "end": today.isoformat(), "status": "Hoàn thành", "priority": "Bình thường"})
    put_record("training", {"name": "Hội nhập nhân viên", "department": hr, "category": "Khóa học", "start": (today + timedelta(days=4)).isoformat(), "status": "Dự kiến"})
    put_record("debts", {"name": "Thiết bị văn phòng", "department": tech, "category": "Phải trả", "amount": 12500000, "end": (today + timedelta(days=4)).isoformat()})
    put_record("certificates", {"name": "Chứng chỉ quản lý dự án", "employee": an})
    put_record("discipline", {"name": "Hoàn thành kế hoạch quý", "employee": chi, "day": today.isoformat(), "category": "Khen thưởng"})


database_initialized = False
database_init_lock = Lock()


@app.before_request
def identify():
    global database_initialized
    if not request.path.startswith("/api/"):
        return
    if ON_VERCEL and not database_initialized:
        with database_init_lock:
            if not database_initialized:
                init()
                database_initialized = True
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        if not request.is_json:
            abort(415, "Yêu cầu dữ liệu JSON.")
        origin = f"https://{request.host}" if ON_VERCEL else request.host_url.rstrip("/")
        if request.headers.get("Origin") not in {None, origin}:
            abort(403, "Nguồn yêu cầu không hợp lệ.")
    if request.path in {"/api/login", "/api/health"}:
        return
    g.user = db().execute("SELECT * FROM users WHERE id=? AND active=1", (session.get("uid"),)).fetchone()
    if not g.user or (not DEMO and g.user["email"] == "manager@example.test") or not hmac.compare_digest(
        str(session.get("password_version", "")), password_version(g.user)
    ):
        abort(401, "Phiên đã hết hạn. Vui lòng đăng nhập.")
    if request.method not in {"GET", "HEAD", "OPTIONS"} and not hmac.compare_digest(
        session.get("csrf", "expected"), request.headers.get("X-CSRF-Token", "")
    ):
        abort(403, "Phiên bảo mật không hợp lệ.")


@app.after_request
def headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'"
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.errorhandler(HTTPException)
def error(e):
    return jsonify(error=e.description), e.code


@app.errorhandler(ValueError)
def invalid(e):
    return jsonify(error=str(e)), 400


def body():
    payload = request.get_json()
    if not isinstance(payload, dict):
        abort(400, "Dữ liệu không hợp lệ.")
    return payload


def can_pay():
    return bool(g.user["payroll"] or g.user["role"] in {"payroll", "admin"})


def scope(department):
    if g.user["department"] is not None and department not in {g.user["department"]}:
        abort(403, "Hồ sơ nằm ngoài phạm vi phòng ban.")


def require_pay():
    if not can_pay() or g.user["department"] is not None:
        abort(403, "Tài khoản chưa có quyền quản lý bảng lương toàn công ty.")


def member():
    return {k: g.user[k] for k in ("id", "email", "name", "role", "department")} | {
        "payroll": can_pay() and g.user["department"] is None, "csrf": session["csrf"]
    }


def password_version(user):
    return hmac.new(app.secret_key.encode(), user["hash"].encode(), hashlib.sha256).hexdigest()


@app.post("/api/login")
def login():
    data = body()
    email = str(data.get("email", "")).strip().lower()[:200]
    password = str(data.get("password", ""))[:256]
    c = db()
    begin_write(c)
    attempt = c.execute("SELECT attempts, reset FROM login_limits WHERE email=?", (email,)).fetchone()
    active_limit = attempt and attempt["reset"] > now()
    if active_limit and attempt["attempts"] >= 8:
        abort(429, "Quá nhiều lần thử. Vui lòng thử lại sau 15 phút.")
    user = c.execute("SELECT * FROM users WHERE email=? AND active=1", (email,)).fetchone()
    if not user or (not DEMO and email == "manager@example.test") or not check_password_hash(user["hash"], password):
        count = attempt["attempts"] + 1 if active_limit else 1
        expiry = attempt["reset"] if active_limit else (datetime.now(ZONE) + timedelta(minutes=15)).isoformat(timespec="seconds")
        c.execute("INSERT INTO login_limits VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET attempts=excluded.attempts, reset=excluded.reset",
                  (email, count, expiry))
        c.commit()
        abort(401, "Email hoặc mật khẩu chưa đúng.")
    c.execute("DELETE FROM login_limits WHERE email=?", (email,))
    c.commit()
    g.user = user
    session.clear()
    session.update(uid=user["id"], csrf=secrets.token_urlsafe(32), password_version=password_version(user))
    session.permanent = True
    return jsonify(member())


@app.get("/api/session")
def me():
    return jsonify(member())


@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify(ok=True)


@app.get("/api/health")
def health():
    return jsonify(status="ok", demo=DEMO)


def visible_records(module, internal=False):
    query = "SELECT * FROM records WHERE module=?"
    params = [module]
    if not internal and g.user["department"] is not None:
        if module == "departments":
            query += " AND id=?"
        else:
            query += " AND department=?"
        params.append(g.user["department"])
    return [row_data(row) for row in db().execute(query + " ORDER BY id DESC", params)]


def public_record(module, data):
    result = dict(data)
    if module == "employees" and not can_pay():
        result.pop("salary", None)
    if module == "debts":
        payments = db().execute("SELECT amount,note,created FROM debt_payments WHERE debt=? ORDER BY id DESC", (data["id"],))
        result["payments"] = [dict(p) for p in payments]
        result["balance"] = data.get("amount", 0) - sum(p["amount"] for p in result["payments"])
    if module == "departments":
        result["department"] = None
    if module == "contracts":
        if result["contract_type"] == CONTRACT_TYPES[0]:
            result.pop("amount", None)
        result["attachments"] = [dict(item) for item in db().execute(
            "SELECT id,name,created FROM attachments WHERE record=? ORDER BY id DESC", (data["id"],)
        )]
    if module == "leave":
        result |= leave_balance(data)
    return result


def leave_days(row):
    return row.get("days", (parse_day(row["end"]) - parse_day(row["start"])).days + 1)


def leave_balance(row):
    employee = get_record("employees", row["employee"])
    start = parse_day(row["start"])
    limit = employee.get("allowance_days", 12)
    used = sum(leave_days(i) for i in visible_records("leave", internal=True)
               if i["id"] != row.get("id") and i["employee"] == row["employee"]
               and i["start"][:4] == str(start.year) and i.get("status") == "Đã duyệt")
    return {"days": leave_days(row), "balance": limit - used, "after_balance": limit - used - leave_days(row)}


@app.get("/api/bootstrap")
def bootstrap():
    catalog = {key: {"label": label, "fields": keys.split(),
                     "required": sorted(REQUIRED[key]),
                     "writable": writable(key),
                     "choices": {field: options for (m, field), options in CHOICES.items() if m == key}}
               for key, (label, keys) in MODULES.items()
               if (key not in PAY_DATA or can_pay()) and (key != "pay_inputs" or g.user["department"] is None)}
    if not can_pay():
        catalog["employees"]["fields"].remove("salary")
    data = {module: [public_record(module, item) for item in visible_records(module)] for module in catalog}
    return jsonify(user=member(), catalog=catalog, labels=FIELDS, records=data,
                   pay_variables=pay_variables() if "pay_inputs" in catalog else {},
                   today=datetime.now(ZONE).date().isoformat(), file_limit=FILE_LIMIT)


def parse_day(value):
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(value)):
        raise ValueError("Ngày phải có định dạng YYYY-MM-DD.")
    return date.fromisoformat(value)


def validate_period(value):
    if not re.fullmatch(r"\d{4}-\d{2}", str(value)):
        raise ValueError("Kỳ phải có định dạng YYYY-MM.")
    parse_day(value + "-01")
    return value


def number(value, label, max_value, integer=False):
    try:
        n = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"{label} phải là số.") from None
    if not 0 <= n <= max_value or (integer and n != int(n)):
        raise ValueError(f"{label} vượt giới hạn hoặc sai định dạng.")
    return int(n) if integer else n


def audit(action, module, record_id, before=None, after=None, department=None):
    db().execute('INSERT INTO audit("user",action,module,record_id,department,before_data,after_data,created) VALUES(?,?,?,?,?,?,?,?)',
                 (g.user["name"], action, module, record_id, department,
                  json.dumps(before, ensure_ascii=False), json.dumps(after, ensure_ascii=False), now()))


def writable(module):
    role = g.user["role"]
    if role == "payroll":
        return module in PAY_DATA
    demo_manager = DEMO and g.user["email"] == "manager@example.test"
    if role == "manager" and not demo_manager:
        return module in {"tasks", "leave", "attendance", "overtime"}
    return True


def check_module(module, write=False):
    if module not in MODULES:
        abort(404, "Phân hệ không hợp lệ.")
    if module in PAY_DATA and not can_pay():
        abort(403, "Bạn chưa có quyền xem khoản lương.")
    if module == "pay_inputs":
        require_pay()
    if write and not writable(module):
        abort(403, "Vai trò hiện tại không được thay đổi hồ sơ này.")


@app.route("/api/records/<module>", methods=["POST"])
@app.route("/api/records/<module>/<int:record_id>", methods=["PUT"])
def save_record(module, record_id=None):
    check_module(module, write=True)
    c = db()
    begin_write(c)
    updated, exists = save_record_payload(module, body(), record_id)
    c.commit()
    return jsonify(updated), 200 if exists else 201


def save_record_payload(module, supplied, record_id=None):
    old = get_record(module, record_id) if record_id is not None else {}
    if old:
        scope(old["id"] if module == "departments" else old["department"])
    if module == "departments" and g.user["department"] is not None:
        abort(403, "Tài khoản phòng ban không được thay đổi cơ cấu tổ chức.")
    editable = MODULES[module][1].split()
    if module == "employees" and not can_pay() and "salary" in supplied:
        abort(403, "Bạn chưa có quyền sửa lương cơ bản.")
    values = {field: supplied.get(field, old.get(field)) for field in editable}
    if module in APPROVAL:
        values["status"] = old.get("status", "Chờ duyệt")
    required = REQUIRED[module].copy()
    if module == "contracts":
        kind = values["contract_type"]
        if isinstance(kind, str):
            kind = kind.strip()
        values["contract_type"] = CONTRACT_TYPES[0] if kind in (None, "") else kind
        if values["contract_type"] == CONTRACT_TYPES[0]:
            required.add("employee")
            for field in ("counterparty", "department", "amount"):
                values.pop(field)
        else:
            required.update({"counterparty", "department"})
            values.pop("employee")
    for field, v in tuple(values.items()):
        if isinstance(v, str):
            v = v.strip()
        if v in (None, ""):
            if field in required:
                raise ValueError(f"Thiếu thông tin {FIELDS[field]}.")
            values.pop(field)
            continue
        if field in {"department", "employee", "position", "manager"}:
            related = {"department": "departments", "employee": "employees", "position": "positions", "manager": "employees"}
            v = number(v, FIELDS[field], 10**9, integer=True)
            reference = get_record(related[field], v)
            scope(reference["id"] if field == "department" else reference["department"])
            if field in {"employee", "position"} and values.get("department"):
                if int(values["department"]) != reference.get("department"):
                    raise ValueError("Nhân viên hoặc chức vụ phải thuộc phòng ban đã chọn.")
        elif field in {"hours", "salary", "amount", "days", "allowance_days"}:
            maximum = {"hours": 24, "days": 366, "allowance_days": 366}.get(field, 10**12)
            v = number(v, FIELDS[field], maximum, field in {"salary", "amount"})
        elif field == "pay_variable":
            if not isinstance(v, str) or v not in pay_variables():
                raise ValueError("Chọn biến lương đã khai báo.")
        elif field == "input_value":
            unit = pay_variables()[values["pay_variable"]]["unit"]
            v = number(v, FIELDS[field], 100 if unit == "percent" else 10**12, unit == "money")
        elif field in {"day", "start", "end"}:
            parse_day(v)
        elif field == "period":
            validate_period(v)
        elif not isinstance(v, str) or len(v) > 1600:
            raise ValueError(f"{FIELDS[field]} sai định dạng hoặc quá dài.")
        if (options := CHOICES.get((module, field))) and v not in options:
            raise ValueError(f"{FIELDS[field]} không hợp lệ.")
        values[field] = v
    if values.get("end") and values.get("start") and values["end"] < values["start"]:
        raise ValueError("Ngày kết thúc phải từ ngày bắt đầu trở đi.")
    if module == "leave":
        start, end = parse_day(values["start"]), parse_day(values["end"])
        if start.year != end.year:
            raise ValueError("Tách đơn nghỉ qua năm thành các yêu cầu theo từng năm.")
        if not 0 < leave_days(values) <= (end - start).days + 1:
            raise ValueError("Số ngày nghỉ phải lớn hơn 0 và nằm trong khoảng ngày đã chọn.")
    if module == "attendance" and any(
        i["id"] != record_id and i["employee"] == values["employee"] and i["day"] == values["day"]
        for i in visible_records("attendance", internal=True)
    ):
        raise ValueError("Nhân viên đã có bản ghi chấm công ngày này.")
    if module == "tasks" and values["status"] != "Chờ phân công" and not values.get("employee"):
        raise ValueError("Chọn nhân viên thực hiện trước khi chuyển trạng thái.")
    if module == "pay_inputs":
        fields = ("employee", "period", "pay_variable")
        if db().execute("SELECT 1 FROM runs WHERE state='closed' AND period IN (?,?)",
                        (values["period"], old.get("period", values["period"]))).fetchone():
            abort(409, "Kỳ lương đã chốt. Dữ liệu kỳ này đã được khóa.")
        if any(i["id"] != record_id and all(i.get(field) == values[field] for field in fields)
               for i in visible_records("pay_inputs", internal=True)):
            raise ValueError("Biến này đã có giá trị cho nhân viên trong kỳ. Hãy sửa bản ghi hiện có.")
        values["name"] = pay_variables()[values["pay_variable"]]["label"]
    if module in APPROVAL and old and old["status"] == "Đã duyệt":
        if any(values.get(f) != old.get(f) for f in editable if f != "status"):
            values["status"] = "Chờ duyệt"
    if module == "debts" and old:
        paid = old.get("amount", 0) - public_record(module, old)["balance"]
        if values["amount"] < paid:
            raise ValueError("Tổng công nợ không thể thấp hơn số tiền đã thanh toán.")
    new_id = put_record(module, values, record_id)
    new = get_record(module, new_id)
    audit("Cập nhật" if old else "Tạo mới", module, new_id, old or None, new, new["department"])
    return public_record(module, new), bool(old)


IMPORT_MODULES = frozenset(MODULES)
IMPORT_REFS = {"department":"departments", "employee":"employees", "manager":"employees", "position":"positions"}
IMPORT_NUMBERS = {"hours", "salary", "amount", "days", "allowance_days"}


def import_settings(module):
    if not isinstance(module, str):
        raise ValueError("Chọn phân hệ hợp lệ.")
    if module == "payroll":
        require_pay()
        return {}
    if module == "document":
        # General summaries can include sensitive HR text, so keep access to the HR operators.
        if g.user["department"] is not None or not (can_pay() or g.user["role"] == "hr"):
            abort(403, "Bạn chưa có quyền phân tích tài liệu nội bộ.")
        return {}
    check_module(module, write=True)
    fields = MODULES[module][1].split()
    if not can_pay() and module == "employees":
        fields.remove("salary")
    if module in APPROVAL:
        fields.remove("status")
    return {field:FIELDS[field] for field in fields}


def original_cell(sheet, values, index):
    if not isinstance(index, int) or isinstance(index, bool) or not 0 <= index < len(sheet["headers"]):
        raise ValueError("Cột ánh xạ không hợp lệ.")
    return values[index]


def import_source(sheet):
    if sheet["type"] == "document":
        return sheet["text"][:2800]
    return {
        "headers": [caption[:160] for caption in sheet["headers"]],
        "row_count": len(sheet["rows"]),
        "formula_examples": [{"row": row["row"], "formula_columns": dict(list(row["formulas"].items())[:4])}
                             for row in sheet["rows"] if row["formulas"]][:4],
    }


def can_configure_cloud():
    local_host = request.host.split(":", 1)[0] in {"127.0.0.1", "localhost"}
    return (local_host and request.remote_addr in {"127.0.0.1", "::1"} and
            (g.user["role"] == "admin" or (DEMO and g.user["email"] == "manager@example.test")))


def cloud_provider():
    return "Gemini" if app.config["GEMINI_API_KEY"] else "Groq"


@app.route("/api/import/cloud", methods=["GET", "PUT"])
def cloud_status():
    provider = cloud_provider()
    managed = app.config["GROQ_KEY_MANAGED"]
    if request.method == "PUT":
        if not can_configure_cloud():
            abort(403, "Chỉ quản trị viên trên máy cục bộ được nhập khóa AI.")
        if managed:
            abort(409, "Khóa được cấu hình trên máy chủ.")
        key = body().get("key", "")
        if not isinstance(key, str) or (key and not re.fullmatch(r"gsk_[A-Za-z0-9_-]{16,180}", key)):
            raise ValueError("Khóa Groq chưa đúng định dạng.")
        app.config["GROQ_API_KEY"] = key
    return jsonify(provider=provider, model=importer.GEMINI_MODEL if provider == "Gemini" else importer.GROQ_MODEL,
                   configured=bool(app.config[f"{provider.upper()}_API_KEY"]),
                   groq_configured=bool(app.config["GROQ_API_KEY"]),
                   can_configure=can_configure_cloud() and not managed)


@app.post("/api/import/preview")
def import_preview():
    payload = body()
    module = payload.get("module", "")
    allowed = import_settings(module)
    sheet = importer.upload(payload, FILE_LIMIT)
    provider = cloud_provider()
    has_groq_backup = provider == "Gemini" and bool(app.config["GROQ_API_KEY"])
    if sheet["type"] == "document" and module not in {"document", "payroll"}:
        raise ValueError("Dùng Excel hoặc CSV để nhập hồ sơ. Tài liệu văn bản có thể đưa vào mục Phân tích tài liệu.")
    if sheet["type"] == "document":
        return jsonify(type="document", excerpt=sheet["text"][:2800], cloud_provider=provider,
                       has_groq_backup=has_groq_backup)
    formulas = importer.payroll_hints(sheet) if module == "payroll" else []
    preview = {k: sheet[k] for k in ("type", "sheet", "tabs", "header", "headers")}
    # JSON key sorting can compare mixed key types. Formula metadata only uses string columns on the wire.
    rows = [{**row, "formulas": {str(k): v for k,v in row["formulas"].items()}} for row in sheet["rows"][:8]]
    return jsonify(**preview, rows=rows, count=len(sheet["rows"]), fields=allowed,
                   required=sorted(REQUIRED.get(module, set()) & allowed.keys()),
                   mapping=importer.mapping(sheet["headers"], allowed, allowed), formulas=formulas,
                   cloud_preview=import_source(sheet), cloud_provider=provider, has_groq_backup=has_groq_backup)


@app.post("/api/import/analyze")
def analyze_file():
    payload = body()
    module = payload.get("module", "")
    allowed = import_settings(module)
    provider = cloud_provider()
    if payload.get("cloud_provider", provider) != provider:
        abort(409, "Nhà cung cấp AI đã đổi. Đọc lại phần xem trước trước khi gửi.")
    if payload.get("confirm_cloud") is not True:
        abort(400, f"Xác nhận phần dữ liệu sẽ gửi đến {provider} trước khi bắt đầu.")
    key = app.config[f"{provider.upper()}_API_KEY"]
    if not key:
        abort(503, f"Chưa cấu hình khóa API {provider}. Thêm khóa trong ứng dụng rồi thử lại.")
    sheet = importer.upload(payload, FILE_LIMIT)
    source = import_source(sheet)
    if provider == "Gemini" and sheet["type"] == "document":
        source = payload.get("cloud_excerpt")
        if not isinstance(source, str) or not source.strip() or len(source) > 2800:
            raise ValueError("Nhập phần văn bản đã rà soát, tối đa 2.800 ký tự.")
    try:
        ai = importer.cloud_ai(key, source, allowed, provider=provider)
    except importer.CloudQuotaError:
        backup = app.config["GROQ_API_KEY"]
        if provider != "Gemini" or not backup or payload.get("confirm_groq_fallback") is not True:
            raise
        try:
            provider = "Groq"
            ai = importer.cloud_ai(backup, source, allowed, provider=provider)
        except ValueError as error:
            raise ValueError(f"Gemini đã chạm hạn mức. {error}") from error
    suggestions, formulas = {}, []
    if sheet["type"] == "sheet":
        indices = set()
        proposed = ai.get("mapping")
        for field, column in proposed.items() if isinstance(proposed, dict) else []:
            if field in allowed and type(column) is int and 0 <= column < len(sheet["headers"]) and column not in indices:
                suggestions[field] = column
                indices.add(column)
        if module == "payroll":
            candidate = ai.get("expression")
            candidate = candidate.strip()[:400] if isinstance(candidate, str) else None
            formulas = importer.payroll_hints(sheet, candidate)
    # Keep text for review. Only an expression verified against sheet rows enters the payroll editor.
    warnings = ai.get("warnings")
    return jsonify(summary=str(ai.get("summary") or "")[:1300],
                   kind=str(ai.get("kind") or "")[:100],
                   warnings=[str(w)[:350] for w in warnings[:8]] if isinstance(warnings, list) else [],
                   mapping=suggestions, formulas=formulas, provider=provider)


def import_value(field, value, module):
    if value in ("", None):
        return None
    if field in IMPORT_REFS:
        kind = IMPORT_REFS[field]
        normalized = importer.normalized(value)
        options = visible_records(kind)
        wanted_id = re.fullmatch(r"(?:NV|PB|CV)?\s*0*(\d+)(?:\.0)?", str(value).strip(), re.I)
        if wanted_id:
            match = next((i for i in options if i["id"] == int(wanted_id[1])), None)
            if match:
                return match["id"]
        matches = [i for i in options if importer.normalized(i["name"]) == normalized]
        if len(matches) != 1:
            raise ValueError(f"Không xác định được {FIELDS[field]} «{value}». Dùng mã hoặc tên duy nhất trong phạm vi của bạn.")
        return matches[0]["id"]
    if field in IMPORT_NUMBERS:
        return importer.numeric(value, field in {"salary","amount"})
    if field == "pay_variable":
        variables = pay_variables()
        if str(value).strip() in variables:
            return str(value).strip()
        normalized = importer.normalized(value)
        matches = [code for code, variable in variables.items()
                   if normalized in {importer.normalized(code), importer.normalized(variable["label"])}]
        if len(matches) != 1:
            raise ValueError("Không xác định được biến lương. Hãy dùng mã biến.")
        return matches[0]
    if field in {"day", "start", "end"}:
        value = str(value)
        for pattern in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d"):
            try:
                return datetime.strptime(value, pattern).date().isoformat()
            except ValueError:
                pass
        raise ValueError(f"Ngày «{value}» sai định dạng. Dùng ngày Excel hoặc DD/MM/YYYY.")
    if field == "period":
        compact = str(value).strip()
        if match := re.fullmatch(r"(\d{1,2})/(\d{4})", compact):
            return f"{match[2]}-{int(match[1]):02d}"
        return compact[:7] if re.fullmatch(r"\d{4}-\d{2}-\d{2}", compact) else compact
    choices = CHOICES.get((module,field), [])
    if choices:
        return next((i for i in choices if importer.normalized(i) == importer.normalized(value)), str(value))
    return str(value)


@app.post("/api/import/commit")
def import_commit():
    payload = body()
    module = payload.get("module", "")
    if not isinstance(module, str) or module not in IMPORT_MODULES:
        raise ValueError("Chọn phân hệ để lưu hồ sơ.")
    allowed = import_settings(module)
    sheet = importer.upload(payload, FILE_LIMIT)
    fields = payload.get("mapping")
    if sheet["type"] != "sheet" or not isinstance(fields, dict) or not fields or not fields.keys() <= allowed.keys():
        raise ValueError("Chọn và ánh xạ ít nhất một cột hợp lệ.")
    if any(type(i) is not int or not 0 <= i < len(sheet["headers"]) for i in fields.values()):
        raise ValueError("Cột ánh xạ không hợp lệ.")
    if len(set(fields.values())) != len(fields):
        raise ValueError("Mỗi cột chỉ ánh xạ vào một trường.")
    defaults = {
        field: CHOICES[(module,field)][0] for field in ("status", "priority")
        if field in allowed and (module,field) in CHOICES
    }
    missing = REQUIRED[module] - fields.keys() - defaults.keys()
    if missing:
        raise ValueError("Chưa ánh xạ trường bắt buộc: " + ", ".join(FIELDS[k] for k in sorted(missing)))
    if not sheet["rows"]:
        raise ValueError("File không có dòng dữ liệu để nhập.")
    c = db()
    begin_write(c)
    created, errors = 0, []
    existing = visible_records(module)

    def signature(item):
        output = []
        kind = item.get("contract_type") or CONTRACT_TYPES[0]
        for key in sorted(fields):
            value = item.get(key)
            if module == "contracts":
                if key == "contract_type":
                    value = kind
                elif (kind == CONTRACT_TYPES[0] and key in {"counterparty", "department", "amount"}) or (
                    kind != CONTRACT_TYPES[0] and key == "employee"
                ):
                    value = None
            if key in IMPORT_NUMBERS and value not in ("", None):
                output.append(float(value))
            else:
                output.append(importer.normalized(value))
        return tuple(output)

    known = {signature(item) for item in existing}
    for row in sheet["rows"]:
        c.execute("SAVEPOINT import_row")
        try:
            data = defaults | {field:value for field, column in fields.items()
                               if (value := import_value(field, original_cell(sheet,row["values"],column),module)) is not None}
            if module == "pay_inputs" and "input_value" in data and "pay_variable" in data:
                unit = pay_variables()[data["pay_variable"]]["unit"]
                raw = data["input_value"]
                if raw.endswith("%") and unit != "percent":
                    raise ValueError("Chỉ dùng ký hiệu % cho biến phần trăm.")
                data["input_value"] = importer.numeric(raw.removesuffix("%"), unit == "money")
            if module == "tasks" and data.get("employee") and "status" not in fields:
                data["status"] = "Đang thực hiện"
            if module == "employees" and data.get("email") and any(
                str(item.get("email") or "").casefold() == data["email"].casefold()
                for item in visible_records(module, internal=True)
            ):
                raise ValueError("Email nhân viên đã tồn tại.")
            if signature(data) in known:
                raise ValueError("Dòng trùng dữ liệu đã có hoặc bị lặp trong file.")
            item, _ = save_record_payload(module, data)
            known.add(signature(item))
            c.execute("RELEASE import_row")
            created += 1
        except (ValueError, HTTPException) as exc:
            c.execute("ROLLBACK TO import_row")
            c.execute("RELEASE import_row")
            errors.append({"row":row["row"], "message":exc.description if isinstance(exc, HTTPException) else str(exc)})
            if len(errors) >= 15:
                break
    if errors:
        c.rollback()
        return jsonify(error="Chưa nhập dữ liệu. Sửa các dòng lỗi dưới đây, sau đó thử lại.", rows=errors), 422
    c.commit()
    return jsonify(created=created), 201


@app.post("/api/records/<module>/<int:record_id>/approve")
def approve(module, record_id):
    check_module(module, write=True)
    if module not in APPROVAL:
        abort(404, "Phân hệ không có phê duyệt.")
    c = db()
    begin_write(c)
    old = get_record(module, record_id)
    scope(old["department"])
    if old.get("status") != "Chờ duyệt":
        abort(409, "Yêu cầu đã được xử lý.")
    status = body().get("status")
    if status not in {"Đã duyệt", "Từ chối"}:
        raise ValueError("Quyết định không hợp lệ.")
    if module == "leave" and status == "Đã duyệt":
        if leave_balance(old)["after_balance"] < 0:
            abort(409, "Số ngày nghỉ vượt số dư phép năm.")
        if any(i["id"] != record_id and i["employee"] == old["employee"] and i.get("status") == "Đã duyệt"
               and i["start"] <= old["end"] and old["start"] <= i["end"] for i in visible_records("leave", internal=True)):
            abort(409, "Đã có đơn nghỉ được duyệt trong khoảng ngày này.")
    new = {k: old[k] for k in MODULES[module][1].split() if k in old} | {"status": status}
    put_record(module, new, record_id)
    audit(status, module, record_id, old, new, old["department"])
    c.commit()
    return jsonify(ok=True)


@app.post("/api/debts/<int:record_id>/payments")
def pay_debt(record_id):
    check_module("debts", write=True)
    c = db()
    begin_write(c)
    old = get_record("debts", record_id)
    scope(old["department"])
    payload = body()
    amount = number(payload.get("amount"), "Thanh toán", 10**12, integer=True)
    balance = public_record("debts", old)["balance"]
    if not 0 < amount <= balance:
        raise ValueError("Số tiền phải lớn hơn 0 và không vượt số dư.")
    note = str(payload.get("note", ""))[:500]
    c.execute("INSERT INTO debt_payments(debt,amount,note,created) VALUES(?,?,?,?)", (record_id, amount, note, now()))
    audit("Ghi nhận thanh toán", "debts", record_id, {"balance": balance},
          {"amount": amount, "balance": balance - amount}, old["department"])
    c.commit()
    return jsonify(ok=True)


@app.post("/api/contracts/<int:record_id>/files")
def attach_contract(record_id):
    check_module("contracts", write=True)
    c = db()
    begin_write(c)
    row = get_record("contracts", record_id)
    scope(row["department"])
    payload = body()
    name = str(payload.get("name", "")).strip()
    if not name or len(name) > 140 or re.search(r"[/\\\x00-\x1f]", name) or Path(name).suffix.lower() not in {".pdf", ".docx", ".jpg", ".jpeg", ".png"}:
        raise ValueError("Chọn tệp PDF, DOCX, JPG hoặc PNG.")
    try:
        content = base64.b64decode(payload.get("content") or "", validate=True)
    except (TypeError, ValueError, binascii.Error):
        raise ValueError("Nội dung tệp không hợp lệ.") from None
    if not 1 <= len(content) <= FILE_LIMIT:
        raise ValueError(f"Tệp phải có dung lượng tối đa {FILE_LIMIT // 1_048_576} MB.")
    if c.execute("SELECT COUNT(*) FROM attachments WHERE record=?", (record_id,)).fetchone()[0] >= 10:
        raise ValueError("Hợp đồng đã đạt giới hạn 10 tệp.")
    file_id = c.execute("INSERT INTO attachments(record,name,content,created) VALUES(?,?,?,?) RETURNING id",
                        (record_id, name, content, now())).fetchone()[0]
    audit("Thêm tệp đính kèm", "contracts", record_id, after={"file": name}, department=row["department"])
    c.commit()
    return jsonify(id=file_id), 201


@app.get("/api/contracts/<int:record_id>/files/<int:file_id>")
def contract_file(record_id, file_id):
    row = get_record("contracts", record_id)
    scope(row["department"])
    file = db().execute("SELECT name,content FROM attachments WHERE id=? AND record=?", (file_id, record_id)).fetchone()
    if not file:
        abort(404, "Không tìm thấy tệp.")
    return send_file(BytesIO(file["content"]), as_attachment=True, download_name=file["name"], mimetype="application/octet-stream")


@app.get("/api/users")
def users():
    if g.user["role"] != "admin":
        abort(403, "Chỉ quản trị viên quản lý tài khoản.")
    return jsonify([dict(row) for row in db().execute(
        "SELECT id,name,email,role,department,payroll,active FROM users ORDER BY name"
    )])


@app.route("/api/users", methods=["POST"])
@app.route("/api/users/<int:user_id>", methods=["PUT"])
def save_user(user_id=None):
    if g.user["role"] != "admin":
        abort(403, "Chỉ quản trị viên quản lý tài khoản.")
    values = body()
    email = str(values.get("email", "")).strip().lower()
    name = str(values.get("name", "")).strip()
    role = values.get("role")
    password = str(values.get("password", ""))
    department = values.get("department") or None
    active = str(values.get("active", "1")) == "1"
    payroll_access = str(values.get("payroll", "0")) == "1"
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email) or not 1 <= len(name) <= 100 or len(email) > 200:
        raise ValueError("Tên hoặc email không hợp lệ.")
    if role not in {"manager", "hr", "payroll", "admin"}:
        raise ValueError("Vai trò không hợp lệ.")
    if role == "manager" and department is None:
        raise ValueError("Phải chọn phòng ban của Manager.")
    if department:
        department = get_record("departments", department)["id"]
    if (user_id is None or password) and not 12 <= len(password) <= 128:
        raise ValueError("Mật khẩu phải có từ 12 đến 128 ký tự.")
    if user_id == g.user["id"] and (not active or role != "admin" or department):
        raise ValueError("Giữ quyền quản trị và trạng thái hoạt động của tài khoản đang đăng nhập.")
    c = db()
    begin_write(c)
    old = c.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone() if user_id else None
    if user_id and not old:
        abort(404, "Không tìm thấy tài khoản.")
    if DEMO and email == "manager@example.test":
        abort(403, "Tài khoản manager mẫu được dành riêng cho môi trường demo.")
    if c.execute("SELECT 1 FROM users WHERE email=? AND id<>?", (email, user_id or 0)).fetchone():
        abort(409, "Email đã được dùng.")
    hashed = generate_password_hash(password) if password else old["hash"]
    args = (email, name, hashed, role, department, int(payroll_access), int(active))
    if old:
        c.execute("UPDATE users SET email=?,name=?,hash=?,role=?,department=?,payroll=?,active=? WHERE id=?", (*args, user_id))
    else:
        user_id = c.execute("INSERT INTO users(email,name,hash,role,department,payroll,active) VALUES(?,?,?,?,?,?,?) RETURNING id", args).fetchone()[0]
    audit("Cập nhật tài khoản" if old else "Tạo tài khoản", "users", user_id,
          after={"email": email, "role": role, "department": department, "active": active})
    c.commit()
    return jsonify(id=user_id)


@app.get("/api/audit")
def audit_list():
    if g.user["department"] is None:
        rows = db().execute("SELECT * FROM audit ORDER BY id DESC LIMIT 200")
    else:
        rows = db().execute("SELECT * FROM audit WHERE department=? ORDER BY id DESC LIMIT 200", (g.user["department"],))
    results = []
    for row in rows:
        result = dict(row)
        if (not can_pay() and result["module"] in PAY_DATA | {"payroll", "formulas", "pay_variables"}) or (
            result["module"] == "users" and g.user["role"] != "admin"
        ):
            continue
        for key in ("before_data", "after_data"):
            result[key] = json.loads(result[key])
            if result["module"] == "employees" and not can_pay() and isinstance(result[key], dict):
                result[key].pop("salary", None)
        results.append(result)
    return jsonify(results)


@app.get("/api/payroll")
def payroll_home():
    require_pay()
    formulas = [dict(i) for i in db().execute("SELECT * FROM formulas ORDER BY version DESC")]
    runs = [dict(i) | {"snapshot": json.loads(i["snapshot"])} for i in db().execute("SELECT * FROM runs ORDER BY period DESC")]
    variables = VARIABLES | {key: v["label"] for key, v in pay_variables().items()}
    return jsonify(formulas=formulas, variables=variables, runs=runs)


def pay_variables():
    if "pay_variables" not in g:
        g.pay_variables = {row["code"]: {"label": row["label"], "unit": row["unit"]}
                           for row in db().execute("SELECT code,label,unit FROM pay_variables ORDER BY label,code")}
    return g.pay_variables


@app.post("/api/payroll/variables")
def new_pay_variable():
    require_pay()
    payload = body()
    code = str(payload.get("code", "")).strip()
    label = str(payload.get("label", "")).strip()
    unit = payload.get("unit")
    if not re.fullmatch(r"[a-z][a-z0-9_]{1,39}", code) or keyword.iskeyword(code):
        raise ValueError("Mã biến cần từ 2 đến 40 ký tự. Dùng chữ thường không dấu, số hoặc dấu gạch dưới.")
    if not 1 <= len(label) <= 100 or not isinstance(unit, str) or unit not in PAY_UNITS:
        raise ValueError("Nhập tên biến và chọn đơn vị hợp lệ.")
    c = db()
    begin_write(c)
    if code in VARIABLES or code in pay_variables():
        abort(409, "Mã biến đã được sử dụng.")
    c.execute("INSERT INTO pay_variables(code,label,unit) VALUES(?,?,?)", (code, label, unit))
    audit("Thêm biến lương", "pay_variables", 0, after={"code": code, "label": label, "unit": unit})
    c.commit()
    return jsonify(code=code, label=label, unit=unit), 201


@app.post("/api/formulas")
def new_formula():
    require_pay()
    payload = body()
    name = str(payload.get("name", "")).strip()
    if not 1 <= len(name) <= 110:
        raise ValueError("Tên công thức phải từ 1 đến 110 ký tự.")
    effective = parse_day(payload.get("effective")).isoformat()
    formula = payload.get("expression")
    calculate(formula, dict.fromkeys(VARIABLES | pay_variables(), 1))
    c = db()
    begin_write(c)
    position = payload.get("position")
    if position not in (None, ""):
        position = number(position, FIELDS["position"], 10**9, integer=True)
        get_record("positions", position)
    else:
        position = None
    version = c.execute("SELECT MAX(version)+1 FROM formulas").fetchone()[0]
    record_id = c.execute("INSERT INTO formulas(name,expression,effective,version,created,position) VALUES(?,?,?,?,?,?) RETURNING id",
                          (name, formula, effective, version, now(), position)).fetchone()[0]
    audit("Tạo phiên bản", "formulas", record_id, after={"name": name, "version": version, "expression": formula,
                                                        "effective": effective, "position": position})
    c.commit()
    return jsonify(id=record_id, version=version), 201


@app.post("/api/formulas/test")
def test_formula():
    require_pay()
    payload = body()
    inputs = payload.get("values")
    if not isinstance(inputs, dict):
        raise ValueError("Thiếu dữ liệu chạy thử.")
    expression = payload.get("expression")
    supplied = pay_variables()
    allowed = VARIABLES | {key: v["label"] for key, v in supplied.items()}
    used = used_variables(expression)
    if missing := sorted(used - allowed.keys()):
        raise ValueError("Biến lương chưa khai báo: " + ", ".join(missing))
    values = {key: number(inputs.get(key), allowed[key], 100 if supplied.get(key, {}).get("unit") == "percent" else 10**12)
              for key in sorted(used)}
    return jsonify(result=calculate(expression, values))


def position_formulas(period):
    latest = {}
    for formula in db().execute("SELECT * FROM formulas WHERE effective<=? ORDER BY effective DESC,version DESC", (period + "-31",)):
        latest.setdefault(formula["position"], formula)
    return latest


def snapshot(period, standard, default, by_position=None):
    attendance = visible_records("attendance", internal=True)
    allowances = visible_records("allowances", internal=True)
    advances = visible_records("advances", internal=True)
    overtime = visible_records("overtime", internal=True)
    positions = {p["id"]: p["name"] for p in visible_records("positions", internal=True)} if by_position is not None else {}
    variables = {}
    custom = pay_variables()
    input_values = {(row["employee"], row["pay_variable"]): row["input_value"]
                    for row in visible_records("pay_inputs", internal=True) if row["period"] == period}
    result = []
    for employee in visible_records("employees", internal=True):
        if employee.get("status") == "Đã nghỉ" or employee.get("start", "9999")[:7] > period:
            continue
        uid = employee["id"]
        position = employee.get("position")
        formula = by_position.get(position, default) if by_position is not None else default
        if formula["id"] not in variables:
            variables[formula["id"]] = used_variables(formula["expression"])
        required = variables[formula["id"]]
        extra_variables = required & custom.keys()
        used = required if by_position is not None or extra_variables else VARIABLES
        days = [i for i in attendance if i["employee"] == uid and i["day"].startswith(period)]
        extra = [i for i in overtime if i["employee"] == uid and i["day"].startswith(period)]
        cash = [i for i in advances if i["employee"] == uid and i.get("period") == period]
        days_ok = [i for i in days if i.get("status") == "Đã duyệt"]
        warnings = []
        pending_inputs = (("cong_thuc_te", days), ("tang_ca", extra), ("tam_ung", cash))
        if ("cong_thuc_te" in used and not days_ok) or any(
            variable in used and any(i.get("status") == "Chờ duyệt" for i in rows)
            for variable, rows in pending_inputs
        ):
            warnings.append("Chưa đủ dữ liệu công hoặc có khoản đang chờ duyệt.")
        if "luong_co_ban" in used and employee.get("salary") is None:
            warnings.append("Thiếu lương cơ bản.")
        approved_cash = [i for i in cash if i.get("status") == "Đã duyệt"]
        advance_keys = {(i["name"].strip().casefold(), i["amount"]) for i in approved_cash}
        if "tam_ung" in used and len(advance_keys) < len(approved_cash):
            warnings.append("Có khoản tạm ứng cùng tên và số tiền. Kiểm tra trùng lặp.")
        values = {
            "luong_co_ban": employee.get("salary", 0),
            "cong_thuc_te": sum(i.get("hours", 0) for i in days_ok) / 8,
            "cong_chuan": standard,
            "phu_cap": sum(i["amount"] for i in allowances if i["employee"] == uid and i["period"] == period),
            "tang_ca": sum(i["amount"] for i in extra if i.get("status") == "Đã duyệt"),
            "tam_ung": sum(i["amount"] for i in approved_cash),
        }
        for code in sorted(extra_variables):
            values[code] = input_values.get((uid, code))
        missing = [custom[code]["label"] for code in sorted(extra_variables) if values[code] is None]
        wage = None
        if missing:
            warnings.append("Thiếu dữ liệu kỳ lương: " + ", ".join(missing) + ".")
        else:
            try:
                wage = calculate(formula["expression"], values)
                if wage < 0:
                    warnings.append("Lương thực nhận đang âm.")
            except ValueError as exc:
                warnings.append(str(exc))
        row = {"employee": uid, "name": employee["name"], "values": values, "result": wage, "warnings": warnings}
        if by_position is not None:
            row["position_name"] = positions.get(position)
            row["formula"] = {key: formula[key] for key in ("id", "name", "version", "expression")}
        result.append(row)
    return result


@app.post("/api/runs")
def payroll_run():
    require_pay()
    payload = body()
    period = validate_period(payload.get("period"))
    standard = number(payload.get("standard"), "Ngày công chuẩn", 31)
    if standard <= 0:
        raise ValueError("Ngày công chuẩn phải lớn hơn 0.")
    c = db()
    begin_write(c)
    automatic = payload.get("auto_position") is True
    by_position = position_formulas(period) if automatic else None
    formula = (by_position.get(None) if automatic else
               c.execute("SELECT * FROM formulas WHERE id=? AND position IS NULL", (payload.get("formula"),)).fetchone())
    if not formula or formula["effective"][:7] > period:
        raise ValueError("Công thức chưa có hiệu lực trong kỳ lương.")
    existing = c.execute("SELECT id,state FROM runs WHERE period=?", (period,)).fetchone()
    if existing and existing["state"] == "closed":
        abort(409, "Kỳ lương đã chốt.")
    data = snapshot(period, standard, formula, by_position)
    if not data:
        raise ValueError("Kỳ không có nhân viên hợp lệ.")
    encoded = json.dumps(data, ensure_ascii=False)
    if existing:
        run_id = existing["id"]
        c.execute("UPDATE runs SET standard=?,formula=?,snapshot=?,auto_position=? WHERE id=?",
                  (standard, formula["id"], encoded, int(automatic), run_id))
    else:
        run_id = c.execute("INSERT INTO runs(period,standard,formula,state,snapshot,created,auto_position) "
                           "VALUES(?,?,?,'draft',?,?,?) RETURNING id",
                           (period, standard, formula["id"], encoded, now(), int(automatic))).fetchone()[0]
    audit("Chạy bảng lương", "payroll", run_id, after={"period": period, "formula": formula["version"], "auto_position": automatic})
    c.commit()
    return jsonify(id=run_id, snapshot=data)


@app.post("/api/runs/<int:run_id>/close")
def close_run(run_id):
    require_pay()
    c = db()
    begin_write(c)
    run = c.execute("SELECT * FROM runs WHERE id=?", (run_id,)).fetchone()
    if not run:
        abort(404, "Không tìm thấy kỳ lương.")
    if run["state"] != "draft":
        abort(409, "Kỳ đã được chốt.")
    old = json.loads(run["snapshot"])
    if not old or any(i["warnings"] for i in old):
        raise ValueError("Xử lý các cảnh báo trước khi chốt kỳ.")
    by_position = position_formulas(run["period"]) if run["auto_position"] else None
    formula = (by_position.get(None) if by_position is not None else
               c.execute("SELECT * FROM formulas WHERE id=?", (run["formula"],)).fetchone())
    if not formula or snapshot(run["period"], run["standard"], formula, by_position) != old:
        abort(409, "Dữ liệu đã thay đổi. Hãy chạy lại để rà soát trước khi chốt.")
    c.execute("UPDATE runs SET state='closed',closed=? WHERE id=?", (now(), run_id))
    audit("Chốt bảng lương", "payroll", run_id, after={"period": run["period"], "state": "closed"})
    c.commit()
    return jsonify(ok=True)


@app.get("/")
def index():
    return app.send_static_file("index.html")


if __name__ == "__main__":
    from waitress import serve
    with app.app_context():
        init()
    serve(app, host="127.0.0.1", port=int(os.getenv("PEOPLEOPS_PORT", "3010")))
