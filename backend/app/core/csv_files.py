"""Reading and writing CSV files the way spreadsheets expect them. No database code here."""
import csv
import io

# A cell starting with one of these is run as a formula by Excel and Google Sheets
_FORMULA_START = ("=", "+", "-", "@", "\t", "\r")


class CsvProblem(Exception):
    """The file as a whole cannot be read. The text is for the person who uploaded it."""


def _safe(value) -> str:
    """Someone could type a formula as their name or address. A leading quote makes the spreadsheet show it as text."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, (int, float)):
        return str(value)
    text = str(value)
    return f"'{text}" if text.startswith(_FORMULA_START) else text


def write(columns: list[str], rows) -> bytes:
    """rows: dictionaries. The byte-order mark at the start makes Excel read Urdu and accented names correctly."""
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(columns)
    for row in rows:
        writer.writerow([_safe(row.get(name)) for name in columns])
    return out.getvalue().encode("utf-8-sig")


def _clean(cell: str) -> str:
    cell = cell.strip()
    if cell.startswith("'") and cell[1:].startswith(_FORMULA_START):
        return cell[1:]  # undo what _safe added, so an exported file can be imported again
    return cell


def read(text: str, aliases: dict[str, str], max_rows: int) -> tuple[list[str], list[tuple[int, dict]]]:
    """The column names, and (line number, {column: text}) for every row that is not empty."""
    text = text.lstrip("\ufeff")
    first = next((line for line in text.splitlines() if line.strip()), "")
    if not first:
        raise CsvProblem("The file is empty.")
    delimiter = max(",;\t", key=first.count)  # Excel writes ; in some countries
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter)
    columns, rows = [], []
    try:
        for cells in reader:
            if not any(cell.strip() for cell in cells):
                continue
            if not columns:
                names = ["_".join(cell.lower().replace("-", " ").replace("_", " ").split()) for cell in cells]
                columns = [aliases.get(name, name) for name in names]
                named = [name for name in columns if name]
                double = next((name for name in named if named.count(name) > 1), None)
                if double:
                    raise CsvProblem(f"The column {double} appears twice.")
                continue
            if len(rows) == max_rows:
                raise CsvProblem(f"The file has more than {max_rows} rows. Split it into smaller files.")
            row = {name: _clean(cell) for name, cell in zip(columns, cells) if name}
            if any(cell.strip() for cell in cells[len(columns):]):
                row["_extra"] = "yes"
            rows.append((reader.line_num, row))
    except csv.Error:
        raise CsvProblem("The file is not a valid CSV file. In Excel, use Save As and choose CSV UTF-8.")
    if not rows:
        raise CsvProblem("The file has headings but no rows.")
    return columns, rows
