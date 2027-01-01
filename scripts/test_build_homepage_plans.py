"""Checks on the homepage plans: python3 scripts/test_build_homepage_plans.py"""
import unittest
import xml.etree.ElementTree as ET

import build_homepage_plans as plans

SVG = "{http://www.w3.org/2000/svg}"


class Floors(unittest.TestCase):
    def test_level_tags(self):
        for level, expected in {"1": [1], "0;1": [0, 1], "0,1": [0, 1], "-1-1": [-1, 0, 1], "2.5": [], "": None}.items():
            self.assertEqual(plans.floors({"level": level}), expected, level)


class Rings(unittest.TestCase):
    def test_joins_pieces_in_either_direction(self):
        def member(*points):
            return {"role": "outer", "geometry": [{"lat": a, "lon": b} for a, b in points]}

        relation = {"type": "relation", "members": [member((0, 0), (0, 1)), member((1, 1), (0, 1)), member((1, 1), (0, 0))]}
        self.assertEqual(plans.rings(relation), [[(0, 0), (0, 1), (1, 1), (0, 0)]])


class PublishedPlans(unittest.TestCase):
    def test_well_formed_with_one_floor_open(self):
        for code in plans.AIRPORTS:
            with self.subTest(code):
                root = ET.parse(plans.OUT / f"{code.lower()}.svg").getroot()
                self.assertEqual(root.tag, f"{SVG}svg")
                self.assertTrue(root.find(f"{SVG}path[@class='terminal']").get("d"))
                width, height = map(int, root.get("viewBox").split()[2:])
                self.assertTrue(width > 0 and height > 0)
                self.assertTrue(0 < float(root.get("data-focus")) < 1)
                for label in root.iter(f"{SVG}text"):
                    self.assertTrue(0 < int(label.get("x")) < width and 0 < int(label.get("y")) < height)
                floors = root.findall(f"{SVG}g[@data-floor]")
                if floors:
                    self.assertEqual(sum("hidden" not in g.attrib for g in floors), 1)
                    # Whatever has no known floor stays off floor plans.
                    self.assertEqual({p.get("class") for p in root if p not in floors}, {"terminal"})


if __name__ == "__main__":
    unittest.main()
