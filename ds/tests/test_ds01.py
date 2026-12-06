import csv
import json
from datetime import date, datetime
from pathlib import Path

import pytest


NOTEBOOK = Path(__file__).resolve().parents[1] / "notebooks/01b_raw_xlsx_cleaning.ipynb"
DEFINITION_CELLS = {
    "ds01-config", "ds01-csv-reader", "ds01-parse-fields", "ds01-clean-rules",
    "ds01-sim-config", "ds01-sim-rules", "ds01-sim-export-rules",
}


@pytest.fixture(scope="module")
def definitions():
    """Load the notebook's definitions without opening client data or writing its output."""
    cells = json.loads(NOTEBOOK.read_text(encoding="utf-8"))["cells"]
    namespace = {"__name__": "ds01_notebook"}
    loaded = set()
    for cell in cells:
        if cell["id"] in DEFINITION_CELLS and cell["cell_type"] == "code":
            source = "".join(cell["source"])
            exec(compile(source, f"{NOTEBOOK}:{cell['id']}", "exec"), namespace)
            loaded.add(cell["id"])
    assert loaded == DEFINITION_CELLS
    return namespace


def test_cleaning_keeps_responses_and_reports_ambiguity(definitions):
    TIMESTAMP = definitions["TIMESTAMP"]
    PERIOD = definitions["PERIOD"]
    STATUS = definitions["STATUS"]
    PACKAGE = definitions["PACKAGE"]
    source = {TIMESTAMP: "2026-12-05T20:00:00Z", PERIOD: "  Cafe\u0301\u00a0  Des ", STATUS: "  ",
              PACKAGE: "10 hari pagi dan sore", "Identitas": "contoh privat"}
    local = {**source, TIMESTAMP: "2026-12-06 03:00:00", PACKAGE: "3 hari pagi, 5 hari sore"}
    missing = {**source, TIMESTAMP: "", PACKAGE: "opsi tidak dikenal"}
    invalid = {**source, TIMESTAMP: "akhir pekan", PACKAGE: " "}
    rows = [source, local, missing, invalid, source]

    cleaned, summary = definitions["clean_responses"](rows)

    expected_wib = datetime(2026, 12, 6, 3, tzinfo=definitions["WIB"])
    assert [row["response_at_wib"] for row in cleaned] == [expected_wib, expected_wib, None, None, expected_wib]
    assert cleaned[0] == {
        "response_at_wib": expected_wib, "period_text": "Café Des",
        "status_text": "", "package_category": "10 hari · pagi + sore",
    }
    assert source[PERIOD] == "  Cafe\u0301\u00a0  Des "
    assert summary["Respons sebelum cleaning"] == summary["Respons setelah cleaning"] == 5
    assert summary["Baris sumber identik tambahan"] == 1
    assert summary["Timestamp WIB berulang tambahan"] == 2
    assert summary["Timestamp kosong"] == summary["Timestamp terisi tetapi tidak valid"] == 1
    assert summary["Periode dirapikan"] == summary["Status kosong setelah cleaning"] == 5
    assert summary["Paket beberapa pilihan atau durasi"] == summary["Paket perlu ditinjau"] == 1
    assert summary["Paket dengan sesi pagi dan sore"] == 2


@pytest.mark.parametrize("defect", ["header ganda", "kolom wajib hilang", "lebar baris berbeda"])
def test_rejects_malformed_response_csv(tmp_path, defect, definitions):
    headers = [definitions[key] for key in ("TIMESTAMP", "PERIOD", "STATUS", "PACKAGE")]
    headers.extend(f"Kolom {index}" for index in range(15))
    row = [""] * 19
    if defect == "header ganda":
        headers[-1] = headers[0]
    elif defect == "kolom wajib hilang":
        headers[0] = "Kolom pengganti"
    else:
        row.pop()
    source = tmp_path / "responses.csv"
    with source.open("w", encoding="utf-8-sig", newline="") as stream:
        csv.writer(stream).writerows([headers, row])

    with pytest.raises(ValueError):
        definitions["read_response_csv"](source)


def test_synthetic_export_reproducible_with_no_private_source(tmp_path, definitions):
    first = tmp_path / "first.csv"
    second = tmp_path / "second.csv"
    generate = definitions["generate_synthetic_ops"]
    write = definitions["write_synthetic_ops"]
    rows = generate()
    write(first, rows)
    write(second, generate())

    assert first.read_bytes() == second.read_bytes()
    assert len(rows) == 2016
    assert rows[0].service_date == date(2026, 9, 14)
    assert rows[-1].service_date == date(2026, 12, 6)
    assert all(row.scheduled_count == row.skipped_count == 0 for row in rows if row.service_date.weekday() == 6)
    with first.open(encoding="utf-8", newline="") as stream:
        reader = csv.DictReader(stream)
        assert reader.fieldnames == [
            "service_date", "session", "dorm_cluster", "package", "scheduled_count", "skipped_count", "is_synthetic",
        ]
        assert all(row["is_synthetic"] == "true" for row in reader)


def test_validation_rejects_missing_or_duplicate_keys(definitions):
    rows = definitions["generate_synthetic_ops"]()
    for invalid in (rows[1:], [rows[1], *rows[1:]], [*rows, rows[-1]]):
        with pytest.raises(ValueError, match="lengkap dan unik"):
            definitions["validate_synthetic_ops"](invalid)


@pytest.mark.parametrize("field, value", [("scheduled_count", 1), ("skipped_count", 1), ("is_synthetic", "false")])
def test_validation_catches_bad_sunday_counts_or_marker(field, value, definitions):
    rows = definitions["generate_synthetic_ops"]()
    rows[-1] = rows[-1]._replace(**{field: value})
    with pytest.raises(ValueError):
        definitions["validate_synthetic_ops"](rows)
