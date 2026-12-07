# AWS Cost Analysis Dashboard

A Next.js dashboard for monitoring daily AWS spend, with light and dark themes. It reads from AWS Cost Explorer, CloudWatch Logs and S3, and has three pages:

- **Infra Costs** (home): for a chosen billing day, a summary table for infra (total AWS minus Bedrock) and Bedrock: previous day, selected day, 7-day average and projected month. Below it are:
  - two gauges comparing the day's cost to configurable limits;
  - cards for the 15 highest-cost services, each with a daily trend line (45 days by default, adjustable in Settings) (click a card to enlarge it);
  - a bar chart of each service's month-to-date cost against its 4-month average.

  A **Create a report** button exports all of this, plus Bedrock usage per user, as a PDF.
- **Bedrock Usage**: Amazon Bedrock usage per user (calls, tokens, cost) for a date range, with costs calibrated to Cost Explorer actuals.
- **Settings**: the lower and higher daily cost limits used by the gauges, saved in the browser.

Data loaded on a page stays cached while you move between pages until you refresh it.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.