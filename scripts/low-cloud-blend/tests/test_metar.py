import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), os.pardir))

import metar  # noqa: E402

CLEAR = [("CLR:00", "")]


def report(body):
    return f"EGXX 010050Z AUTO 16006KT {body} 11/09 Q1008"


class TruthTest(unittest.TestCase):
    def test_broken_layer_below_1500_m_is_low(self):
        self.assertTrue(metar.truth([("BKN:07", "1402")], report("9999 BKN046"))["low"])
        self.assertTrue(metar.truth([("FEW:02", "300"), ("OVC:08", "1499")], report("9999"))["low"])

    def test_scattered_or_high_base_is_not_low(self):
        self.assertFalse(metar.truth([("SCT:04", "300")], report("9999 SCT010"))["low"])
        self.assertFalse(metar.truth([("BKN:07", "1500")], report("9999 BKN049"))["low"])

    def test_cavok_nsc_ncd_are_clear(self):
        for body in ("CAVOK", "9999 NSC", "9999 NCD"):
            self.assertIs(metar.truth(CLEAR, report(body))["low"], False, body)
            self.assertIs(metar.truth([], report(body))["low"], False, body)

    def test_slashes_without_a_layer_is_unusable(self):
        result = metar.truth([], report("//// // //////"))
        self.assertIsNone(result["low"])
        self.assertIsNone(result["low_no_fog"])

    def test_slashes_beside_layers_keeps_the_layers(self):
        self.assertFalse(metar.truth([("FEW:02", "701"), ("BKN:07", "5791")],
                                     report("9999 FEW023 ////// BKN190"))["low"])

    def test_vertical_visibility_is_fog(self):
        result = metar.truth([], report("0150 FG VV///"))
        self.assertTrue(result["low"])
        self.assertIsNone(result["low_no_fog"])
        layer = metar.truth([("VV:09", "30")], report("0200 VV001"))
        self.assertTrue(layer["low"])
        self.assertIsNone(layer["low_no_fog"])

    def test_fog_needs_visibility_under_1_km(self):
        self.assertTrue(metar.truth(CLEAR, report("0300 FG NCD"))["low"])
        self.assertTrue(metar.truth(CLEAR, report("0900 FZFG NCD"))["low"])
        self.assertFalse(metar.truth(CLEAR, report("3000 FG NCD"))["low"])
        self.assertFalse(metar.truth(CLEAR, report("0300 BR NCD"))["low"])
        self.assertFalse(metar.truth(CLEAR, report("0300 FG NCD"))["low_no_fog"])

    def test_shallow_patchy_partial_and_vicinity_fog_do_not_count(self):
        for word in ("MIFG", "BCFG", "PRFG", "VCFG"):
            self.assertFalse(metar.truth(CLEAR, report(f"0800 {word} NCD"))["low"], word)

    def test_fog_in_a_trend_does_not_count(self):
        self.assertFalse(metar.truth(CLEAR, report("9999 NCD TEMPO 0300 FG VV001"))["low"])

    def test_prevailing_visibility_is_read_not_the_directional_minimum(self):
        self.assertEqual(metar.visibility_m(metar.body_tokens(report("4000 0600E FG"))), 4000)
        self.assertEqual(metar.visibility_m(metar.body_tokens(report("310V030 0500 R25/0600 FG"))), 500)
        self.assertEqual(metar.visibility_m(metar.body_tokens(report("5000N"))), None)
        self.assertEqual(metar.visibility_m(metar.body_tokens(report("9999NDV NCD"))), 9999)


if __name__ == "__main__":
    unittest.main()
