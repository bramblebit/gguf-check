# 0005 – TypeScript + Vite, ohne UI-Framework

Entscheidung: Vanilla-TS mit kleinen DOM-Helfern, Vitest, ESLint/Prettier, Playwright für E2E. Der Zeilen-Diff ist selbst geschrieben (LCS), um keine Abhängigkeit zu brauchen.
Begründung: Kleine Seite, wenige Abhängigkeiten, leicht nachprüfbar.
