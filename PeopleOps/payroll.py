"""Evaluate approved arithmetic expressions using decimal money."""
import ast
from decimal import Decimal, DecimalException, ROUND_HALF_UP


VARIABLES = {
    "luong_co_ban": "Lương cơ bản",
    "cong_thuc_te": "Ngày công thực tế",
    "cong_chuan": "Ngày công chuẩn",
    "phu_cap": "Phụ cấp",
    "tang_ca": "Tiền tăng ca",
    "tam_ung": "Tạm ứng",
}
DEFAULT = "luong_co_ban * cong_thuc_te / cong_chuan + phu_cap + tang_ca - tam_ung"
OPERATORS = {ast.Add: Decimal.__add__, ast.Sub: Decimal.__sub__,
             ast.Mult: Decimal.__mul__, ast.Div: Decimal.__truediv__}


def parse_expression(expression):
    if not isinstance(expression, str) or not 1 <= len(expression) <= 400:
        raise ValueError("Công thức phải có từ 1 đến 400 ký tự.")
    try:
        return ast.parse(expression.strip(), mode="eval")
    except (SyntaxError, RecursionError) as exc:
        raise ValueError("Cú pháp công thức không hợp lệ.") from exc


def used_variables(expression):
    return {node.id for node in ast.walk(parse_expression(expression)) if isinstance(node, ast.Name)}


def calculate(expression, values):
    tree = parse_expression(expression)

    def visit(node):
        if isinstance(node, ast.Name) and node.id in values:
            return Decimal(str(values[node.id]))
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            return Decimal(str(node.value))
        if isinstance(node, ast.BinOp) and type(node.op) in OPERATORS:
            return OPERATORS[type(node.op)](visit(node.left), visit(node.right))
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
            value = visit(node.operand)
            return -value if isinstance(node.op, ast.USub) else value
        raise ValueError("Chỉ dùng biến đã khai báo, số, dấu ngoặc và phép cộng, trừ, nhân, chia.")

    try:
        result = visit(tree.body)
        if not result.is_finite() or abs(result) > 10**15:
            raise ValueError("Kết quả vượt giới hạn cho phép.")
        return int(result.quantize(Decimal(1), rounding=ROUND_HALF_UP))
    except (DecimalException, KeyError, RecursionError) as exc:
        raise ValueError("Không tính được. Kiểm tra dữ liệu đầu vào và phép chia cho 0.") from exc
