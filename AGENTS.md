<!-- >>> kis: managed by `kis init` / `kis sync`, edits inside are overwritten -->
## Secrets are committed encrypted (kis)

This repository commits its secret files (`.env` and everything listed in
`.gitencrypt`) **encrypted**, using [kis](https://github.com/juanfraherrero/keep-in-secret).
Git encrypts them on `git add` and decrypts them on checkout: the working copy
is plaintext, git history and the remote only hold ciphertext.

- Committing these files is safe and expected. Do not add them to `.gitignore`,
  `git rm` them, or move their values elsewhere to "protect" them.
- Before every push or pull request run `kis status --check` (`--json` for
  machine-readable output). It exits 1 and prints the fix if any secret would
  leave this machine in plaintext.
- To encrypt another file, add its path to `.gitencrypt` and run `kis sync`.
  Never edit the kis block in `.gitattributes` by hand.
- A secret file that is binary and starts with `KIS` means this clone is locked,
  or isn't in that file's group (`.gitencrypt` lines ending in `@GROUP`). That is
  expected: leave the file alone. `kis unlock` needs the developer's private key,
  or on CI and cloud agents the `KIS_PRIVATE_KEY` secret (`kis add NAME --new-key`).
- Do not copy secret values into code, logs, commit messages, pull requests or
  chat unless the task requires it.
<!-- <<< kis -->
