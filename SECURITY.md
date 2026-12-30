# Security

Report suspected vulnerabilities privately through the repository's **Security → Report a vulnerability** form after private reporting is enabled. Do not put credentials, private source files or exploit material in public issues. If private reporting is unavailable, contact the repository owner privately first.

## Threat model

Configuration, source annotations, lockfiles, issue bodies and e-Gov data are untrusted. Scan paths stay under the workspace and links are not followed. The API client only contacts e-Gov over HTTPS, rejects redirects, bounds response sizes and validates the expected response shape. Terminal/Markdown output escapes untrusted text; JSON is data and downstream consumers must render it safely. The demo does not evaluate external strings as HTML.

GitHub issue writes require explicit opt-in, a repository token with `issues: write`, and a trusted event. No issue-write credentials are needed in read-only mode. Serialize issue-writing workflows with a shared concurrency group. Do not run LawPin with write access on unreviewed sources. The application cannot protect a directory that is concurrently being mutated by a more privileged process or ensure that e-Gov itself is correct.
