#!/usr/bin/env python3
"""制作会社から届いた雪玉合戦の index.html を、サイト組み込み用に変換する。

使い方: python3 tools/snowball/build.py <受け取った index.html>
出力  : apps/web/game-assets/snowball/index.html  (要 Pillow)

手直しの内容:
  1. 楽曲の形式指定を audio/mpeg に修正 (元のままだと再生できない)
  2. 画像を PNG から WebP に変換して軽量化
  3. プレイ開始と結果を親ページ (ランキング) へ通知する
  4. 横長の画面 (PC) で手元の雪玉が大きくなりすぎないようにする
差し込み位置が見つからない場合はエラーで止まる。
"""
import base64
import io
import re
import sys
from pathlib import Path

from PIL import Image

OUT = Path(__file__).resolve().parents[2] / 'apps/web/game-assets/snowball/index.html'


def replace_once(src: str, old: str, new: str) -> str:
    if src.count(old) != 1:
        sys.exit(f'差し込み位置が 1 か所ではありません ({src.count(old)} か所): {old!r}')
    return src.replace(old, new)


def to_webp(match: re.Match) -> str:
    raw = base64.b64decode(match.group(1))
    buf = io.BytesIO()
    Image.open(io.BytesIO(raw)).save(buf, 'WEBP', quality=92, alpha_quality=100, method=6, exact=True)
    if buf.tell() >= len(raw):
        return match.group(0)
    return 'data:image/webp;base64,' + base64.b64encode(buf.getvalue()).decode()


def main() -> None:
    html = Path(sys.argv[1]).read_text(encoding='utf-8')
    html = replace_once(html, 'data:application/octet-stream;base64,', 'data:audio/mpeg;base64,')
    html = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)', to_webp, html)

    notify = 'if (window.parent !== window) window.parent.postMessage(%s, window.location.origin);'
    html = replace_once(
        html,
        'function startCountdown(mode) {\n        ensureAudio();',
        'function startCountdown(mode) {\n        ensureAudio();\n        '
        + notify % '{ type: "snowball:start", mode: mode || selectedMode }',
    )
    html = replace_once(
        html,
        'updateBestRank(score);\n',
        'updateBestRank(score);\n        '
        + notify % '{ type: "snowball:result", score: score, mode: gameMode }'
        + '\n',
    )
    # 手元の大きさは画面の横幅基準のため、横長の画面では高さで上限をかける (縦長は元のまま)
    html = replace_once(
        html,
        'var iw = W * 1.06;                 // 画像は正方形・下部に手と耳',
        'var iw = handsWidth();             // 画像は正方形・下部に手と耳',
    )
    html = replace_once(
        html,
        'function drawRiririHands() {',
        'function handsWidth() { return W > H ? Math.min(W * 1.06, H * 1.1) : W * 1.06; }\n\n      function drawRiririHands() {',
    )
    # 照準の点線の始点も、手元の雪玉の位置に合わせる
    html = replace_once(
        html,
        'var sx = W * 0.66, sy = H * 0.86;',
        'var sx = W > H ? W / 2 + handsWidth() * 0.15 : W * 0.66, sy = W > H ? H - handsWidth() * 0.19 : H * 0.86;',
    )
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(html, encoding='utf-8')
    print(f'{OUT}: {OUT.stat().st_size / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
