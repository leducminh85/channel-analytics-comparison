# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Three audiences, all confirmed as primary:

- **In-house production teams** running YouTube channels (today mostly crime / law / bodycam story channels) who track competitors to find topics and breakout videos worth making their own version of.
- **Agencies** managing many client channels and reporting their performance.
- **Individual creators** following their own channel plus a few competitors.

Roles inside the app: ADMIN (manages users and every group), group owners/editors, and read-only viewers.

## Product Purpose

Put several YouTube channels side by side in one comparison group and answer, from stored daily data: who is growing, which videos broke out, and which story topics pull the most views. Success is a user spotting what to make next in minutes, without opening YouTube Studio or spreadsheets.

## Positioning

Comparison groups of competitor channels with daily-stored history (YouTube Data API + VidIQ breakout scores) and AI topic tags per video (location, characters/relationships, conflict) ranked by total views. It answers "which story ingredients earn views in this niche", not only "how many views did a channel get".

## Operating Context

- Data refreshes automatically every day at 03:00 (GMT+7) through a background worker; users check results after that, on desktop and on phones.
- Group page tabs: overview comparison table, video library (breakout filter, date filter, search, sort), "Chủ đề" topic ranking (1/3/6/12 months or all), daily and monthly view comparison and charts, a chatbot over the group.
- Interface language is Vietnamese; dates and times show in GMT+7.

## Capabilities and Constraints

- Next.js 16 + React 19 app, PostgreSQL via Prisma, deployed with Docker. No user-triggered sync: updates and topic analysis run automatically.
- Videos of 3 minutes or less and non-public videos are excluded everywhere.
- Topic tags come from the first ~2,000 caption words classified by a local Ollama model; videos without captions fall back to title + description. YouTube may rate-limit caption fetching, so tag coverage can lag.
- Must work well on both desktop and mobile widths.

## Brand Commitments

None fixed. The current name, purple accent and look may change if a better design serves the users. Vietnamese UI copy stays.

## Evidence on Hand

Real channel, video and view data in the database (e.g. the "littlessnow" comparison group with 7 channels). Some topic tags in that group are a hand-made sample pending the real AI run. No testimonials, customers, or benchmarks exist; do not invent them.

## Product Principles

1. Numbers first: every screen should let a user compare channels or videos at a glance.
2. Automatic over manual: data arrives on its own; avoid buttons that ask users to trigger syncing or analysis.
3. Find the next video: surface breakouts and winning topics, not only totals.
4. One workspace for many channels: groups must stay readable from 2 to many channels, on any screen size.
