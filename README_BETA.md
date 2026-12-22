# 🧪 Beta Testing Guide

This branch is for testing new features before they go live.

## 1. Setup your Beta Environment
You need a separate "playground" so you don't mess up the real bot.

1.  **Discord**: Create a new Bot at the [Developer Portal](https://discord.com/developers/applications).
2.  **Supabase**: Create a new Project at [Supabase.com](https://supabase.com).
3.  **Local Settings**: Copy `.env.beta.example` to `.env.beta` and paste your new keys there.
4.  **Database Setup**: Run the SQL files in your Supabase SQL Editor in this order, then add your staff to the `employees` table (`department` must be exactly one of: Sales, Tech, Operations, TechTime, TrendeNex, Creatives, Marketing, Management):
    *   `supabase_schema.sql`
    *   `supabase_products.sql`
    *   `supabase_products_data.sql` (This one adds the actual items)
    *   the files in `supabase/migrations/`, in name order

## 2. How to Test
When you want to run the bot using your **Test** settings:
1.  Open your terminal.
2.  Type: `npm run dev:beta`

This will start the bot using your `.env.beta` settings instead of the live ones.

## 3. Moving changes to Live (Main)
Once you are happy with your tests:
1.  Commit your changes to the `beta` branch.
2.  Merge `beta` into `main` on your computer and push `main` (no pull requests).
3.  Once pushed, your live bot will have the new features!
