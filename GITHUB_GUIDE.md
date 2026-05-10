# 📘 The Non-Programmer's Guide to Git & GitHub

This guide will help you manage your `inventory-bot` like a pro. Think of Git as a **Time Machine** and GitHub as the **Cloud Backup**.

---

## 🏗️ 1. Essential Terminology

| Term | Plain English | What it does |
| :--- | :--- | :--- |
| **Repository (Repo)** | The Project Folder | The container for all your files and their history. |
| **Branch** | A Parallel Universe | A version of your folder (e.g., `main` is Live, `beta` is Test). |
| **Commit** | A Save Point | A permanent snapshot of your work with a note attached. |
| **Push** | Upload | Sending your Save Points from your computer to GitHub. |
| **Pull** | Download | Getting the latest Save Points from GitHub to your computer. |
| **Merge** | Combining | Taking changes from a Test branch and "sewing" them into the Main branch. |

---

## 🔄 2. How to Swap Branches (The "One-Click" Swap)

You can swap universes any time using the terminal.

*   **To go to your TEST environment (Beta):**
    ```powershell
    git checkout beta
    ```
*   **To go back to your LIVE environment (Main):**
    ```powershell
    git checkout main
    ```

> [!IMPORTANT]
> **Always save (Commit) your work before swapping!** If you have "unsaved" changes, Git might block the swap to prevent you from losing work.

---

## 💾 3. How to Save Your Work (Committing)

When you make a change you like, you need to "Commit" it.

1.  **Stage your changes** (Tell Git which files to include):
    ```powershell
    git add .
    ```
    *(The `.` means "include everything I changed")*

2.  **Commit with a note**:
    ```powershell
    git commit -m "Explain what you did here"
    ```

3.  **Push to GitHub** (Upload it):
    ```powershell
    git push origin beta
    ```
    *(Change `beta` to `main` if you are working on the live branch)*

---

## 🤝 4. How to Merge (Moving Test to Live)

Once you've tested everything in `beta` and it's perfect, follow these steps to move it to `main`:

1.  **Go to GitHub.com** in your browser and open your repository.
2.  Click the **"Pull requests"** tab at the top.
3.  Click the green **"New pull request"** button.
4.  Set the boxes to: `base: main` ← `compare: beta`.
5.  Click **"Create pull request"**. This is your "Proposal."
6.  If it looks good, click the big green **"Merge pull request"** button.
7.  **Back on your computer**, swap to `main` and "Pull" the changes down:
    ```powershell
    git checkout main
    git pull origin main
    ```

---

## 🛠️ 5. Useful GitHub Features

### 📅 The History (Commits)
On GitHub, click the **"Commits"** link (usually says something like "15 commits"). You can see every change ever made, who made it, and exactly which lines of code were added or removed.

### 🐛 Issue Tracking
Click the **"Issues"** tab. You can use this like a "To-Do" list. If you find a bug or have an idea for a new feature, create an Issue there so you don't forget.

### ⏪ Rolling Back
If you ever break the bot completely and want to "Undo" everything back to a version from yesterday, you can. Just ask me: *"Hey, can we revert the code to the version from 2 days ago?"* and I will handle the magic for you.

---

### 💡 Pro Tip
If you are using **Visual Studio Code**, look at the very bottom-left corner. You can click the branch name (like `main`) to swap branches without typing any commands!
