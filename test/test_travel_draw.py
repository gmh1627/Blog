"""Check transport chart inputs against both versions of the travel tables."""

import importlib.util
import os
from pathlib import Path
import unittest


os.environ.setdefault("MPLBACKEND", "Agg")
ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("travel_draw", ROOT / "统计" / "draw.py")
draw = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(draw)


class TransportChartTests(unittest.TestCase):
    def parse(self, headers, rows):
        table = "展开记录表\n|" + "|".join(headers) + "|\n|" + "|".join(["---"] * len(headers)) + "|\n"
        table += "\n".join("|" + "|".join(row) + "|" for row in rows)
        return draw.parse_yearly_transport_stats(table, "展开记录表")

    def test_railway_notes_and_clocks_do_not_replace_mileage(self):
        result = self.parse(
            ["日期", "出发地", "目的地", "车次", "里程（km）", "时间", "备注"],
            [
                ["2026.11.21", "北京西", "大兴机场", "G8851", "47", "7:31-8:00", ""],
                ["2026.11.15", "合肥", "北京丰台", "K1036", "1,069", "20:45-次日11:12", "12号车厢"],
            ],
        )
        self.assertEqual(result, {2026: {"count": 2, "distance": 1116}})

    def test_flight_column_order_and_unit_spacing(self):
        result = self.parse(
            ["时间", "航班号", " 里程 （ KM ） ", "目的地", "日期", "出发地"],
            [["9:15-10:15", "KN5915", "469", "东营胜利", "2026.11.21", "北京大兴"]],
        )
        self.assertEqual(result, {2026: {"count": 1, "distance": 469}})

    def test_legacy_tables_keep_blank_date_carry_and_year_only_records(self):
        result = self.parse(
            ["时间", "出发地", "目的地", "车次", "里程（km）"],
            [
                ["2015年暑假", "湛江", "桂林北", "K158", "617"],
                ["", "桂林北", "湛江", "K157", "617"],
                ["2016.1", "北京", "南宁", "CA1335", "2,250"],
            ],
        )
        self.assertEqual(result, {2015: {"count": 2, "distance": 1234}, 2016: {"count": 1, "distance": 2250}})

    def test_missing_mileage_and_misaligned_rows_report_errors(self):
        with self.assertRaisesRegex(ValueError, "缺少里程"):
            self.parse(["日期", "时间"], [["2026.11.21", "9:15-10:15"]])
        with self.assertRaisesRegex(ValueError, "表头"):
            self.parse(["日期", "里程（km）", "备注"], [["2026.11.21", "47"]])

    def test_article_totals_and_known_years_match_reviewed_records(self):
        text = draw.POST_PATH.read_text(encoding="utf-8")
        railway = draw.parse_yearly_transport_stats(text, "展开铁路记录表")
        flights = draw.parse_yearly_transport_stats(text, "展开飞行记录表")
        self.assertEqual(sum(item["count"] for item in railway.values()), 152)
        self.assertEqual(sum(item["distance"] for item in railway.values()), 63350)
        self.assertEqual(sum(item["count"] for item in flights.values()), 17)
        self.assertEqual(sum(item["distance"] for item in flights.values()), 22700)
        self.assertEqual(railway[2024], {"count": 30, "distance": 9995})
        self.assertEqual(railway[2025], {"count": 44, "distance": 13033})
        self.assertEqual(flights[2024], {"count": 4, "distance": 3690})
        self.assertEqual(flights[2026], {"count": 6, "distance": 8088})


if __name__ == "__main__":
    unittest.main()
