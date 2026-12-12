# Personal Expense Tracker

[Open the live app](https://nameerahmed2005-spec.github.io/my-expense-tracker/) · [Run locally](#run-locally)

Track daily spending in rupees and see how much you owe or have lent to each person. Sign in with Google to access your entries across devices.

## App preview

| Daily expense · Dark mode | Money lent · Light mode |
| --- | --- |
| ![Expense form with amount, category and optional note](https://github.com/user-attachments/assets/bcef4e50-e26c-4bf4-aeba-0513029e539f) | ![Loan form with an additional field for the borrower's name](https://github.com/user-attachments/assets/8668de87-6eee-4848-85cf-09f6f3faeae1) |

## How the totals work

Personal expenses and cash outflow are shown separately for each day, month, and the full history.

| Entry type | Effect on cash | Effect on outstanding balances |
| --- | --- | --- |
| Expense | Outflow and personal spending | None |
| Income | Inflow | None |
| Money lent | Outflow | Increases outstanding loans |
| Money borrowed | Lender pays on your behalf | Increases outstanding debt |
| Repayment received | Inflow | Reduces outstanding loans for that person |
| Repayment made | Outflow | Reduces outstanding debt for that person |
| Wallet transfer | Moves cash between wallets | None |

The monthly budget shows tracked cash inflow and outflow. The remaining budget subtracts tracked outflow and untracked payments from the budget amount plus the starting balance.

## Features and implementation

- Review entries by day and compare monthly totals.
- See separate debt and loan summaries grouped by person.
- Switch between light and dark themes. The browser remembers your preference.
- Install the app from a supported browser using **Install app** or **Add to Home Screen**.

The interface uses HTML, CSS and vanilla JavaScript. Firebase Authentication handles Google sign-in. A Firebase Realtime Database listener keeps the entries under `expenses/<uid>` in sync. The web app manifest and service worker are in `manifest.json` and `sw.js`.

Monthly budgets and wallet opening balances sync under `expenses/<uid>/__settings`. On the first connected visit, the app imports settings from that browser when the account has no saved value for them. If you previously set up your budget or wallets on one device, open the updated app there first.

## Run locally

You need Git, Python 3 and a Firebase project. No frontend build step is required.

1. Clone the repository.

   ~~~sh
   git clone https://github.com/nameerahmed2005-spec/my-expense-tracker.git
   cd my-expense-tracker
   ~~~

2. Register a web app in your own Firebase project. Enable Google sign-in, add `localhost` to the authorized domains and create a Realtime Database.
3. Restrict reads and writes under each user's expense path to the signed-in user with the matching UID. Replace `firebaseConfig` in `app.js` with your project's web configuration, including the database URL.
4. Start a local server from the repository folder.

   ~~~sh
   python -m http.server 8000 --bind 127.0.0.1
   ~~~

5. Open [localhost:8000](http://localhost:8000), sign in and try the three sample entries above.
