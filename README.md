# Crys-Project

**Refresh.cmd** searches recent public LinkedIn listings through JobsPipe, checks 14 employer boards, then updates `output/Tech_Job_Shortlist.xlsx`. Both job sheets sort by listing time, newest first in India. The third sheet contains résumé templates. Keep only examples you can support with your actual work.

## Windows quick start

1. Extract the entire ZIP to a writable folder. When upgrading, keep your existing `output` and `inbox` directories. Copy those two directories into the new project folder if you extracted to a new location.
2. Double-click **Refresh.cmd** to search or **Run.cmd** to open the tracker. All three Windows launchers check for a working Node.js 22 or newer before continuing. If needed they install Node.js automatically and recheck it in the same run. You can start directly with a launcher. **Setup.cmd** remains available for full diagnostics.
3. For automatic LinkedIn results, get a [JobsPipe API key](https://jobspipe.dev/signup). Close the workbook before each refresh. On first use, paste the **JobsPipe key** at the hidden prompt. Press Enter. Windows encrypts the saved key for your user account under `%LOCALAPPDATA%\Crys-Project\jobspipe.dpapi`. Each laptop needs its own setup. **Never enter your LinkedIn password.**
4. After that, close the workbook and double-click **Refresh.cmd** whenever you want new jobs. It prints the LinkedIn search count, matches and changes, then opens the updated workbook when matches are available. Track applications in column G. **Run.cmd** opens your existing workbook without searching, or creates the 17 December 2026 starter copy with 25 LinkedIn jobs, 23 other jobs and 24 résumé templates.

The project never reads a personal LinkedIn profile or applies for jobs. Only search filters and the provider key go to JobsPipe. Workbook content, status data and local imports stay on the laptop. You can press Enter at the blank key prompt to skip LinkedIn this time. Employer boards and imports still run. **Find-Jobs.cmd** remains an optional manual search page.

## Startup checks

The app uses Node.js and its standard library. There is no npm install step. Each normal start checks the required project files and launches a short local Node version check. A compatible version skips installation and the full test suite. The LinkedIn API key is a separate credential, and workbook viewing requires a spreadsheet app.

- Windows uses WinGet to install Node.js LTS if necessary. An operating system approval prompt may appear. If WinGet is missing, the launcher uses Windows PowerShell to download the official x64 or ARM64 executable into `%LOCALAPPDATA%\Crys-Project\runtime`.
- macOS checks the shell path and common locations. If necessary it installs a private runtime in `~/Library/Application Support/Crys-Project/runtime`. Use the launchers to find that runtime automatically.
- The per-user installers verify SHA-256 against pinned hashes for the [official Node.js 24.24.0 distribution](https://nodejs.org/dist/v24.24.0/SHASUMS256.txt) before use. If a download, installation or verification fails, launch stops. Check the network or install [Node.js LTS](https://nodejs.org/) and retry. A missing project file means the whole ZIP needs extracting. No package manager runs in CI.

## Automatic LinkedIn coverage

This uses the [JobsPipe LinkedIn index](https://jobspipe.dev/linkedin-jobs-api). Each run asks for active posts from the last seven days, up to 25 India-eligible remote results and 15 Mumbai hybrid or on-site results, newest first in each search. Employers can be headquartered anywhere. Listings without India coverage in the index might be missed. Matches need a direct LinkedIn job URL, a date and enough information to screen. The date can be the first time JobsPipe indexed a post. The index can lag LinkedIn, and a search may return no suitable jobs. A LinkedIn post takes priority when an employer board lists the same role.

**Credits.** JobsPipe bills one credit per returned record, including duplicates and jobs later filtered out. The default requests use up to 40 credits per refresh. With the current one-time allocation of 1,000 free credits, that covers at least 25 full refreshes if used only here. Free data can lag by up to 24 hours. See [provider limits and pricing](https://jobspipe.dev/pricing). The app never purchases credits. To reduce usage, lower the two `limit` values in `queries()` in `linkedin.cjs` and adjust the two corresponding assertions in `linkedin-test.cjs`.

## Recovery and privacy

- Run `Refresh.cmd --configure` in Command Prompt to replace a rejected or expired key. To remove the stored key, delete only `%LOCALAPPDATA%\Crys-Project\jobspipe.dpapi`. The optional environment variable `JOBSPIPE_API_KEY` takes precedence. Never commit a key to Git.
- A failed LinkedIn request is reported separately. Employer boards and local imports can still add jobs. No matches leaves the existing workbook unchanged. Run **Run.cmd** to open it.
- Every matching batch is saved separately under `output/New_listings_*.xlsx`. Before a changed tracker replaces the previous version, the previous workbook is backed up under `output/backups`. New postings appear on the first or second tab and the status of a matched role is retained. Repeated matches leave the file unchanged when there are no new details. Old rows are kept even if a posting later closes.
- Keep the original headers, links, sheets and status choices. Refresh rebuilds the standard layout. Custom formatting, comments and unsupported additions may be lost from the updated copy. To restore a backup, close Excel, put the current tracker aside, then copy the chosen backup into `output` as `Tech_Job_Shortlist.xlsx`.
- If Excel has locked the workbook or the tracker layout cannot be read, the original is left alone and the separate matches file opens. Close the workbook or fix the layout, then run `Refresh.cmd --merge` in the project folder to merge the most recent saved batch without another search or credit charge.

## Data Analyst and transformation roles

Data Analyst searches include reporting, data quality, business intelligence and MIS work. The screen aims to reject required SQL, Python, R, VBA and DAX while allowing optional skills. Transformation covers digital or business transformation, enterprise systems, change management and technology-led process improvement. Searches cover remote, hybrid and office-based arrangements separately.

## Ordering and screening

Both job tabs put the newest listing first in Indian time. Listing time takes precedence over fit. The workbook uses the actual timestamp when available. Dates marked ~ are approximate, based on displayed age and the age of the indexed page. ≤ is an upper date bound. Two snapshot dates are unknown and sort last. Reposts are marked. Check availability and compensation with the employer.

Live screening prioritises non-coding technology and AI roles. It requires explicit remote eligibility in India or worldwide, or a named western Mumbai suburb for hybrid roles. For five full office days it also looks for a disclosed floor of ₹15 lakh per year. Change the minimum in the screen call in app.cjs if needed. When job descriptions are sparse, the filter can be conservative. The new workbook suggests study resources by category and lists detected keywords. Only the original snapshot has individually researched summaries. The code never uses the last edit as a publication date. For matching Lever jobs, Refresh looks up the public job page’s posting date. If the page is unavailable, a record creation date can be used as a clearly marked estimate. Jobs with neither date sort last.

## Mac and command line

Open **Run.command** to open the workbook or **Refresh.command** to search. Both check dependencies automatically. You can also use `bash Run.command` and `bash Refresh.command` from Terminal.

Run `bash Install-Mac.command` in the extracted directory to copy the project into `~/Documents/Crys-Project`, initialise a local repository if Git is installed, run the full tests and build the workbook. The installer can upgrade unmodified files from the previous release. It stops on locally edited project files and leaves your existing output and imports alone. The installer never pushes to GitHub. You can run directly from any checkout with Node.js 22+.

For a live LinkedIn search from macOS Terminal, enter these in zsh. The first command waits for your hidden API key. The key lasts for that Terminal session only.

```sh
read -rs 'JOBSPIPE_API_KEY?Paste JobsPipe API key, then press Return: '
echo
export JOBSPIPE_API_KEY
bash Refresh.command
unset JOBSPIPE_API_KEY
```

Other commands available with Node.js include

```sh
node app.cjs test
node smoke.cjs
node app.cjs build --open
node app.cjs fresh
node app.cjs search --open
node app.cjs merge --open
node app.cjs refresh --offline
```

Use `fresh` to create a separate clean copy without replacing edits. Run `refresh --offline` to screen imports without internet access.

## Import a job

Place a UTF-8 JSON object or array in `inbox/` with the following fields. Supply the complete description and a public HTTPS posting URL. Include an ISO 8601 timestamp and timezone when available. Unzoned times use IST. Replace the sample before running.

```json
{"company":"Example","title":"Product Manager","location":"Remote India","date":"2026-12-12T14:30:00+05:30","url":"https://example.org/jobs/123","description":"Manage the SaaS product roadmap. No coding required."}
```

Full locally saved HTML job pages with embedded JobPosting JSON-LD may also work. Pages without structured data or containing only search results are skipped. Only import public job data. Imported files are never uploaded. The reader accepts up to 100 files of 5 MiB each and 1,000 jobs per file. Roles with matching company and title may be merged. A LinkedIn posting takes priority over a matching employer role.

## Git and tests

Commit this directory only, including dotfiles and the reference workbook in `example/`. Generated files, application statuses in `output/` and inbox contents are ignored. No account credentials belong in the project. The snapshot JSON is a versioned release input. Changing it requires updating the reference file and regression checks together. Use inbox imports for routine updates.

On macOS run `node mac-test.cjs` and on Windows run `node windows-test.cjs` to exercise simulated installations in isolated folders. Tests cover deterministic generation, ZIP structure, workbook cells and links, filtering, time zones, imports, failed sources and preservation of edits. Simulated LinkedIn responses exercise both search scopes, missing or rejected keys, exhausted credits, timeouts and merging with real workbook files. Offline checks do not spend credits. The included GitHub Actions workflow runs on Windows, macOS and Linux after a push, including CMD smoke tests on Windows. Use `--ci` with the launchers to suppress interactive actions. In that mode Refresh uses only local imports.
