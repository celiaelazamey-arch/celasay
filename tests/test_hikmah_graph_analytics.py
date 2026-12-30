#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Wave 3 (DeepGraph plan): Python stdlib mirror of the shadow structural
analytics in tools/hikmah/audit.py — articulation points (SPOF),
sequential Louvain communities, majority-community-per-region rule
(owner-approved 2026-12-30), and cross-region bridge files.

Golden fixtures mirror tests/fixtures/graphAnalyticsFixtures.json so the
TS and Python implementations are pinned to the same hand-computed
expectations (two triangles + bridge -> articulation endpoints and the
two-way split; a path -> the middle node).
"""

from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location(
    "hikmah_audit", ROOT / "tools" / "hikmah" / "audit.py"
)
audit = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(audit)


def graph_from_edges(edges):
    graph = {}
    for source, target in edges:
        for node in (source, target):
            graph.setdefault(node, {"imports": [], "calls": [], "handlers": []})
        if target not in graph[source]["imports"]:
            graph[source]["imports"].append(target)
    return graph


class ArticulationTests(unittest.TestCase):
    def test_path_middle_is_the_only_spof(self):
        graph = graph_from_edges(
            [("src/a.ts", "src/b.ts"), ("src/b.ts", "src/c.ts")]
        )
        self.assertEqual(audit.hikmah_articulation_points(graph), ["src/b.ts"])

    def test_two_triangles_bridge_endpoints_are_spofs(self):
        graph = graph_from_edges(
            [
                ("src/a1.ts", "src/a2.ts"), ("src/a2.ts", "src/a3.ts"),
                ("src/a1.ts", "src/a3.ts"), ("src/b1.ts", "src/b2.ts"),
                ("src/b2.ts", "src/b3.ts"), ("src/b1.ts", "src/b3.ts"),
                ("src/a1.ts", "src/b1.ts"),
            ]
        )
        arts = audit.hikmah_articulation_points(graph)
        self.assertEqual(arts, ["src/a1.ts", "src/b1.ts"])


class LouvainTests(unittest.TestCase):
    def test_two_triangles_split_at_the_bridge(self):
        graph = graph_from_edges(
            [
                ("src/a1.ts", "src/a2.ts"), ("src/a2.ts", "src/a3.ts"),
                ("src/a1.ts", "src/a3.ts"), ("src/b1.ts", "src/b2.ts"),
                ("src/b2.ts", "src/b3.ts"), ("src/b1.ts", "src/b3.ts"),
                ("src/a1.ts", "src/b1.ts"),
            ]
        )
        communities = audit.hikmah_louvain_communities(graph)
        self.assertEqual(
            communities,
            [
                ["src/a1.ts", "src/a2.ts", "src/a3.ts"],
                ["src/b1.ts", "src/b2.ts", "src/b3.ts"],
            ],
        )

    def test_isolated_nodes_are_singleton_communities(self):
        graph = graph_from_edges([("src/a.ts", "src/b.ts")])
        graph["src/z.ts"] = {"imports": [], "calls": [], "handlers": []}
        communities = audit.hikmah_louvain_communities(graph)
        self.assertIn(["src/z.ts"], communities)
        self.assertIn(["src/a.ts", "src/b.ts"], communities)


class MajorityRuleTests(unittest.TestCase):
    def test_majority_community_and_share_follow_the_adopted_rule(self):
        graph = graph_from_edges(
            [
                ("src/lib/a.ts", "src/lib/b.ts"),
                ("src/components/c.ts", "src/components/d.ts"),
            ]
        )
        graph["src/lib/iso.ts"] = {"imports": [], "calls": [], "handlers": []}
        analytics = audit.hikmah_graph_analytics(graph)
        self.assertEqual(analytics["mode"], "shadow")
        self.assertIn("owner-approved", analytics["rule"])
        lib = next(r for r in analytics["regions"] if r["path"] == "src/lib")
        self.assertEqual(lib["members"], 3)
        # communities sorted by first member: C0=components pair,
        # C1=lib pair, C2=isolated lib file -> majority C1 at 2/3.
        self.assertEqual(lib["majorityCommunity"], "C1")
        self.assertEqual(lib["share"], 0.6667)

    def test_cross_region_bridges_are_flagged_with_regions(self):
        graph = graph_from_edges(
            [("src/lib/a.ts", "src/components/c.ts"), ("src/components/c.ts", "src/lib/b.ts")]
        )
        analytics = audit.hikmah_graph_analytics(graph)
        by_file = {b["file"]: b for b in analytics["crossRegionBridges"]}
        self.assertIn("src/lib/a.ts", by_file)
        self.assertEqual(by_file["src/lib/a.ts"]["region"], "وزارات العاصمة")
        self.assertIn("أحياء الواجهة", by_file["src/lib/a.ts"]["importsRegions"])
        self.assertIn("وزارات العاصمة", by_file["src/components/c.ts"]["importsRegions"])
        # b.ts (lib) is the articulation point of the chain a-b? chain is
        # a-c-b, so the middle c (components) is the SPOF and is flagged.
        self.assertTrue(by_file["src/components/c.ts"]["articulation"])
        self.assertIn("src/components/c.ts", analytics["articulationPoints"])


if __name__ == "__main__":
    unittest.main()
