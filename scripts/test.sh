#!/usr/bin/env sh
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
project_root=$(CDPATH= cd -- "$script_dir/.." && pwd)
test_output=$(mktemp -d "$project_root/.test-build.XXXXXX")
trap 'rm -rf -- "$test_output"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

"$project_root/node_modules/.bin/tsc" --project "$project_root/tsconfig.test-build.json" --outDir "$test_output"
cd "$project_root"
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -p 'test_*.py'
node --test "$test_output"/tests/*.test.js
