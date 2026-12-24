import {
  SnowballScoreSchema,
  isSnowballElapsedValid,
  competitionRanks,
  SNOWBALL_MAX_SCORE,
} from './snowball';

const playId = '6f1f1c52-3a0e-4a53-9a43-2f6f3f0d7b10';

describe('snowball', () => {
  it('整数で範囲内のスコアだけ受け付ける', () => {
    expect(SnowballScoreSchema.safeParse({ playId, score: 12345 }).success).toBe(true);
    for (const score of [-1, 1.5, SNOWBALL_MAX_SCORE + 1, '100']) {
      expect(SnowballScoreSchema.safeParse({ playId, score }).success).toBe(false);
    }
  });

  it('早すぎる結果と古すぎる結果を弾く', () => {
    const start = new Date('2026-12-23T00:00:00Z');
    const after = (s: number) => new Date(start.getTime() + s * 1000);
    expect(isSnowballElapsedValid(start, after(1))).toBe(false);
    expect(isSnowballElapsedValid(start, after(65))).toBe(true);
    expect(isSnowballElapsedValid(start, after(7200))).toBe(false);
  });

  it('同点は同じ順位', () => {
    expect(competitionRanks([500, 300, 300, 100])).toEqual([1, 2, 2, 4]);
  });
});
