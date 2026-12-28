# What it costs

**Who this is for:** whoever decides to install 10x Wiki, or pays the Cloudflare bill.

10x Wiki itself has no licence fee in this guide's scope. It runs in your company's own Cloudflare account, so Cloudflare bills you directly.

## Cloudflare Workers Paid: from US$5 a month
- 10x Wiki needs the **Workers Paid** plan. Cloudflare charges a **minimum of US$5 a month per account**.
- Usage above what the plan includes is billed on top, so the bill can be higher than US$5.
- On the free Workers plan, 10x Wiki stops working each day once a daily limit is reached.

## Storage (Cloudflare Artifacts)
- Memory banks are stored in Cloudflare Artifacts. It needs Workers Paid.
- Each month includes **10,000 operations** and **1 GB** of storage.
- Over that: **US$0.15 per 1,000 operations** and **US$0.50 per extra GB a month**.
- Every save, every undo and every download uses operations. Reading pages uses fewer: Cloudflare counts 100 binding reads as one operation.

For a small team, the US$5 minimum usually covers it. A team that saves very often, or downloads very often, may pay a little more. Check your usage in the Cloudflare dashboard after the first month.

## Sign-in: Cloudflare Zero Trust (Free plan)
- People sign in through Cloudflare Zero Trust, with a one-time code it emails them, or with Google if you turn it on. Its **Free** plan is enough for both, and Google charges nothing for it.
- Cloudflare asks for a payment card when you turn on Zero Trust, even on the Free plan. The Free plan isn't charged.
- **The Free plan has a limit on how many people can sign in.** It is widely given as **50 users**. **Not yet verified:** Cloudflare's own plan pages didn't state the number when we checked on 6 December 2026.
- Cloudflare counts a person once they sign in. When every seat is used, Cloudflare blocks anyone new from signing in. In Zero Trust you can free the seats of people who haven't signed in for a while.

Cloudflare's pages: [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Artifacts pricing](https://developers.cloudflare.com/artifacts/platform/pricing/), [Zero Trust seats](https://developers.cloudflare.com/cloudflare-one/identity/users/seat-management/). Prices are Cloudflare's, as of 6 December 2026, and can change.

## Your AI apps
Connecting an AI app to 10x Wiki costs nothing extra on our side. Your AI app's own plan applies. Some AI apps only allow custom connectors on certain plans. See [Connect your AI](../connect/claude.md).

## Related
- [Before you begin](before-you-begin.md)
- [Limits](../limits.md)
