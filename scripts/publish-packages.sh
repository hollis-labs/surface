#!/usr/bin/env bash
# Invoked only after the release workflow validates the actor, tag, CI and versions.
set -euo pipefail

case "${DRY_RUN:-}" in
  true|false) ;;
  *) echo "DRY_RUN must be true or false" >&2; exit 1 ;;
esac

for p in ${PACKAGES:-chat cards genui theme page ui}; do
  dir="packages/$p"
  name=$(node -p "require('./$dir/package.json').name")
  version=$(node -p "require('./$dir/package.json').version")
  [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]] || {
    echo "not a release version: $version" >&2; exit 1;
  }
  dist_tag=latest
  if [[ "$version" == *-* ]]; then dist_tag=next; fi
  # A maintenance line (a tag on release/X.Y, not on main) publishes under legacy-X.Y, so an
  # older line never moves latest. The release workflow sets it; it must name this version's line.
  if [ -n "${NPM_DIST_TAG:-}" ]; then
    line="legacy-$(cut -d. -f1,2 <<<"$version")"
    if [[ "$version" == *-* || "$NPM_DIST_TAG" != "$line" ]]; then
      echo "NPM_DIST_TAG=$NPM_DIST_TAG does not name $version's maintenance line ($line)" >&2; exit 1
    fi
    dist_tag=$NPM_DIST_TAG
  fi
  if [ "$DRY_RUN" = "false" ] && npm view "$name@$version" version >/dev/null 2>&1; then
    echo "skip $name@$version (already on npm)"
    continue
  fi
  echo "publish $name@$version with dist-tag $dist_tag"
  if [ "$DRY_RUN" = "true" ]; then
    (cd "$dir" && npm publish --access public --tag "$dist_tag" --dry-run)
  else
    (cd "$dir" && npm publish --access public --tag "$dist_tag")
  fi
done
