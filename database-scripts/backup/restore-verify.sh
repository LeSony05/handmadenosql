#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
exec node --env-file-if-exists=.env database-scripts/backup/restore-verify.mjs "$@"
