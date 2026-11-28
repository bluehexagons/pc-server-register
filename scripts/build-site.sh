#!/usr/bin/env sh
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
project_root=$(CDPATH= cd -- "$script_dir/.." && pwd)
output_dir="$project_root/dist"

case "$output_dir" in
  "$project_root/dist") ;;
  *)
    echo "Refusing unexpected output path: $output_dir" >&2
    exit 1
    ;;
esac

case "$#:${1:-}" in
  0:) context_source=schemas ;;
  1:--local-data) context_source=local ;;
  *) echo "Usage: build-site.sh [--local-data]" >&2; exit 1 ;;
esac
PYTHONDONTWRITEBYTECODE=1 python3 "$project_root/scripts/check-project.py" --build "$@"

stage_dir=$(mktemp -d "$project_root/.site-build.XXXXXX")
cleanup() {
  if [ -n "${stage_dir:-}" ] && [ -d "$stage_dir" ]; then
    rm -rf -- "$stage_dir"
  fi
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

for source in index.html favicon.svg README.md LICENSE LICENSE-CC0; do
  install -m 0644 "$project_root/$source" "$stage_dir/$source"
done

if [ "$context_source" = "local" ]; then
  sed '/^[[:space:]]*<\/head>$/i\
    <meta name="robots" content="noindex, nofollow, noarchive" />
' "$project_root/index.html" > "$stage_dir/index.html"
else
  chmod 0755 "$stage_dir"
fi

mkdir -p "$stage_dir/local" "$stage_dir/templates/local"
for schema in "$project_root"/templates/local/*.csv; do
  if [ ! -f "$schema" ]; then
    echo "Missing local data schema: $schema" >&2
    exit 1
  fi
  cp "$schema" "$stage_dir/local/"
  # Header schemas support context generation and local data validation.
  cp "$schema" "$stage_dir/templates/local/"
done

if [ "$context_source" = "local" ]; then
  for schema in "$project_root"/templates/local/*.csv; do
    name=${schema##*/}
    local_file="$project_root/local/$name"
    if [ ! -f "$local_file" ]; then
      echo "Missing local dataset: $local_file" >&2
      echo "Run npm run data:init or restore a backup before building with local data." >&2
      exit 1
    fi
    cp "$local_file" "$stage_dir/local/$name"
  done
  echo "Including private local CSV data in dist/. Review it before publishing." >&2
fi

# Derive the dashboard only from staged registers, so sanitized builds cannot leak local records.
PYTHONDONTWRITEBYTECODE=1 python3 "$project_root/scripts/agent_context.py" \
  --build-dir "$stage_dir" --source "$context_source" --json > "$stage_dir/agent-context.json"

if [ ! -x "$project_root/node_modules/.bin/tsc" ]; then
  echo "TypeScript is required to build the site. Run npm ci first." >&2
  exit 1
fi

# Publish review documents and styles, preserving their relative paths.
find "$project_root/docs" "$project_root/web" -type f \
  \( -path "$project_root/docs/*.md" -o -path "$project_root/web/*.css" \) -exec sh -c '
  project_root=$1
  stage_dir=$2
  shift 2
  for source do
    relative=${source#"$project_root"/}
    mkdir -p "$stage_dir/$(dirname "$relative")"
    install -m 0644 "$source" "$stage_dir/$relative"
  done
' sh "$project_root" "$stage_dir" {} +
"$project_root/node_modules/.bin/tsc" \
  --project "$project_root/tsconfig.build.json" \
  --outDir "$stage_dir/web"

node --check "$stage_dir/web/app.js"

rm -rf -- "$output_dir"
mv "$stage_dir" "$output_dir"
stage_dir=""

file_count=$(find "$output_dir" -type f | wc -l | tr -d ' ')
echo "Built $file_count static files in $output_dir"
