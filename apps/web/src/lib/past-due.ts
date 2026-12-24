/**
 * past-due — 支払い失敗 (PAST_DUE) の通知と、3 日経過後の «無料扱い» 化
 *
 * 【流れ】
 *  1. Stripe で継続課金が失敗すると、Webhook が subscriptions.status を PAST_DUE にする。
 *  2. この定期処理 (10 分ごと) が PAST_DUE を見つけたら:
 *     - pastDueSince (支払い遅延の開始日時) を記録し、
 *     - 会員に «お支払いができませんでした» メールを送る (期限 = 3 日後)。
 *  3. 3 日たっても PAST_DUE のままなら:
 *     - プラン判定 (lib/subscription-status.ts) が自動で無料扱いにする
 *       (判定条件そのものに入っているので、この処理を待たずに即時に効く)。
 *     - この処理は «無料会員に切り替わりました» メールを送り、監査ログを残す。
 *  4. 支払いが成功して ACTIVE に戻る / 解約で CANCELED になるなど、PAST_DUE でなくなったら
 *     記録 (pastDue*) を消す。ACTIVE に戻った時点で有料扱いにも自動で戻る。
 *
 * 【Stripe 側の契約は解約しない】
 * サイト上の扱いを無料にするだけで、Stripe の契約自体はそのまま。
 * そのため Stripe の再請求で後から支払いが成功すれば、自動的に元のプランへ戻る。
 * (再請求を止めたい場合は Stripe の «請求の再試行» 設定で、最後の再試行後に
 *  サブスクリプションを «キャンセル» または «未払い» にするよう設定する)
 *
 * 実行タイミング: アプリ内タイマー (instrumentation.ts → startPastDueScheduler)
 */
import { prisma } from '@idol/db';
import { PLAN_LABELS, formatJstDateTime, type PlanTypeLiteral } from '@idol/shared';
import { logAudit } from '@/lib/audit';
import { sendEmail } from '@/lib/email';
import { env } from '@/lib/env';
import {
  PAST_DUE_GRACE_DAYS,
  isPastDueGraceExpired,
  pastDueGraceEndsAt,
} from '@/lib/subscription-status';

const SITE_NAME = 'ReiRieRoom';

/**
 * 直近の «支払い失敗» 記録をどこまで遡って開始日時として採用するか。
 * これより古い失敗しか無い場合 (この機能の導入前から長く PAST_DUE の会員など) は、
 * 通知メールを送る «今» を開始日時にする。通知を受けてから 3 日の猶予を必ず確保するため。
 */
const FAILED_PAYMENT_LOOKBACK_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// メール本文
// ---------------------------------------------------------------------------

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export type PastDueMailInput = {
  name: string;
  planType: string;
  /** 猶予期限 (この時刻までに支払いがなければ無料扱い) */
  graceEndsAt: Date;
  /** マイページの URL (支払い情報の更新ボタンがある) */
  myPageUrl: string;
};

export type MailContent = { subject: string; text: string; html: string };

function planLabel(planType: string): string {
  return PLAN_LABELS[planType as PlanTypeLiteral] ?? planType;
}

function htmlLayout(params: {
  heading: string;
  name: string;
  paragraphs: string[];
  buttonLabel: string;
  url: string;
}): string {
  const site = escapeHtml(SITE_NAME);
  const url = escapeHtml(params.url);
  const body = params.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-size:14px;line-height:1.7;color:#5a4d66;">${p}</p>`,
    )
    .join('\n      ');
  return `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f1f7;font-family:'Hiragino Sans','Yu Gothic',sans-serif;color:#2d2235;">
  <div style="max-width:560px;margin:0 auto;padding:24px 16px;">
    <div style="background:linear-gradient(135deg,#4a2d5c,#7c5295);border-radius:16px 16px 0 0;padding:28px 24px;text-align:center;">
      <h1 style="margin:0;color:#fdf8ff;font-size:20px;letter-spacing:.05em;">${site}</h1>
      <p style="margin:6px 0 0;color:#e9d8f5;font-size:12px;">${escapeHtml(params.heading)}</p>
    </div>
    <div style="background:#ffffff;border-radius:0 0 16px 16px;padding:28px 24px;box-shadow:0 4px 20px rgba(74,45,92,.08);">
      <p style="margin:0 0 16px;font-size:15px;">${escapeHtml(params.name)} さん</p>
      ${body}
      <div style="text-align:center;margin:28px 0;">
        <a href="${url}"
           style="display:inline-block;background:#7c5295;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:14px 32px;border-radius:999px;">
          ${escapeHtml(params.buttonLabel)}
        </a>
      </div>
      <p style="margin:0 0 8px;font-size:12px;color:#8a7d96;">ボタンが押せない場合は、以下のURLをブラウザに貼り付けてください。</p>
      <p style="margin:0 0 20px;font-size:12px;word-break:break-all;"><a href="${url}" style="color:#7c5295;">${url}</a></p>
      <hr style="border:none;border-top:1px solid #efeaf4;margin:20px 0;">
      <p style="margin:0;font-size:11px;color:#a99fb3;line-height:1.6;">
        すでにお手続き済みの場合は、行き違いですのでご容赦ください。<br>
        ${site} 運営事務局
      </p>
    </div>
  </div>
</body></html>`;
}

/** 支払い失敗の通知メール */
export function buildPaymentFailedMail(p: PastDueMailInput): MailContent {
  const plan = planLabel(p.planType);
  const deadline = formatJstDateTime(p.graceEndsAt);
  const subject = `【${SITE_NAME}】会費のお支払いができませんでした（${deadline}までにご確認ください）`;
  const text =
    `${p.name} さん\n\n` +
    `いつも ${SITE_NAME} をご利用いただきありがとうございます。\n\n` +
    `${plan}プランの会費のお支払い（カード決済）ができませんでした。\n` +
    `カードの有効期限切れ・利用限度額・カード会社による停止などが考えられます。\n\n` +
    `${deadline} までにお支払いが確認できない場合、無料会員に切り替わり、有料プランの特典がご利用いただけなくなります。\n\n` +
    `▼ お支払い情報の更新はこちら\n` +
    `マイページの「支払い情報・解約を管理」から、カード情報を更新してください。\n` +
    `${p.myPageUrl}\n\n` +
    `お支払いが完了すると、プランはそのまま継続されます。\n\n` +
    `※ すでにお手続き済みの場合は、行き違いですのでご容赦ください。\n\n` +
    `――――――――――\n${SITE_NAME} 運営事務局`;
  const html = htmlLayout({
    heading: '会費のお支払いについて',
    name: p.name,
    paragraphs: [
      `${escapeHtml(plan)}プランの会費のお支払い（カード決済）ができませんでした。カードの有効期限切れ・利用限度額・カード会社による停止などが考えられます。`,
      `<strong style="color:#b4235a;">${escapeHtml(deadline)} までに</strong>お支払いが確認できない場合、無料会員に切り替わり、有料プランの特典がご利用いただけなくなります。`,
      'マイページの「支払い情報・解約を管理」から、カード情報を更新してください。お支払いが完了すると、プランはそのまま継続されます。',
    ],
    buttonLabel: 'マイページでお支払い情報を更新',
    url: p.myPageUrl,
  });
  return { subject, text, html };
}

/** 猶予期間が過ぎて無料扱いになったときのメール */
export function buildDowngradedMail(p: PastDueMailInput): MailContent {
  const plan = planLabel(p.planType);
  const subject = `【${SITE_NAME}】お支払いが確認できなかったため、無料会員に切り替わりました`;
  const text =
    `${p.name} さん\n\n` +
    `いつも ${SITE_NAME} をご利用いただきありがとうございます。\n\n` +
    `${plan}プランの会費のお支払いが ${PAST_DUE_GRACE_DAYS} 日以内に確認できなかったため、無料会員に切り替わりました。\n` +
    `有料プランの特典は、現在ご利用いただけません。\n\n` +
    `マイページの「支払い情報・解約を管理」からカード情報を更新し、お支払いが完了すると、自動で${plan}プランに戻ります。\n` +
    `${p.myPageUrl}\n\n` +
    `※ すでにお手続き済みの場合は、行き違いですのでご容赦ください。\n\n` +
    `――――――――――\n${SITE_NAME} 運営事務局`;
  const html = htmlLayout({
    heading: '会員プランの切り替えについて',
    name: p.name,
    paragraphs: [
      `${escapeHtml(plan)}プランの会費のお支払いが ${PAST_DUE_GRACE_DAYS} 日以内に確認できなかったため、<strong>無料会員に切り替わりました</strong>。有料プランの特典は、現在ご利用いただけません。`,
      `マイページの「支払い情報・解約を管理」からカード情報を更新し、お支払いが完了すると、自動で${escapeHtml(plan)}プランに戻ります。`,
    ],
    buttonLabel: 'マイページでお支払い情報を更新',
    url: p.myPageUrl,
  });
  return { subject, text, html };
}

// ---------------------------------------------------------------------------
// 開始日時の決定
// ---------------------------------------------------------------------------

/**
 * 支払い遅延の開始日時を決める。
 * 直近 24 時間以内の «支払い失敗» 記録があればその時刻、無ければ今。
 */
export function decidePastDueSince(latestFailedAt: Date | null, now: Date): Date {
  if (
    latestFailedAt &&
    latestFailedAt.getTime() <= now.getTime() &&
    now.getTime() - latestFailedAt.getTime() <= FAILED_PAYMENT_LOOKBACK_MS
  ) {
    return latestFailedAt;
  }
  return now;
}

// ---------------------------------------------------------------------------
// 定期処理
// ---------------------------------------------------------------------------

export type PastDueResult = {
  started: number;
  noticeSent: number;
  downgraded: number;
  downgradeSent: number;
  cleared: number;
  errors: number;
};

type Target = {
  id: string;
  userId: string;
  planType: string;
  pastDueSince: Date | null;
  pastDueNoticeSentAt: Date | null;
  pastDueDowngradeSentAt: Date | null;
  user: {
    email: string;
    displayName: string | null;
    preferredName: string | null;
    deletedAt: Date | null;
    bannedAt: Date | null;
  } | null;
};

function mailTarget(t: Target): { to: string; name: string } | null {
  const u = t.user;
  // 退会済み・BAN 済みの会員にはメールを送らない (記録だけ進める)
  if (!u || u.deletedAt || u.bannedAt || !u.email) return null;
  return { to: u.email, name: u.preferredName || u.displayName || 'お客様' };
}

/**
 * «メール送信済み» の印を先に付けてから送る (複数プロセスで同時に動いても二重送信しない)。
 * 送信に失敗したら印を外し、次回の処理で再送する。
 */
async function claimAndSend(
  id: string,
  field: 'pastDueNoticeSentAt' | 'pastDueDowngradeSentAt',
  now: Date,
  send: () => Promise<void>,
): Promise<'sent' | 'skipped' | 'failed'> {
  const claimed = await prisma.subscription.updateMany({
    where: { id, status: 'PAST_DUE', [field]: null },
    data: { [field]: now },
  });
  if (claimed.count === 0) return 'skipped';
  try {
    await send();
    return 'sent';
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(`[past-due] mail failed (${field}) subscription=${id}`, e);
    await prisma.subscription
      .updateMany({ where: { id, [field]: now }, data: { [field]: null } })
      .catch(() => undefined);
    return 'failed';
  }
}

export async function processPastDueSubscriptions(now: Date = new Date()): Promise<PastDueResult> {
  const result: PastDueResult = {
    started: 0,
    noticeSent: 0,
    downgraded: 0,
    downgradeSent: 0,
    cleared: 0,
    errors: 0,
  };
  const myPageUrl = `${env.appBaseUrl.replace(/\/$/, '')}/me`;

  // (1) PAST_DUE でなくなった契約の記録を消す (支払い成功・解約など)
  const cleared = await prisma.subscription.updateMany({
    where: { status: { not: 'PAST_DUE' }, pastDueSince: { not: null } },
    data: { pastDueSince: null, pastDueNoticeSentAt: null, pastDueDowngradeSentAt: null },
  });
  result.cleared = cleared.count;

  // (2) PAST_DUE の契約で、まだメール対応が終わっていないもの
  const targets = (await prisma.subscription.findMany({
    where: {
      status: 'PAST_DUE',
      OR: [{ pastDueSince: null }, { pastDueNoticeSentAt: null }, { pastDueDowngradeSentAt: null }],
    },
    select: {
      id: true,
      userId: true,
      planType: true,
      pastDueSince: true,
      pastDueNoticeSentAt: true,
      pastDueDowngradeSentAt: true,
      user: {
        select: {
          email: true,
          displayName: true,
          preferredName: true,
          deletedAt: true,
          bannedAt: true,
        },
      },
    },
  })) as Target[];

  for (const t of targets) {
    try {
      let since = t.pastDueSince;

      // 開始日時がまだ無ければ記録する
      if (!since) {
        const latestFailed = await prisma.payment.findFirst({
          where: { subscriptionId: t.id, status: 'FAILED' },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        });
        const decided = decidePastDueSince(latestFailed?.createdAt ?? null, now);
        const set = await prisma.subscription.updateMany({
          where: { id: t.id, status: 'PAST_DUE', pastDueSince: null },
          data: { pastDueSince: decided },
        });
        if (set.count === 0) continue; // 別プロセスが先に処理した / ステータスが変わった
        since = decided;
        result.started += 1;
        await logAudit({
          userId: null,
          action: 'subscription.past_due.start',
          resource: `subscription:${t.id}`,
          metadata: {
            subUserId: t.userId,
            planType: t.planType,
            pastDueSince: decided.toISOString(),
            graceEndsAt: pastDueGraceEndsAt(decided).toISOString(),
          },
        });
      }

      const graceEndsAt = pastDueGraceEndsAt(since);
      const expired = isPastDueGraceExpired(since, now);
      const to = mailTarget(t);

      if (!expired) {
        // 猶予期間中: 支払い失敗の通知
        if (!t.pastDueNoticeSentAt) {
          if (!to) {
            await prisma.subscription.updateMany({
              where: { id: t.id, pastDueNoticeSentAt: null },
              data: { pastDueNoticeSentAt: now },
            });
            continue;
          }
          const mail = buildPaymentFailedMail({
            name: to.name,
            planType: t.planType,
            graceEndsAt,
            myPageUrl,
          });
          const r = await claimAndSend(t.id, 'pastDueNoticeSentAt', now, () =>
            sendEmail({ to: to.to, ...mail }),
          );
          if (r === 'sent') {
            result.noticeSent += 1;
            await logAudit({
              userId: null,
              action: 'subscription.past_due.notice_sent',
              resource: `subscription:${t.id}`,
              metadata: { subUserId: t.userId, graceEndsAt: graceEndsAt.toISOString() },
            });
          } else if (r === 'failed') {
            result.errors += 1;
          }
        }
        continue;
      }

      // 猶予期間切れ: 無料扱いになった旨の通知 (1 回だけ)
      if (t.pastDueDowngradeSentAt) continue;
      result.downgraded += 1;
      if (!to) {
        await prisma.subscription.updateMany({
          where: { id: t.id, pastDueDowngradeSentAt: null },
          data: { pastDueDowngradeSentAt: now, pastDueNoticeSentAt: t.pastDueNoticeSentAt ?? now },
        });
      } else {
        const mail = buildDowngradedMail({
          name: to.name,
          planType: t.planType,
          graceEndsAt,
          myPageUrl,
        });
        const r = await claimAndSend(t.id, 'pastDueDowngradeSentAt', now, () =>
          sendEmail({ to: to.to, ...mail }),
        );
        if (r === 'failed') {
          result.errors += 1;
          continue;
        }
        if (r === 'skipped') continue;
        result.downgradeSent += 1;
        // 猶予中の通知が送れていなかった場合も、もう送らない
        if (!t.pastDueNoticeSentAt) {
          await prisma.subscription.updateMany({
            where: { id: t.id, pastDueNoticeSentAt: null },
            data: { pastDueNoticeSentAt: now },
          });
        }
      }
      await logAudit({
        userId: null,
        action: 'subscription.past_due.downgrade',
        resource: `subscription:${t.id}`,
        metadata: {
          subUserId: t.userId,
          planType: t.planType,
          pastDueSince: since.toISOString(),
          graceEndsAt: graceEndsAt.toISOString(),
          mailed: Boolean(to),
        },
      });
    } catch (e) {
      result.errors += 1;
      // eslint-disable-next-line no-console
      console.error(`[past-due] failed subscription=${t.id}`, e);
    }
  }
  return result;
}

/** チェック間隔 (10 分)。無料扱いへの切り替え自体はプラン判定側で即時に効く */
const CHECK_INTERVAL_MS = 10 * 60_000;

/** アプリ内タイマーを起動する (プロセスにつき 1 回だけ) */
export function startPastDueScheduler(): void {
  const g = globalThis as typeof globalThis & { __pastDueSchedulerStarted?: boolean };
  if (g.__pastDueSchedulerStarted) return;
  g.__pastDueSchedulerStarted = true;

  const tick = async () => {
    try {
      const r = await processPastDueSubscriptions();
      if (r.started || r.noticeSent || r.downgraded || r.cleared || r.errors) {
        // eslint-disable-next-line no-console
        console.log('[past-due]', JSON.stringify(r));
      }
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('[past-due] tick failed', e);
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), CHECK_INTERVAL_MS);
  timer.unref?.();
}
