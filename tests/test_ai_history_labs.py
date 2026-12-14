#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""حارس مسار «سحر بايثون» — كل عصر يُبرهَن بمختبره، والانحراف يُكشف.

ما يثبته هذا الملف (وكل توكيد فيه قابل لإعادة الإنتاج بالأمر المذكور):
  1. المختبرات الثمانية تتصرّف كما يدّعي رأس كلٍّ منها: XOR بالشبكة لا
     بالعصبونة، ELIZA بلا فهم، خبير يقول «لا أعرف»، بيرسيبترون يفشل بنيويًا،
     انتشار خلفي يتقارب، بحث مثالي لا يخسر، انتباه مجموعه 1، وbigram
     يدخل دورات ويعلن العجز خارج مدونته.
  2. السجل الملتزَم هو ما تنتجه الأداة الآن من اللقطة، بايتًا ببايت.
  3. البصمة المثبَّتة تعني: أي تعديل يمرّ بلقطة مصدر مراجَعة.
  4. حدود الصدق مفروضة بالبنية: 11 عصرًا، 5 فقط «نص مفرّغ»، مراسي حيّة.
  5. التخريب يُكشف: ترقية عصر لاحق إلى «نص مفرّغ» أو كسر مرساة تُسقط البوابة.

تشغيل: python3 -m unittest discover -s tests -p 'test_ai_history_labs.py'
"""

from __future__ import annotations

import copy
import hashlib
import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from tools.ai_history_engine import (  # noqa: E402
    LABS,
    REGISTER_PATH,
    anchor_status,
    build_register,
    canonical_bytes,
    parse_meta,
    split_sections,
    validate_register,
)
from tools.ai_history_labs import lab01_neuron_logic as lab01  # noqa: E402
from tools.ai_history_labs import lab02_turing_eliza as lab02  # noqa: E402
from tools.ai_history_labs import lab03_symbolic_expert as lab03  # noqa: E402
from tools.ai_history_labs import lab04_perceptron as lab04  # noqa: E402
from tools.ai_history_labs import lab05_mlp_backprop as lab05  # noqa: E402
from tools.ai_history_labs import lab06_search_selfplay as lab06  # noqa: E402
from tools.ai_history_labs import lab07_attention as lab07  # noqa: E402
from tools.ai_history_labs import lab08_next_token as lab08  # noqa: E402

CAPTURE = ROOT / "docs/evidence/afterzero-ai-history-capture-2026-12-13.md"

# After editing, compare against the reviewed capture before updating this digest.
REGISTER_SHA256 = "81ef69b0f44d9975bff65407efb660065eb67939f55bed691293aff34bc76926"


def load_register() -> dict:
    return json.loads(REGISTER_PATH.read_text(encoding="utf-8"))


class NeuronLogicTests(unittest.TestCase):
    def test_gates_match_truth_tables(self):
        for row in lab01.truth_tables():
            self.assertEqual(row["AND"], row["a"] & row["b"])
            self.assertEqual(row["OR"], row["a"] | row["b"])
            self.assertEqual(row["XOR_network"], row["XOR_single_threshold_possible"])

    def test_single_neuron_weights_mismatch_rejected(self):
        with self.assertRaises(ValueError):
            lab01.neuron_output((1, 1), 2, (1,))


class ElizaTests(unittest.TestCase):
    def test_therapist_reflection_illusion(self):
        eliza = lab02.Eliza()
        reply = eliza.respond("I feel sad today")
        self.assertIn("sad", reply)
        self.assertIn("you feel", reply)

    def test_arabic_rule_and_pronoun_reflection(self):
        eliza = lab02.Eliza()
        self.assertEqual(eliza.respond("أشعر بالقلق"), "لماذا تشعر بالقلق؟")
        self.assertEqual(lab02.reflect("I am tired"), "you are tired")
        self.assertEqual(lab02.reflect("قلق"), "قلق")

    def test_fallbacks_are_deterministic_and_honest(self):
        first, second = lab02.Eliza(), lab02.Eliza()
        seq_first = [first.respond("The weather is nice") for _ in range(5)]
        seq_second = [second.respond("The weather is nice") for _ in range(5)]
        self.assertEqual(seq_first, seq_second)
        self.assertTrue(all(reply in lab02.FALLBACKS for reply in seq_first))

    def test_imitation_game_exposes_only_text(self):
        transcript = lab02.imitation_game(lab02.Eliza(), "human", ["Hello", "I am tired"])
        speakers = {speaker for speaker, _ in transcript}
        self.assertEqual(speakers, {"interrogator", "machine"})
        self.assertEqual(len(transcript), 4)


class SymbolicExpertTests(unittest.TestCase):
    def test_classifies_known_animals(self):
        for name, facts in lab03.ANIMALS.items():
            self.assertEqual(lab03.classify(facts), name)

    def test_unknown_facts_yield_no_classification_not_a_guess(self):
        self.assertIsNone(lab03.classify({"has_scales", "lives_in_water"}))
        self.assertIsNone(lab03.classify(set()))

    def test_explanation_trace_is_a_real_chain(self):
        trace = lab03.explain(lab03.ANIMALS["penguin"])
        self.assertTrue(trace)
        self.assertIn("is_penguin", trace[-1])


class PerceptronTests(unittest.TestCase):
    def test_learns_and_and_or(self):
        for data in (lab04.AND_DATA, lab04.OR_DATA):
            model = lab04.Perceptron(2)
            converged, epochs, _ = model.train(data)
            self.assertTrue(converged, f"did not converge in {epochs} epochs")
            self.assertEqual(model.accuracy(data), 1.0)

    def test_xor_never_converges_for_single_layer(self):
        model = lab04.Perceptron(2)
        converged, epochs, history = model.train(lab04.XOR_DATA, max_epochs=200)
        self.assertFalse(converged)
        self.assertEqual(epochs, 200)
        self.assertTrue(all(errors > 0 for errors in history))
        self.assertLessEqual(model.accuracy(lab04.XOR_DATA), 0.75)


class BackpropTests(unittest.TestCase):
    def test_mlp_learns_xor_with_fixed_seed(self):
        net = lab05.TinyMLP(hidden=4, seed=42)
        before = net.loss()
        net.train()
        after = net.loss()
        self.assertLess(after, before)
        self.assertLess(after, 0.02)
        for inputs, target in lab05.XOR_DATA:
            self.assertEqual(round(net.predict(inputs)), int(target))


class SearchTests(unittest.TestCase):
    def test_winner_detection(self):
        self.assertEqual(lab06.winner(("X", "X", "X", " ", "O", " ", "O", " ", " ")), "X")
        self.assertEqual(lab06.winner(("X", "O", "X", "X", "O", "O", "O", "X", "X")), "draw")
        self.assertIsNone(lab06.winner((" ",) * 9))

    def test_best_move_takes_win_and_blocks_loss(self):
        win_board = ("X", "X", " ", "O", "O", " ", " ", " ", " ")
        self.assertEqual(lab06.best_move(win_board, "X"), 2)
        block_board = ("O", "O", " ", "X", " ", " ", " ", " ", " ")
        self.assertEqual(lab06.best_move(block_board, "X"), 2)

    def test_alphabeta_matches_minimax_with_fewer_nodes(self):
        plain_value, plain_nodes, trimmed_value, trimmed_nodes = lab06.node_counts(lab06.DEMO_BOARD)
        self.assertEqual(plain_value, trimmed_value)
        self.assertLess(trimmed_nodes, plain_nodes)

    def test_perfect_play_never_loses_to_random(self):
        wins, losses, draws = lab06.play_perfect_vs_random(games=25, seed=11)
        self.assertEqual(losses, 0)
        self.assertEqual(wins + draws, 25)


class AttentionTests(unittest.TestCase):
    def test_weight_rows_sum_to_one(self):
        _, weights = lab07.attention(lab07.EMBEDDINGS, lab07.EMBEDDINGS, lab07.EMBEDDINGS)
        for row in weights:
            self.assertAlmostEqual(sum(row), 1.0, places=9)

    def test_causal_mask_hides_future(self):
        _, weights = lab07.attention(lab07.EMBEDDINGS, lab07.EMBEDDINGS, lab07.EMBEDDINGS, causal=True)
        for i, row in enumerate(weights):
            for j in range(i + 1, len(row)):
                self.assertEqual(row[j], 0.0)

    def test_examples_token_attends_to_learns_most(self):
        _, weights = lab07.attention(lab07.EMBEDDINGS, lab07.EMBEDDINGS, lab07.EMBEDDINGS)
        idx = lab07.TOKENS.index("الأمثلة")
        top = max(range(len(weights[idx])), key=lambda j: weights[idx][j])
        self.assertEqual(lab07.TOKENS[top], "تتعلم")


class NextTokenTests(unittest.TestCase):
    def setUp(self):
        self.model = lab08.BigramModel().train(lab08.CORPUS)

    def test_predicts_within_corpus_and_admits_unknown(self):
        self.assertEqual(self.model.predict_next("الآلة"), "أن")
        self.assertIsNone(self.model.predict_next("كلمة-لم-تظهر"))

    def test_corpus_accuracy_is_measured_not_claimed(self):
        accuracy = self.model.corpus_accuracy(lab08.CORPUS)
        self.assertGreater(accuracy, 0.5)
        self.assertLessEqual(accuracy, 1.0)

    def test_greedy_generation_cycles(self):
        words, has_cycle = self.model.generate("الآلة", max_words=8)
        self.assertEqual(words[0], "الآلة")
        self.assertTrue(has_cycle)


class LabCliTests(unittest.TestCase):
    def test_every_lab_runs_as_a_script(self):
        for lab in LABS.values():
            with self.subTest(lab=lab["path"]):
                result = subprocess.run(
                    [sys.executable, lab["path"]],
                    cwd=ROOT, capture_output=True, text=True, timeout=120,
                )
                self.assertEqual(result.returncode, 0, result.stderr)


class RegisterGateTests(unittest.TestCase):
    def test_pinned_register(self):
        raw = REGISTER_PATH.read_bytes()
        self.assertEqual(hashlib.sha256(raw).hexdigest(), REGISTER_SHA256)
        register = load_register()
        self.assertEqual(register["meta"]["captureEvidence"], CAPTURE.relative_to(ROOT).as_posix())
        self.assertTrue(CAPTURE.exists())

    def test_reproduces_from_capture_byte_for_byte(self):
        self.assertEqual(canonical_bytes(build_register(CAPTURE)), REGISTER_PATH.read_bytes())

    def test_capture_meta_and_sections(self):
        markdown = CAPTURE.read_text(encoding="utf-8")
        self.assertEqual(parse_meta(markdown)["videoUrl"], "https://www.youtube.com/watch?v=iBQ87RmUnlE")
        self.assertEqual(len([k for k in split_sections(markdown) if k.startswith("ERA:")]), 11)

    def test_structural_invariants(self):
        register = load_register()
        self.assertEqual(validate_register(register), [])
        eras = register["eras"]
        self.assertEqual(len(eras), 11)
        self.assertEqual([e["rank"] for e in eras], list(range(1, 12)))
        self.assertEqual(sum(1 for e in eras if e["sourceLevel"] == "transcript"), 5)
        self.assertEqual(len(register["labs"]), 8)

    def test_every_lab_anchor_is_applied_in_the_live_tree(self):
        for lab_id, lab in LABS.items():
            with self.subTest(lab=lab_id):
                self.assertEqual(anchor_status(lab["path"], lab["marker"]), "مطبَّق")

    def test_tampering_is_rejected(self):
        register = load_register()

        promoted = copy.deepcopy(register)
        promoted["eras"][5]["sourceLevel"] = "transcript"  # winter era becomes "transcript"
        self.assertNotEqual(validate_register(promoted), [])

        broken_anchor = copy.deepcopy(register)
        broken_anchor["eras"][0]["lab"]["path"] = "tools/ai_history_labs/nope.py"
        self.assertNotEqual(validate_register(broken_anchor), [])

        duplicate_rank = copy.deepcopy(register)
        duplicate_rank["eras"][1]["rank"] = 1
        self.assertNotEqual(validate_register(duplicate_rank), [])


if __name__ == "__main__":
    unittest.main()
