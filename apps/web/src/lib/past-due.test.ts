const findMany = jest.fn();
const updateMany = jest.fn();
const paymentFindFirst = jest.fn();
const auditCreate = jest.fn();
const sendEmail = jest.fn();
jest.mock('@idol/db', () => ({
  prisma: {
    subscription: {
      findMany: (...a: unknown[]) => findMany(...a),
      updateMany: (...a: unknown[]) => updateMany(...a),
    },
    payment: { findFirst: (...a: unknown[]) => paymentFindFirst(...a) },
    auditLog: { create: (...a: unknown[]) => auditCreate(...a) },
  },
}));
jest.mock('@/lib/email', () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a) }));
jest.mock('@/lib/env', () => ({ env: { appBaseUrl: 'https://example.jp/' } }));

import {
  buildDowngradedMail,
  buildPaymentFailedMail,
  decidePastDueSince,
  processPastDueSubscriptions,
} from './past-due';

const now = new Date('2026-12-10T03:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const user = {
  email: 'm@example.com',
  displayName: 'じゃみん',
  preferredName: null,
  deletedAt: null,
  bannedAt: null,
};
function row(over: Record<string, unknown> = {}) {
  return {
    id: 's1',
    userId: 'u1',
    planType: 'STANDARD',
    pastDueSince: null,
    pastDueNoticeSentAt: null,
    pastDueDowngradeSentAt: null,
    user,
    ...over,
  };
}

beforeEach(() => {
  findMany.mockReset().mockResolvedValue([]);
  updateMany.mockReset().mockResolvedValue({ count: 1 });
  paymentFindFirst.mockReset().mockResolvedValue(null);
  auditCreate.mockReset().mockResolvedValue({});
  sendEmail.mockReset().mockResolvedValue(undefined);
});

describe('decidePastDueSince', () => {
  it('24 時間以内の支払い失敗があればその時刻', () => {
    const failed = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    expect(decidePastDueSince(failed, now)).toBe(failed);
  });
  it('古い失敗しかない / 記録が無いなら今 (通知から 3 日を確保する)', () => {
    expect(decidePastDueSince(new Date(now.getTime() - 5 * DAY), now)).toBe(now);
    expect(decidePastDueSince(null, now)).toBe(now);
  });
});

describe('メール本文', () => {
  const input = {
    name: '<じゃみん>',
    planType: 'STANDARD',
    graceEndsAt: new Date('2026-12-13T03:00:00Z'),
    myPageUrl: 'https://example.jp/me',
  };
  it('支払い失敗: 期限 (JST) とマイページのリンクが入る', () => {
    const m = buildPaymentFailedMail(input);
    expect(m.subject).toContain('お支払いができませんでした');
    expect(m.text).toContain('2026/12/13 12:00');
    expect(m.text).toContain('https://example.jp/me');
    expect(m.text).toContain('スタンダード');
    expect(m.text).toContain('無料会員に切り替わり');
  });
  it('名前は HTML エスケープされる', () => {
    expect(buildPaymentFailedMail(input).html).toContain('&lt;じゃみん&gt;');
    expect(buildPaymentFailedMail(input).html).not.toContain('<じゃみん>');
  });
  it('無料扱いの通知', () => {
    const m = buildDowngradedMail(input);
    expect(m.subject).toContain('無料会員に切り替わりました');
    expect(m.text).toContain('自動でスタンダードプランに戻ります');
  });
});

describe('processPastDueSubscriptions', () => {
  it('PAST_DUE でなくなった契約の記録を消す', async () => {
    updateMany.mockResolvedValueOnce({ count: 2 });
    const r = await processPastDueSubscriptions(now);
    expect(updateMany.mock.calls[0][0]).toEqual({
      where: { status: { not: 'PAST_DUE' }, pastDueSince: { not: null } },
      data: { pastDueSince: null, pastDueNoticeSentAt: null, pastDueDowngradeSentAt: null },
    });
    expect(r.cleared).toBe(2);
  });

  it('新しい PAST_DUE: 開始日時を記録し、期限付きの通知メールを送る', async () => {
    const failedAt = new Date(now.getTime() - 60 * 60 * 1000);
    paymentFindFirst.mockResolvedValue({ createdAt: failedAt });
    findMany.mockResolvedValue([row()]);
    const r = await processPastDueSubscriptions(now);

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 's1', status: 'PAST_DUE', pastDueSince: null },
      data: { pastDueSince: failedAt },
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 's1', status: 'PAST_DUE', pastDueNoticeSentAt: null },
      data: { pastDueNoticeSentAt: now },
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].to).toBe('m@example.com');
    // 期限 = 失敗時刻 + 3 日 = 2026-12-13 02:00 UTC = 11:00 JST
    expect(sendEmail.mock.calls[0][0].text).toContain('2026/12/13 11:00');
    expect(r).toMatchObject({ started: 1, noticeSent: 1, downgraded: 0 });
  });

  it('猶予中で通知済みなら何もしない', async () => {
    findMany.mockResolvedValue([
      row({ pastDueSince: new Date(now.getTime() - DAY), pastDueNoticeSentAt: now }),
    ]);
    await processPastDueSubscriptions(now);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('3 日経過: 無料扱いの通知を 1 回送り、監査ログを残す', async () => {
    findMany.mockResolvedValue([
      row({ pastDueSince: new Date(now.getTime() - 3 * DAY), pastDueNoticeSentAt: now }),
    ]);
    const r = await processPastDueSubscriptions(now);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 's1', status: 'PAST_DUE', pastDueDowngradeSentAt: null },
      data: { pastDueDowngradeSentAt: now },
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].subject).toContain('無料会員に切り替わりました');
    expect(auditCreate.mock.calls.map((c) => c[0].data.action)).toContain(
      'subscription.past_due.downgrade',
    );
    expect(r).toMatchObject({ downgraded: 1, downgradeSent: 1 });
  });

  it('別プロセスが先に送信済みの印を付けていたら送らない (二重送信防止)', async () => {
    findMany.mockResolvedValue([
      row({ pastDueSince: new Date(now.getTime() - DAY) }),
    ]);
    updateMany
      .mockResolvedValueOnce({ count: 0 }) // (1) クリア
      .mockResolvedValueOnce({ count: 0 }); // 送信済みの印 → 取れなかった
    await processPastDueSubscriptions(now);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('送信に失敗したら印を外して次回に再送する', async () => {
    sendEmail.mockRejectedValue(new Error('ses down'));
    findMany.mockResolvedValue([row({ pastDueSince: new Date(now.getTime() - DAY) })]);
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await processPastDueSubscriptions(now);
    spy.mockRestore();
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 's1', pastDueNoticeSentAt: now },
      data: { pastDueNoticeSentAt: null },
    });
    expect(r.errors).toBe(1);
  });

  it('退会済みの会員にはメールを送らず、記録だけ進める', async () => {
    findMany.mockResolvedValue([
      row({ pastDueSince: new Date(now.getTime() - DAY), user: { ...user, deletedAt: now } }),
    ]);
    await processPastDueSubscriptions(now);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 's1', pastDueNoticeSentAt: null },
      data: { pastDueNoticeSentAt: now },
    });
  });
});
