#!/usr/bin/env bash
# For clean build machines. Never start over if the saved data cannot be read.
set -euo pipefail
git fetch --depth=1 origin refs/heads/data
mkdir .state
git archive FETCH_HEAD | tar -x -C .state
test -s .state/price-history.json.gz
