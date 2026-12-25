# Security policy

Security work targets the current `main` branch. Older preview builds have no guaranteed backports. Use a dedicated test deployment before exposing a modified server to users.

## Report privately

Open the repository's **Security** tab, select **Report a vulnerability** and submit a private advisory. If the button is unavailable, contact the maintainer privately through their GitHub profile to arrange a confidential channel. If no channel is listed, open a minimal issue asking for a private contact without disclosing the problem.

Include the affected commit, platform, impact, prerequisites and the smallest reproduction using your own test data. Redact tokens, signed URLs, account identifiers, microphone captures, real messages and database connection strings. Do not test on other people's accounts or services.

Maintainers will triage privately, reproduce the issue in isolation, coordinate a fix and discuss disclosure and credit with the reporter. No response deadline or bounty is promised.

## Areas of particular interest

- Account switching, refresh-token handling, library ownership and administrator authorization
- Electron IPC, local media endpoints, OAuth redirects and native file permissions
- Microphone activation, call membership, signaling and unsolicited group access
- Unexpected requests to third-party hosts or leakage through logs and build outputs

## If a credential is committed

Revoke or rotate it immediately, review access logs, invalidate affected sessions and notify the service operator. Removing a file from the latest commit leaves historical copies. Coordinate cleanup with collaborators using [GitHub's sensitive-data guide](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).
