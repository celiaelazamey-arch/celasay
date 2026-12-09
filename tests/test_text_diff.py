import unittest

from tools.text_diff import compare_text


class TextDiffTests(unittest.TestCase):
    def test_word_and_line_changes_are_counted(self):
        result = compare_text("one\nold\nremove", "one\nnew\ninsert")
        self.assertEqual([row.kind for row in result.rows], ["equal", "changed", "changed"])
        self.assertEqual((result.added, result.removed, result.unchanged, result.changed), (2, 2, 1, 2))

    def test_word_parts_highlight_login_spacing_change(self):
        row = compare_text("The user can login.", "The user can log in.").rows[0]
        self.assertEqual("".join(part.text for part in row.old_parts if part.changed), "login")
        self.assertEqual("".join(part.text for part in row.new_parts if part.changed), "log in")

    def test_ignore_case_and_trim_options(self):
        self.assertEqual(compare_text("Hello", "hello", ignore_case=True).rows[0].kind, "equal")
        self.assertEqual(compare_text(" x ", "x", trim_whitespace=True).rows[0].kind, "equal")

    def test_python_indentation_is_preserved_by_default(self):
        result = compare_text("    return value", "  return value")
        self.assertEqual(result.rows[0].kind, "changed")

    def test_insertions_and_deletions_remain_separate(self):
        result = compare_text("alpha\nbeta", "alpha")
        self.assertEqual(result.rows[-1].kind, "removed")
        self.assertEqual(result.removed, 1)
        self.assertEqual(result.added, 0)


if __name__ == "__main__":
    unittest.main()
