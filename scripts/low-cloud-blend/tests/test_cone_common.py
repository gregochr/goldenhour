import os
import sys
import unittest
from datetime import date, datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import common  # noqa: E402
import cone_common as cc  # noqa: E402

# Printed by solar-utils 2.1.0 (SolarCalculator) itself: day, lat, lon, sunrise, sunset, azimuths.
JAVA = [
    (date(2026, 10, 1), 49.0, -7.5, "2026-10-01T06:29:04Z", "2026-10-01T18:10:36Z", 94, 266),
    (date(2026, 12, 21), 55.56999999999997, -5.2, "2026-12-21T08:47:21Z", "2026-12-21T15:49:55Z", 133, 227),
    (date(2026, 10, 6), 54.10999999999998, 1.6999999999999993, "2026-10-06T06:03:44Z",
     "2026-10-06T17:19:12Z", 97, 263),
]


def at(hour, minute=0, second=0):
    return datetime(2026, 11, 10, hour, minute, second, tzinfo=timezone.utc)


class ConeCommonTest(unittest.TestCase):
    def test_port_matches_solar_utils(self):
        for day, lat, lon, rise, sets, az_rise, az_set in JAVA:
            self.assertEqual(common.parse_iso(rise), cc.event_time(day, "sunrise", lat, lon))
            self.assertEqual(common.parse_iso(sets), cc.event_time(day, "sunset", lat, lon))
            self.assertEqual(az_rise, cc.azimuth(day, "sunrise", lat))
            self.assertEqual(az_set, cc.azimuth(day, "sunset", lat))

    def test_middle_point_lands_on_the_station(self):
        for station in ((49.2, -2.2), (60.4, -1.3), (52.7, 1.3)):
            for day in (date(2026, 10, 6), date(2026, 12, 21)):
                for event in cc.EVENTS:
                    smp = cc.sample(day, event, station)
                    lat, lon = smp["vp"]
                    exact = cc.geometry.offset_point(lat, lon, smp["az_exact"], 113_000.0)
                    self.assertLess(cc.distance_km(exact, station), 0.001)
                    # only the whole-degree azimuth separates the point used from the station
                    self.assertLess(smp["miss_km"], 1.0)
                    self.assertEqual(4, len(smp["points"]))
                    self.assertAlmostEqual(113.0, cc.distance_km((lat, lon), smp["points"][1]), places=6)
                    self.assertAlmostEqual(226.0, cc.distance_km((lat, lon), smp["points"][3]), places=6)
                    # sunset looks west, so the viewpoint is east of the station; sunrise the reverse
                    self.assertEqual(event == "sunset", lon > station[1])

    def test_hour_is_the_one_production_takes(self):
        self.assertEqual(at(16), cc.event_hour(at(16, 59), "sunset"))
        self.assertEqual(at(8), cc.event_hour(at(7, 1), "sunrise"))
        for event in cc.EVENTS:
            self.assertEqual(at(8), cc.event_hour(at(8), event))
        self.assertEqual(at(17) - timedelta(hours=1), cc.event_hour(at(16, 0, 1), "sunset"))

    def test_whole_number_means(self):
        self.assertEqual(60, int(cc.cone_of(60, 60, 62)))  # 60.67 rounds down
        self.assertEqual(61, int(cc.cone_of(61, 61, 61)))
        self.assertEqual([1, 1, 3], list(cc.blend_point([[0, 0, 1, 1], [0, 1, 1, 1], [2, 3, 3, 2]])))
        self.assertEqual([0, 1, 50, 3], list(cc.round_half_up([0.49, 0.5, 49.9999999, 2.5])))


if __name__ == "__main__":
    unittest.main()
