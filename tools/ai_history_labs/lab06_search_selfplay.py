#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""المختبر 06 — البحث: من ديب بلو (1997) إلى نصف ألفا غو (2016).

الفيديو: «انتصار الآلات في الشطرنج ولعبة غو». نصر الشطرنج كان بحثًا شاملًا
مقترنًا بتقييم موضعي وحوسبة سريعة (minimax + تقليم alpha-beta) في لعبة
قواعدها تامة ومعلوماتها كاملة. غو كسرت الشرط: أوضاع لا تُحصى، فاحتيج
إلى تقييم متعلم يوجّه البحث — نصفُ ألفا غو الأول، ثم تعلم ذاتي باللعب ضد
الذات (self-play) في نصفِه الثاني.

السر هنا: minimax يفترض خصمًا مثاليًا فيحسب أسوأ ما ينتظر؛ وalpha-beta
يقطع الفروع التي لا تغيّر القرار. المختبر يثبت بالأرقام أن التقليم يزور
عقدًا أقل، وأن اللعب المثالي في تيك-تاك-تو لا يخسر أبدًا أمام العشوائي —
وهذا «نصف ديب بلو» كاملًا. النصف المتعلم من ألفا غو معلن لا ممثَّل هنا:
شبكاته تحتاج تدريبًا لا يدّعيه مختبر من صفحة.

التشغيل: python3 tools/ai_history_labs/lab06_search_selfplay.py
الحدود: تيك-تاك-تو لعبة منحلة الحجم؛ أرقام العقد للدرس النسبي بين
الخوارزميتين لا أرقامَ إنتاج. «مثالي» تعني صفر هزيمة داخل قواعد اللعبة فقط.
"""

from __future__ import annotations

import random

# AIHIST_LAB06_SEARCH_SELFPLAY — مرساة بوابة ai_history_engine (لا تحذف العلامة)
MARKER = "AIHIST_LAB06_SEARCH_SELFPLAY"

EMPTY = " "
LINES = [
    (0, 1, 2), (3, 4, 5), (6, 7, 8),
    (0, 3, 6), (1, 4, 7), (2, 5, 8),
    (0, 4, 8), (2, 4, 6),
]


def winner(board):
    """'X' أو 'O' إن فاز، 'draw' عند الامتلاء، وإلا None."""
    for a, b, c in LINES:
        if board[a] != EMPTY and board[a] == board[b] == board[c]:
            return board[a]
    return "draw" if EMPTY not in board else None


def _other(player: str) -> str:
    return "O" if player == "X" else "X"


def _place(board, idx, player):
    return board[:idx] + (player,) + board[idx + 1 :]


def minimax(board, turn, perspective, counter):
    """قيمة اللوح لصالح perspective بافتراض الخصم المثالي. counter يعدّ العقد."""
    counter[0] += 1
    result = winner(board)
    if result is not None:
        if result == "draw":
            return 0
        return 1 if result == perspective else -1
    maximizing = turn == perspective
    values = []
    for idx, cell in enumerate(board):
        if cell == EMPTY:
            values.append(minimax(_place(board, idx, turn), _other(turn), perspective, counter))
    return max(values) if maximizing else min(values)


def alphabeta(board, turn, perspective, counter, alpha=float("-inf"), beta=float("inf")):
    """نفس الحساب مع تقليم: الفروع الخارجة عن [alpha, beta] لا تغيّر القرار."""
    counter[0] += 1
    result = winner(board)
    if result is not None:
        if result == "draw":
            return 0
        return 1 if result == perspective else -1
    if turn == perspective:
        value = float("-inf")
        for idx, cell in enumerate(board):
            if cell == EMPTY:
                value = max(value, alphabeta(_place(board, idx, turn), _other(turn), perspective, counter, alpha, beta))
                alpha = max(alpha, value)
                if alpha >= beta:
                    break
        return value
    value = float("inf")
    for idx, cell in enumerate(board):
        if cell == EMPTY:
            value = min(value, alphabeta(_place(board, idx, turn), _other(turn), perspective, counter, alpha, beta))
            beta = min(beta, value)
            if alpha >= beta:
                break
    return value


def best_move(board, player):
    """أفضل حركة بألفا–بيتا؛ كسر التعادل بأولوية الترتيب (حتمي)."""
    best_idx, best_value = None, float("-inf")
    for idx, cell in enumerate(board):
        if cell == EMPTY:
            counter = [0]
            value = alphabeta(_place(board, idx, player), _other(player), player, counter)
            if value > best_value:
                best_idx, best_value = idx, value
    return best_idx


def play_perfect_vs_random(games: int = 60, seed: int = 7, perfect='X'):
    """المثالي (best_move) ضد العشوائي ببذرة مثبتة؛ يعيد (فوز الكامل، خسارة، تعادل)."""
    rng = random.Random(seed)
    wins = losses = draws = 0
    for _ in range(games):
        board = (EMPTY,) * 9
        turn = "X"
        while winner(board) is None:
            empty = [i for i, c in enumerate(board) if c == EMPTY]
            idx = best_move(board, turn) if turn == perfect else rng.choice(empty)
            board = _place(board, idx, turn)
            turn = _other(turn)
        result = winner(board)
        if result == "draw":
            draws += 1
        elif result == perfect:
            wins += 1
        else:
            losses += 1
    return wins, losses, draws


def node_counts(board, turn='X'):
    """عقد minimax الكاملة مقابل alpha-beta على اللوح نفسه (درس التقليم بالأرقام)."""
    plain, trimmed = [0], [0]
    plain_value = minimax(board, turn, turn, plain)
    trimmed_value = alphabeta(board, turn, turn, trimmed)
    return plain_value, plain[0], trimmed_value, trimmed[0]


DEMO_BOARD = ("X", EMPTY, EMPTY, EMPTY, "O", EMPTY, EMPTY, EMPTY, EMPTY)


def demo():
    print("المختبر 06 — البحث: minimax كامل، وalpha-beta يصل للقرار نفسه بزيارات أقل")
    plain_value, plain_nodes, trimmed_value, trimmed_nodes = node_counts(DEMO_BOARD)
    print(f"من لوح تجريبي: value={plain_value} minimax_nodes={plain_nodes} alphabeta_nodes={trimmed_nodes}")
    assert plain_value == trimmed_value and trimmed_nodes < plain_nodes
    wins, losses, draws = play_perfect_vs_random()
    print(f"المثالي X ضد العشوائي O (60 لعبة، بذرة 7): فوز={wins} خسارة={losses} تعادل={draws}")
    assert losses == 0
    print("الدرس: البحث وحده يحسم الألعاب المغلقة القواعد (ديب بلو)؛ غو احتاجت تقييمًا متعلمًا فوقه.")


if __name__ == "__main__":
    demo()
