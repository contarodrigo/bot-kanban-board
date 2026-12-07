![Bot Kanban Board](assets/cover.png)

# Fábrica Kanban

Fork of [Bot Kanban Board](https://github.com/guilatrova/bot-kanban-board) (MIT) for the Orca bot software factory (BIG BOSS, Discovery, DevFront, DevBack, QA). It installs as its own plugin (`fabrica-kanban`, board files `.fabricakanban`), so it does not collide with the original.

## Configuração local

O PAT do Azure DevOps vem **só do Keychain do macOS**: item genérico com serviço `azure-devops-pat` e conta `$USER`. Não há campo de PAT no plugin; o valor fica só na memória do worker e nunca vai para settings, storage, logs, painel ou arquivo.

1. Crie um PAT no Azure DevOps com os escopos **Code: Read** e **Build: Read**.
2. Guarde no Keychain (o comando pede o valor sem exibi-lo):

   ```sh
   security add-generic-password -a "$USER" -s azure-devops-pat -l "Azure DevOps PAT" -w
   ```

   Para trocar um PAT existente, acrescente `-U`.

3. Confira sem exibir o valor:

   ```sh
   security find-generic-password -s azure-devops-pat >/dev/null && echo ok
   ```

4. A organização fica em Orca **Settings › Plugins › Fábrica Kanban › Azure DevOps organization** (padrão `arezzosa`; várias separadas por vírgula). O PAT só é enviado a `dev.azure.com` dessas organizações.
5. Na primeira leitura, o macOS pode pedir permissão para o Orca acessar o item do Keychain; escolha **Permitir** (ou **Sempre permitir**).

O painel **Fábrica** (barra lateral direita) mostra **PAT: Keychain** ou **PAT: ausente** e, quando ausente, o comando de configuração; **Verificar de novo** relê o Keychain. Em Linux, ou sem o item, os PRs do Azure DevOps ficam desligados e o GitHub segue normal.

## What the fork adds

- **Azure DevOps pull requests** next to GitHub ones. The board reads every `dev.azure.com/<org>/<project>/_git/<repo>/pullrequest/<id>` URL linked to or written in an Item, plus active PRs on the branch of each bot workspace whose remote is on Azure DevOps. Cards show a state badge (Draft, Waiting for build, Build failed, Waiting for review, Waiting for author, Rejected, Approved, Conflict), reviewer approvals and build status, and are tied to the Item or bot that owns them. Completed PRs show in **Merged** for the day. Merge, close and approval stay in Azure DevOps: the drawer offers **Open in Azure DevOps**.
- **Move cards by asking the owner bot.** Orca only lets the owner bot change its Item, so Move to, Complete, Cancel and dragging an Item send that bot a handoff on the Item (`orca orchestration send --to bot:<bot> --type handoff --item <n>`, run from a terminal in the bot's home workspace) asking it to run `orca bot item set|done|cancel`. Cancel asks for a reason. The card shows **Movimento pedido ao <bot>** until the status really changes; after 10 minutes the request is dropped with a notice. Without an owner bot the board can reach (paused, unpaired or without a home workspace) the actions are disabled with a hint.
- **Triagem column** with Work Item links, readiness badge and the release action (see Read the columns).
- **Item details** also list the Item's links and its latest comments and events (`orca bot item show`).
- **Fábrica panel** in Orca's right sidebar (layers icon) with **Abrir Kanban** and the Azure DevOps PAT status (PAT: Keychain or PAT: ausente, never the value). The status bar item and the command palette entry still open the board.

Azure DevOps PRs refresh with the GitHub interval and when Items link new PRs. The REST API uses `api-version=7.1` (`7.1-preview.1` for policy evaluations, the only version Azure DevOps publishes for it).

## Install and first run

Install **Fábrica Kanban** from a local checkout (macOS or Linux, Orca 1.4.274 or later). For a local checkout, run `orca plugin install . --json` and follow its approval instructions. Install the Orca and GitHub CLIs, sign in to GitHub with `gh auth login`, and make sure the Orca desktop session can see your bots.

Choose **Abrir Fábrica Kanban** from the command palette, click **Needs you** in the status bar or **Abrir Kanban** in the Fábrica sidebar panel. The plugin creates and opens a **Board.fabricakanban** editor in a hidden utility project. To explore without live data, enable **Demo data** in Orca’s plugin settings and restart the plugin. On a demo-only first run, follow the setup message to add the board folder.

## Read the columns

- **Triagem** (first column) holds Planned Items, e.g. the SC-ECOMM candidates the Discovery bot lists, one Item per card. Each card shows the Azure DevOps Work Item link with its ID (from the Item's `url:` links or description), a **Pronto: x/y** badge when the description has that line (green when x = y) and **Liberar para a fábrica**, which asks the owner bot by handoff to move the Item to In progress. **Waiting** holds waiting Items. **Needs you** shows questions, oldest first. **In progress** shows active work.
- **Closed** contains Items completed or canceled today. Click a lane heading to expand or fold it.
- **Pull requests** groups ready, draft and unassigned PRs. Open a card for its files, diff and merge details. Stacks show the base PR before its dependents.
- **Merged** shows today’s merges in local time, newest first. Use the PR link to open GitHub.

## Work on the board

Use **All repos** beside the bot chips to toggle repositories or choose **Only**. **No repo** collects items without a linked PR or issue. The board remembers your selection.

Click a bot chip to hide or show its cards. Right-click, Option-click or Command-click to show that bot alone, including its mapped merges and Closed Items. Repeat the gesture to show everyone. A bot with only history today can have a chip with a count of zero. Use **Filters** for repository filters, **Needs me only**, saved views, snoozed Items and computer status.

Open a PR and choose **Merge**, or drag it onto the merge zone. To close it without merging, drag it onto **Close PR** and confirm. For a batch, use a PR’s checkbox or drag a rectangle from empty board space. Shift or Command adds to your selection. Escape clears it. Choose **Merge all** or drag the selected PRs together to start the queue.

Use an open card’s bell to receive one notification when an Item changes status or a PR is ready to merge. Item bells need the worker running. PR bells are checked while the board is visible and when you return to it. Use an Item’s **More** menu to snooze it or open its bot chat.

## Settings

Open the gear to change the board’s saved preferences.

- **Display** sets the board **Zoom** (− and +, 70% to 150% in 10% steps, **Reset** back to 100%; it scales columns, cards and text and is kept with the board preferences) and turns compact cards on or off. Compact Items and PRs show a photo, one-line title, age and a tag for drafts. Hover for the full title and bot.
- **Merging** preselects Squash, Merge or Rebase. Turn off **Ask before merging** for one-step merges of clean PRs. Warnings and conflicts still open the dialog.
- **After a merge** sends one Orca message to the selected bot after a merge or a batch. Turn on **Tell a bot** to choose a recipient.

Orca’s plugin settings also control executable paths, refresh intervals and demo mode. Item reads default to 30 seconds and PR reads to 90 seconds. Click the read timestamp for a manual refresh.

## Feature flags

The code-only `itemStatusActions` flag in [src/core/flags.ts](src/core/flags.ts) is `true` in this fork. It shows Move to (Needs you, In progress, Waiting), Complete, Cancel, the status selector, item drag and the “Movimento pedido ao <bot>” badge. Orca’s plugin API cannot write Items and `orca bot item set|done|cancel` only works from the bot’s own chat, so each move is a handoff to the owner bot (see above). Set the flag to `false` to hide these actions. Upstream context: [issue #33](https://github.com/guilatrova/bot-kanban-board/issues/33).

## Troubleshooting

- **GitHub unavailable.** The board keeps the previous data and reports the retry time. On first load, use **Try again** to read immediately. For an authentication error, sign in with `gh auth login` in your desktop account. For a missing executable, set the GitHub CLI path in Orca’s plugin settings.
- **Rate limit reached.** Wait for the time shown. The worker uses GitHub’s reset or retry header when available and otherwise waits six minutes.
- **A remote bot is missing.** Check the computer status in Filters and reconnect the paired computer. A remote photo read briefly opens a terminal in the bot’s workspace. Initials appear until a verified photo is available.
- **A bot session cannot read live data.** Open the board from your own desktop session.
- **A PR or patch is missing.** Open-PR search stops after five pages of 40, and merged search reads the first 40 results. The files API returns up to 3,000 files. Large or binary files may have no patch. Follow the GitHub link in the drawer for the full change.

## How it works

```text
The worker discovers local and paired Orca bots. It reads orca bot item list
and orca bot work list per bot, and orca worktree ps per computer.
GitHub GraphQL searches read open PRs and today's merges in the login's repositories.

A PR matches an Item that mentions its PR URL or repo#number. Otherwise the
board matches issues referenced by that PR to Items. A matching head branch
and repository also associate a PR with the bot that owns the workspace.

The queue processes PRs sequentially, rechecks each PR, asks about warnings,
marks drafts ready and merges the confirmed head SHA with the chosen method.
Failed entries retry twice and can then be retried manually. The optional
post-merge message uses terminal.create (orca terminal create) in the chosen
bot's workspace to run orca orchestration send. A batch sends one summary.

Items refresh every 30 seconds by default and after agent status changes.
Visible panels poll GitHub every 90 seconds by default and refresh on return.
Failed reads back off to 90 seconds, 3 minutes, then 6 minutes. Rate limits
wait for the reported reset or retry time, or 6 minutes without headers.
The worker caches the login for the session and repository facts for 6 hours.

Plugin storage holds views and filters, folded lanes, bells, pending status
requests, local snoozes, avatar data and merge/display preferences. It also saves the last successful Orca and GitHub snapshots separately. The board
opens with those cards dimmed until each source refreshes.
```

## Develop

Install the pinned pnpm version and run `pnpm install --frozen-lockfile`. Generate host declarations with `orca plugin types . --json`, or use `bash scripts/host-types.sh` on headless machines without the bundled declarations. Run `pnpm check` for formatting, strict type checks, lint and core unit tests, and `orca plugin test .` to also run the sidebar panel tests (`src/panel`) with Orca's panel runtime. `orca plugin check .` validates the manifest and renders the panel. The plugin loads its TypeScript directly. The synthetic demo entry is `editor/demo.html` and can be served by a TypeScript-aware development server.

Serve the demo with `pnpm exec vite` if Vite is installed, then open `/editor/demo.html`. Append `?state=failure` to simulate one failed merge and try Retry.

## Credits

Created by [Guilherme Latrova](https://github.com/guilatrova). Azure DevOps support and the Fábrica panel are maintained in the [contarodrigo/bot-kanban-board](https://github.com/contarodrigo/bot-kanban-board) fork. The board uses Geist fonts under the [SIL Open Font License](editor/fonts/OFL.txt).
