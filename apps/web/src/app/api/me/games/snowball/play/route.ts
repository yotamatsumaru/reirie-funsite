/**
 * GET /api/me/games/snowball/play — 雪玉合戦の本体 (HTML)。会員のみ。
 * ヘッダー (CSP) は next.config.ts で指定している。
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { handle } from '@/lib/errors';
import { requireApiSession } from '@/lib/api-auth';
import { requireGameVisible } from '@/lib/game-visibility';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

let cache: Promise<{ html: string; etag: string }> | null = null;

function load() {
  cache ??= readFile(path.join(process.cwd(), 'game-assets/snowball/index.html'), 'utf8')
    .then((html) => ({ html, etag: `"${createHash('sha1').update(html).digest('hex')}"` }))
    .catch((e) => {
      cache = null;
      throw e;
    });
  return cache;
}

export const GET = handle(async (req: Request) => {
  await requireGameVisible(req, 'snowball');
  await requireApiSession(req);
  const { html, etag } = await load();
  const headers = { ETag: etag, 'Cache-Control': 'private, no-cache' };
  // 圧縮を挟むと W/ 付きで返ってくるため、部分一致で比較する
  if (req.headers.get('if-none-match')?.includes(etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(html, {
    headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
  });
});
