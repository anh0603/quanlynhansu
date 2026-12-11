import base64
import os
import zipfile
from io import BytesIO
import tempfile
import unittest
from datetime import datetime
from unittest.mock import patch
from openpyxl import Workbook

TEST_DATA = tempfile.TemporaryDirectory()
os.environ.update(
    PEOPLEOPS_DATA=TEST_DATA.name, PEOPLEOPS_DEMO="1",
    PEOPLEOPS_ADMIN_EMAIL="admin@example.test", PEOPLEOPS_ADMIN_PASSWORD="Admin-Test-2026!",
)

from app import CONTRACT_TYPES, ZONE, app, init


class PeopleOpsFlows(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with app.app_context():
            init()

    def client_for(self, email, password):
        client = app.test_client()
        response = client.post("/api/login", json={"email": email, "password": password})
        self.assertEqual(response.status_code, 200, response.json)
        client.csrf = response.json["csrf"]
        return client

    def write(self, client, route, data, method="POST", status=200):
        result = client.open("/api/" + route, method=method, json=data, headers={"X-CSRF-Token": client.csrf})
        self.assertEqual(result.status_code, status, result.json)
        return result.json

    def test_end_to_end(self):
        self.assertEqual(app.test_client().get("/api/bootstrap").status_code, 401)
        manager = self.client_for("manager@example.test", "PeopleOps-Demo-2026!")
        current = datetime.now(ZONE).date().isoformat()
        data = manager.get("/api/bootstrap").json["records"]
        engineer = next(e for e in data["employees"] if "Minh An" in e["name"])
        other = next(e for e in data["employees"] if "Thu Hà" in e["name"])
        task = self.write(manager, "records/tasks", {"name": "Kiểm kê tài sản", "department": engineer["department"],
                          "end": current, "priority": "Cao", "status": "Chờ phân công"}, status=201)
        task_api = f"records/tasks/{task['id']}"
        self.write(manager, task_api, {"employee": other["id"], "status": "Đang thực hiện"}, method="PUT", status=400)
        self.write(manager, task_api, {"employee": engineer["id"], "status": "Đang thực hiện"}, method="PUT")

        contract = data["contracts"][0]["id"]
        attached = self.write(manager, f"contracts/{contract}/files", {"name": "mau.pdf", "content": "JVBERi0="}, status=201)
        download = manager.get(f"/api/contracts/{contract}/files/{attached['id']}")
        self.assertEqual(download.data, b"%PDF-")
        payment = data["debts"][0]
        self.write(manager, f"debts/{payment['id']}/payments", {"amount": payment["amount"] + 1}, status=400)
        self.write(manager, f"debts/{payment['id']}/payments", {"amount": 100000})

        config = manager.get("/api/payroll").json
        expression = next(formula["expression"] for formula in config["formulas"] if formula["version"] == 1)
        values = dict(luong_co_ban=18000000, cong_thuc_te=20, cong_chuan=22, phu_cap=500000, tang_ca=1000000, tam_ung=2000000)
        tested = self.write(manager, "formulas/test", {"expression": expression, "values": values})
        self.assertEqual(tested["result"], 15863636)
        self.write(manager, "formulas/test", {"expression": "abs(luong_co_ban)", "values": values}, status=400)
        formula = self.write(manager, "formulas", {"name": "Công thức kiểm thử", "expression": expression, "effective": current}, status=201)
        params = {"period": current[:7], "standard": 1, "formula": formula["id"]}
        draft = self.write(manager, "runs", params)
        self.assertTrue(any(item["warnings"] for item in draft["snapshot"]))
        self.write(manager, f"runs/{draft['id']}/close", {}, status=400)
        for module in ("attendance", "leave", "overtime"):
            for row in data[module]:
                if row["status"] == "Chờ duyệt":
                    self.write(manager, f"records/{module}/{row['id']}/approve", {"status": "Đã duyệt"})
        fresh = self.write(manager, "runs", params)
        self.assertTrue(all(not item["warnings"] for item in fresh["snapshot"]))
        self.write(manager, f"runs/{draft['id']}/close", {})
        self.write(manager, "runs", params, status=409)
        self.assertTrue(any(i["action"] == "Chốt bảng lương" for i in manager.get("/api/audit").json))

        admin = self.client_for("admin@example.test", "Admin-Test-2026!")
        account = {"email": "scoped@example.test", "password": "Scoped-Test-2026!", "name": "Manager phòng Kỹ thuật",
                   "department": engineer["department"], "role": "manager"}
        user = self.write(admin, "users", account)
        scoped = self.client_for(account["email"], account["password"])
        visible = scoped.get("/api/bootstrap").json
        self.assertEqual([engineer["id"]], [i["id"] for i in visible["records"]["employees"]])
        self.assertNotIn("salary", visible["records"]["employees"][0])
        self.assertEqual(scoped.get("/api/payroll").status_code, 403)
        self.write(scoped, "records/tasks", {"name": "Ngoài phạm vi", "department": other["department"],
                   "end": current, "priority": "Cao", "status": "Chờ phân công"}, status=403)
        self.write(admin, f"users/{user['id']}", dict(account, password="Updated-Test-2026!"), method="PUT")
        self.assertEqual(scoped.get("/api/session").status_code, 401)

    def test_spreadsheet_import_and_rollback(self):
        client = self.client_for("manager@example.test", "PeopleOps-Demo-2026!")
        def payload(raw):
            return {"module": "employees", "name": "lark-export.csv", "content": base64.b64encode(raw.encode()).decode()}
        headers = "Họ và tên;Phòng ban;Email;Ngày bắt đầu;Lương cơ bản\n"
        upload = payload(headers + "Vũ Bình An;Kỹ thuật;binhan@example.test;09/12/2026;18.000.000\n")
        preview = self.write(client, "import/preview", upload)
        self.assertEqual(preview["mapping"]["salary"], 4)
        self.assertEqual(preview["count"], 1)
        self.write(client, "import/commit", {**upload, "mapping": preview["mapping"]}, status=201)
        self.write(client, "import/commit", {**upload, "mapping": preview["mapping"]}, status=422)
        bad = payload(headers + "Người hợp lệ;Kỹ thuật;valid@example.test;09/12/2026;18000000\n"
                                "Người lỗi;Không tồn tại;bad@example.test;09/12/2026;18000000\n")
        rejected = self.write(client, "import/commit", {**bad, "mapping": preview["mapping"]}, status=422)
        self.assertEqual(rejected["rows"][0]["row"], 3)
        employees = client.get("/api/bootstrap").json["records"]["employees"]
        self.assertEqual(next(row["salary"] for row in employees if row["email"] == "binhan@example.test"), 18000000)
        self.assertFalse(any(row.get("email") == "valid@example.test" for row in employees))

    def test_formula_evidence_from_excel(self):
        client = self.client_for("manager@example.test", "PeopleOps-Demo-2026!")
        wb = Workbook()
        wb.active.title = "Bảng lương"
        wb.active.append(["Lương cơ bản", "Ngày công thực tế", "Ngày công chuẩn", "Phụ cấp", "Tiền tăng ca", "Tạm ứng", "Thực nhận"])
        wb.active.append([18000000, 20, 22, 500000, 1000000, 2000000, "=ROUND(A2*B2/C2+D2+E2-F2,0)"])
        wb.create_sheet("Ghi chú")
        source = BytesIO()
        wb.save(source)
        fixture = BytesIO()
        with zipfile.ZipFile(source) as source_zip, zipfile.ZipFile(fixture, "w") as dest:
            for path in source_zip.namelist():
                data = source_zip.read(path)
                if path == "xl/worksheets/sheet1.xml":
                    data = data.replace(b"<v /></c></row>", b"<v>15863636</v></c></row>").replace(
                        b"<v></v></c></row>", b"<v>15863636</v></c></row>"
                    )
                dest.writestr(path, data)
        preview = self.write(client, "import/preview", {"module":"payroll", "name":"Lark.xlsx",
                             "content":base64.b64encode(fixture.getvalue()).decode()})
        self.assertEqual(preview["tabs"], ["Bảng lương", "Ghi chú"])
        self.assertEqual(preview["formulas"][0]["matched"], 1)
        self.assertIn("luong_co_ban*cong_thuc_te", preview["formulas"][0]["expression"])

    def test_contract_groups_and_counterparties(self):
        client = self.client_for("manager@example.test", "PeopleOps-Demo-2026!")
        records = client.get("/api/bootstrap").json["records"]
        legacy = records["contracts"][0]
        self.assertEqual(legacy["contract_type"], "Nhân sự")
        person = next(e for e in records["employees"] if e["id"] == legacy["employee"])
        draft = {"name": "Hợp đồng kiểm thử", "start": "2026-12-01", "status": "Bản nháp"}
        self.write(client, "records/contracts", draft, status=400)
        staff = self.write(client, "records/contracts", dict(draft, employee=person["id"]), status=201)
        self.assertEqual(staff["department"], person["department"])
        for kind in CONTRACT_TYPES[1:]:
            external = dict(draft, contract_type=kind, counterparty="Đối tác kiểm thử", amount=2_500_000)
            self.write(client, "records/contracts", external, status=400)
            created = self.write(client, "records/contracts", dict(external, department=person["department"]), status=201)
            self.assertEqual(created["contract_type"], kind)
            self.assertEqual(created["amount"], 2_500_000)
            self.assertNotIn("employee", created)

        csv = "Tên hợp đồng;Loại hợp đồng;Tên đối tác;Phòng ban;Ngày bắt đầu\nThuê địa điểm;Chủ nhà;Đối tác CSV;Kỹ thuật;01/12/2026\n"
        upload = {"module": "contracts", "name": "lark.csv", "content": base64.b64encode(csv.encode()).decode()}
        preview = self.write(client, "import/preview", upload)
        self.assertEqual(preview["mapping"]["contract_type"], 1)
        self.write(client, "import/commit", {**upload, "mapping": preview["mapping"]}, status=201)
        self.write(client, "import/commit", {**upload, "mapping": preview["mapping"]}, status=422)

    def test_payroll_uses_position_rate_and_freezes_formula(self):
        client = self.client_for("manager@example.test", "PeopleOps-Demo-2026!")
        records = client.get("/api/bootstrap").json["records"]
        engineer = next(e for e in records["employees"] if e.get("position"))
        other = next(e for e in records["employees"] if not e.get("position"))
        period = "2099-01"

        def formula(expression, day, position=None):
            return self.write(client, "formulas", {"name": "Công thức kiểm thử", "expression": expression,
                              "effective": day, "position": position}, status=201)

        general = formula("luong_co_ban", "2099-01-01")
        specific = formula("luong_co_ban * 2", "2099-01-10", engineer["position"])
        formula("luong_co_ban * 3", "2099-02-01", engineer["position"])
        params = {"period": period, "standard": 22, "auto_position": True}
        self.write(client, "runs", {"period": period, "standard": 22, "formula": specific["id"]}, status=400)
        run = self.write(client, "runs", params)
        rows = {item["employee"]: item for item in run["snapshot"]}
        self.assertEqual(rows[engineer["id"]]["formula"]["id"], specific["id"])
        self.assertEqual(rows[engineer["id"]]["result"], engineer["salary"] * 2)
        self.assertEqual(rows[other["id"]]["formula"]["id"], general["id"])
        self.assertFalse(any(item["warnings"] for item in rows.values()))
        replacement = formula("luong_co_ban + 100", "2099-01-15", engineer["position"])
        self.write(client, f"runs/{run['id']}/close", {}, status=409)
        refreshed = self.write(client, "runs", params)
        self.assertEqual(next(row for row in refreshed["snapshot"] if row["employee"] == engineer["id"])
                         ["formula"]["id"], replacement["id"])
        self.write(client, f"runs/{run['id']}/close", {})
        view = client.get("/api/payroll").json
        self.assertEqual(next(row for row in view["runs"] if row["id"] == run["id"])["snapshot"], refreshed["snapshot"])

    def test_custom_pay_variables_with_commission_and_excel_percent(self):
        client = self.client_for("manager@example.test", "PeopleOps-Demo-2026!")
        records = client.get("/api/bootstrap").json["records"]
        engineer = next(e for e in records["employees"] if e.get("position"))
        self.assertEqual(records["pay_inputs"], [])
        custom = {"code": "thuong_du_an", "label": "Thưởng dự án", "unit": "money"}
        self.write(client, "payroll/variables", custom, status=201)
        self.write(client, "payroll/variables", custom, status=409)
        self.write(client, "payroll/variables", {**custom, "code": "luong_co_ban"}, status=409)
        expr = "luong_co_ban + doanh_so * ty_le_hoa_hong / 100 + thuong_du_an"
        self.write(client, "formulas/test", {"expression": expr, "values": {"luong_co_ban": engineer["salary"],
                   "doanh_so": 40_000_000, "ty_le_hoa_hong": 5, "thuong_du_an": 1_000_000}})
        self.write(client, "formulas", {"name": "Tính lương kinh doanh", "expression": expr,
                   "effective": "2099-03-01", "position": engineer["position"]}, status=201)
        run = {"period": "2099-03", "standard": 22, "auto_position": True}

        def engineer_row():
            result = self.write(client, "runs", run)
            return result["id"], next(row for row in result["snapshot"] if row["employee"] == engineer["id"])

        run_id, missing = engineer_row()
        self.assertIsNone(missing["result"])
        self.assertTrue(any("Tỷ lệ hoa hồng" in issue for issue in missing["warnings"]))
        self.write(client, f"runs/{run_id}/close", {}, status=400)

        def add_pay(code, amount):
            return {"employee": engineer["id"], "period": run["period"], "pay_variable": code, "input_value": amount}

        self.write(client, "records/pay_inputs", add_pay("doanh_so", 40_000_000), status=201)
        self.write(client, "records/pay_inputs", add_pay("doanh_so", 40_000_001), status=400)
        self.write(client, "records/pay_inputs", add_pay("thuong_du_an", 1_000_000), status=201)
        wb = Workbook()
        wb.active.append(["Nhân viên", "Kỳ", "Mã biến lương", "Giá trị"])
        wb.active.append([engineer["name"], run["period"], "ty_le_hoa_hong", 0.05])
        wb.active["D2"].number_format = "0%"
        source = BytesIO()
        wb.save(source)
        payload = {"module": "pay_inputs", "name": "ty-le.xlsx", "content": base64.b64encode(source.getvalue()).decode()}
        preview = self.write(client, "import/preview", payload)
        self.assertEqual(preview["rows"][0]["values"][3], "5.00%")
        self.write(client, "import/commit", {**payload, "mapping": preview["mapping"]}, status=201)
        _, ready = engineer_row()
        self.assertEqual(ready["values"]["ty_le_hoa_hong"], 5)
        self.assertEqual(ready["result"], engineer["salary"] + 3_000_000)
        self.assertFalse(ready["warnings"])

        self.write(client, "formulas", {"name": "Lương chung kiểm thử", "expression": "luong_co_ban",
                   "effective": "2099-03-01"}, status=201)
        run_id, _ = engineer_row()
        self.write(client, f"runs/{run_id}/close", {})
        self.write(client, "records/pay_inputs", add_pay("hoa_hong", 200_000), status=409)

    def test_cloud_analysis_requires_consent_and_only_sends_preview(self):
        client = self.client_for("manager@example.test", "PeopleOps-Demo-2026!")
        source = "Họ và tên,Lương cơ bản\nTên nhân viên kiểm thử,98765432\n"
        upload = {"module": "payroll", "name": "lark.csv", "content": base64.b64encode(source.encode()).decode()}
        example = {"headers": ["Họ và tên", "Lương cơ bản"], "row_count": 1, "formula_examples": []}
        preview = self.write(client, "import/preview", upload)
        self.assertEqual(preview["cloud_preview"], example)
        payload = {**upload, "confirm_cloud": True}
        mock_key = "gsk_peopleops_mock_cloud_testing"
        with patch.dict(app.config, {"GROQ_API_KEY": "", "GEMINI_API_KEY": ""}), patch.dict(os.environ, {"GROQ_API_KEY": ""}), \
                patch("app.importer.cloud_ai", return_value={"kind": "Bảng lương"}) as groq:
            self.write(client, "import/analyze", upload, status=400)
            self.write(client, "import/analyze", payload, status=503)
            groq.assert_not_called()
            settings = self.write(client, "import/cloud", {"key": mock_key}, method="PUT")
            self.assertTrue(settings["configured"])
            self.assertNotIn(mock_key, str(settings))
            result = self.write(client, "import/analyze", payload)
            key, cloud_source, _ = groq.call_args.args
            self.assertEqual(key, mock_key)
            self.assertEqual(cloud_source, example)
            self.assertEqual(groq.call_args.kwargs["provider"], "Groq")
            self.assertEqual(result["kind"], "Bảng lương")
            self.assertFalse(self.write(client, "import/cloud", {"key": ""}, method="PUT")["configured"])

    def test_gemini_uses_the_edited_document_excerpt(self):
        client = self.client_for("manager@example.test", "PeopleOps-Demo-2026!")
        content = base64.b64encode(b"Internal reference and example training schedule.").decode()
        upload = {"module": "document", "name": "sample.txt", "content": content}
        edited = "Example training schedule."
        with patch.dict(app.config, {"GEMINI_API_KEY": "mock-gemini-key"}), \
                patch("app.importer.cloud_ai", return_value={"kind": "Lịch đào tạo"}) as ai:
            self.assertEqual(client.get("/api/import/cloud").json["provider"], "Gemini")
            preview = self.write(client, "import/preview", upload)
            self.assertEqual(preview["cloud_provider"], "Gemini")
            self.assertIn("Internal reference", preview["excerpt"])
            self.write(client, "import/analyze", {**upload, "confirm_cloud": True}, status=400)
            ai.assert_not_called()
            self.write(client, "import/analyze", {**upload, "confirm_cloud": True, "cloud_excerpt": edited})
            self.assertEqual(ai.call_args.args[1], edited)
            self.assertEqual(ai.call_args.kwargs["provider"], "Gemini")

    def test_groq_backup_requires_gemini_quota_error_and_consent(self):
        from document_import import CloudQuotaError

        client = self.client_for("manager@example.test", "PeopleOps-Demo-2026!")
        content = base64.b64encode(b"Internal draft.").decode()
        payload = {"module": "document", "name": "draft.txt", "content": content,
                   "confirm_cloud": True, "cloud_excerpt": "Public sample"}
        with patch.dict(app.config, {"GEMINI_API_KEY": "gemini-mock", "GROQ_API_KEY": "groq-mock"}), \
                patch("app.importer.cloud_ai") as ai:
            self.assertTrue(self.write(client, "import/preview", payload)["has_groq_backup"])
            ai.side_effect = CloudQuotaError("Gemini hết hạn mức.")
            self.write(client, "import/analyze", payload, status=400)
            ai.assert_called_once()

            approved = {**payload, "confirm_groq_fallback": True}
            ai.reset_mock()
            ai.side_effect = ValueError("Gemini lỗi xác thực.")
            self.write(client, "import/analyze", approved, status=400)
            ai.assert_called_once()

            ai.reset_mock()
            ai.side_effect = [CloudQuotaError("Gemini hết hạn mức."), {"summary": "Đã phân tích"}]
            result = self.write(client, "import/analyze", approved)
            self.assertEqual(result["provider"], "Groq")
            self.assertEqual([call.kwargs["provider"] for call in ai.call_args_list], ["Gemini", "Groq"])
            self.assertEqual([call.args[1] for call in ai.call_args_list], ["Public sample"] * 2)


if __name__ == "__main__":
    unittest.main()
