/**
 * ミニゲーム「ReReRe RiRiRi 雪玉合戦」のランキング用ルール。
 *
 * スコアはブラウザ内で計算されるため、完全な不正防止はできない。
 * 上限と経過時間の確認で明らかな偽装を弾き、残りは管理画面の削除で対応する。
 */
import { z } from 'zod';

/** 受け付ける最高点 (ゲーム内の最上位称号は 60,000 点) */
export const SNOWBALL_MAX_SCORE = 200_000;
/** 開始からこの秒数未満で届いた結果は受け付けない (体力切れで早く終わる回があるため短め) */
export const SNOWBALL_MIN_PLAY_SECONDS = 5;
/** 開始からこの秒数を超えた結果は受け付けない */
export const SNOWBALL_MAX_PLAY_SECONDS = 60 * 60;
export const SNOWBALL_RANKING_SIZE = 50;

export const SnowballScoreSchema = z.object({
  playId: z.string().uuid(),
  score: z.number().int().min(0).max(SNOWBALL_MAX_SCORE),
});

export function isSnowballElapsedValid(startedAt: Date, now: Date): boolean {
  const seconds = (now.getTime() - startedAt.getTime()) / 1000;
  return seconds >= SNOWBALL_MIN_PLAY_SECONDS && seconds <= SNOWBALL_MAX_PLAY_SECONDS;
}

/** 同点は同じ順位にする (1, 2, 2, 4 ...)。scores は降順で渡すこと */
export function competitionRanks(scores: number[]): number[] {
  const ranks: number[] = [];
  scores.forEach((s, i) => ranks.push(i > 0 && scores[i - 1] === s ? ranks[i - 1]! : i + 1));
  return ranks;
}
